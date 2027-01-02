import * as THREE from 'three';
import { sound } from './audio';
import { EnemyEntity, EnemyManager } from './enemies';
import { HudManager } from './hud';
import { InputManager } from './input';
import { NetManager, NetPacket } from './net';
import { ParticleSystem } from './particles';
import { ARCS, ArcId, GamePhase, PlayerState, QteState, StageId, SyncState, getStageConfig } from './types';
import { WorldScene } from './world';

export class NeonOverdriveGame {
  private world: WorldScene;
  private particles: ParticleSystem;
  private enemies: EnemyManager;
  private hud: HudManager;
  private input: InputManager;
  private net = new NetManager();
  private netSyncTimer = 0;
  private guestSendTimer = 0;
  private lastSentGuestFiring = false;
  private lastSentGuestQte = false;
  private guestLocalX = 0.58;
  private guestLocalY = 0.48;
  private guestLocalFiring = false;
  private guestLocalQte = false;
  private raycaster = new THREE.Raycaster();

  private phase: GamePhase = 'title';
  private activeArc: ArcId = 'cybercity';
  private pendingTwoPlayers = false;
  private pendingOnlineStart = false;
  private stageId: StageId = 1;
  private stageTimer = 0;
  private spawnTimer = 0;
  private empCharge = 0;
  private hull = 100;
  private shield = 0;
  private miniEmpCharges = 0;
  private shockShieldTimer = 0;
  private autoTurretTimer = 0;
  private autoTurretCooldown = 0;
  private bossRoarTimer = 9.0;
  private enemySpawnCounter = 0;
  private powerUpTimer = 6;
  private crackOverlay = document.getElementById('crack-overlay')!;
  private pickupToast = document.getElementById('pickup-toast')!;
  private crackTimeout: number | null = null;
  private toastTimeout: number | null = null;

  // Phase 3 Boss Vision Blackout + Random Key Spam
  private blackoutActive = false;
  private blackoutKey = 'E';
  private blackoutProgress = 0;
  private blackoutOverlay = document.getElementById('blackout-overlay')!;
  private blackoutKeyLabel = document.getElementById('blackout-key-label')!;
  private blackoutBarFill = document.getElementById('blackout-bar-fill')!;
  private readonly blackoutKeyPool: { code: string; label: string }[] = [
    { code: 'KeyQ', label: 'Q' },
    { code: 'KeyE', label: 'E' },
    { code: 'KeyR', label: 'R' },
    { code: 'KeyF', label: 'F' },
    { code: 'KeyZ', label: 'Z' },
    { code: 'KeyX', label: 'X' },
    { code: 'Space', label: 'SPACE' },
  ];
  private blackoutCode = 'KeyE';

  private cutsceneMode: 'none' | 'intro' | 'boss-intro' | 'boss-defeat' | 'victory-outro' | 'trans-1-2' | 'trans-2-3' | 'trans-3-4' = 'none';
  private bossDefeatBurstDone = false;
  private cutsceneTimer = 0;
  private cutsceneDuration = 0;
  private cutsceneFxTimer = 0;
  private cutsceneSwapped = false;
  private cutsceneOverlay = document.getElementById('cutscene-overlay')!;
  private cliffhangerCard = document.getElementById('cliffhanger-card')!;
  private outroAnomalyTriggered = false;
  private outroCliffTriggered = false;
  private cineKicker = document.getElementById('cine-kicker')!;
  private cineCaption = document.getElementById('cine-caption')!;
  private hudEl = document.getElementById('hud')!;

  private stage1QteDone = false;
  private stage2QteDone = false;
  private stage2ExitQteDone = false;
  private stage3BossSpawned = false;
  private stage3QteDone = false;
  private stage3ExitQteDone = false;
  private stage4QteDone = false;

  private qteSuccessCount = 0;
  private qteTotalCount = 0;

  private p1: PlayerState = this.createPlayer(1, true, 0x00f3ff);
  private p2: PlayerState = this.createPlayer(2, false, 0xff00e5);

  private sync: SyncState = {
    multiplier: 1,
    charge: 0,
    electricTimer: 0,
    totalSyncTriggers: 0,
    lastP1TargetId: -1,
    lastP2TargetId: -1,
    lastP1HitTime: 0,
    lastP2HitTime: 0,
  };

  private qte: QteState = {
    active: false,
    title: '',
    actionText: '',
    effectType: 'nitro',
    timer: 0,
    maxTimer: 4,
  };

  private lastTime = performance.now();
  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.world = new WorldScene(canvas);
    this.particles = new ParticleSystem(this.world.scene);
    this.enemies = new EnemyManager(this.world.scene, {
      onDamageHull: (amt, source) => this.damageHull(amt, source),
      onSpawnExplosion: (pos, color, count, scale) => {
        this.particles.spawnExplosion(pos, color, count, scale);
        if (this.net.role === 'host' && this.net.connected) {
          this.net.send({
            type: 'host_explosion',
            x: pos.x,
            y: pos.y,
            z: pos.z,
            color,
            count: count ?? 16,
            scale: scale ?? 1,
          });
        }
      },
      onEnemyDestroyed: (enemy) => this.handleEnemyDestroyed(enemy),
      onBossPhaseChange: (phase) => {
        sound.playQteAlert();
        sound.playExplosion(true);
        this.world.triggerShake(0.65);
        this.hud.flashFx('hit', 360);
        if (phase === 2) {
          this.showPickupToast('DARAH FULL LAGI! FASE 2: SPARKY COIL MODE!', true);
          sound.speakWarning('Warning. Boss regenerated. Phase two sparky coils activated.');
        } else if (phase === 3) {
          if (this.activeArc === 'desert') {
            sound.playBossRoar('/audio/desert_boss_lastbar.wav');
          }
          this.showPickupToast('DARAH FULL LAGI! FASE 3: OVERDRIVE FINAL!', true);
          sound.speakWarning('Warning. Final phase overdrive. Signal blackout detected.');
        }
      },
      onBijudamaStart: () => {
        sound.playQteAlert();
        sound.startOrbChargeLoop();
        this.showPickupToast('TEMBAK BOLA ENERGI SEKARANG!', true);
        sound.speakWarning('Warning. Energy sphere charging. Focus fire.');
      },
      onBijudamaNeutralized: (pos) => {
        sound.stopOrbChargeLoop();
        this.particles.spawnExplosion(pos, 0x00f3ff, 34, 2.0);
        sound.playPowerUp();
        this.world.triggerShake(0.4);
        this.hud.flashFx('nitro', 340);
        this.showPickupToast('BOLA ENERGI HANCUR! BOSS STAGGER!', true);
        sound.speakWarning('Energy sphere neutralized.');
      },
      onBijudamaFailed: (pos) => {
        sound.playOrbExplode();
        this.particles.spawnExplosion(pos, 0xff0055, 42, 2.5);
        this.damageHull(28);
        this.world.triggerShake(0.85);
        this.showPickupToast('LEDAKAN BIJUDAMA! -28% HULL', false);
        sound.speakWarning('Critical impact.');
      },
      onBlackoutTrigger: () => this.triggerBlackout(),
      onSpiderShoot: () => sound.playSpiderShoot(),
      onBossShoot: () => {
        if (this.activeArc === 'desert') sound.playBossRoar('/audio/desert_boss_attack.wav');
      },
    });
    this.hud = new HudManager();

    this.input = new InputManager(this.p1, this.p2, {
      onCool: (pid) => this.handleActiveCool(pid),
      onQtePress: (pid) => this.handleQtePress(pid),
      onP2Join: () => this.enableP2DropIn(),
      onPauseToggle: () => this.togglePause(),
      onMuteToggle: () => this.toggleMute(),
    });

    // Allow skipping active cutscenes with Space or click (after short 0.4s guard)
    window.addEventListener('keydown', (e) => {
      if (this.blackoutActive && e.code === this.blackoutCode) {
        this.advanceBlackoutClear();
      }
      if (this.cutsceneMode !== 'none' && this.cutsceneTimer > 0.4 && (e.code === 'Space' || e.code === 'Enter')) {
        this.finishCutscene();
      }
    });
    document.getElementById('blackout-key-btn')!.addEventListener('click', () => {
      if (this.blackoutActive) this.advanceBlackoutClear();
    });
    window.addEventListener('pointerdown', (e) => {
      if (this.cutsceneMode !== 'none' && this.cutsceneTimer > 0.4 && !(e.target as HTMLElement)?.closest('button')) {
        this.finishCutscene();
      }
    });

    this.bindUiButtons();
    this.hud.setPhase('title');
    sound.startLobbyMusic();
    const unlockLobbyAudio = () => {
      if (this.phase === 'title') sound.startLobbyMusic();
    };
    window.addEventListener('pointerdown', unlockLobbyAudio, { once: true });
    window.addEventListener('touchstart', unlockLobbyAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockLobbyAudio, { once: true });
    requestAnimationFrame(this.loop);
  }

  private createPlayer(id: 1 | 2, active: boolean, colorHex: number): PlayerState {
    return {
      id,
      active,
      x: id === 1 ? 0.42 : 0.58,
      y: 0.48,
      firing: false,
      heat: 0,
      overheated: false,
      fireCooldown: 0,
      score: 0,
      shotsFired: 0,
      shotsHit: 0,
      qtePressed: false,
      colorHex,
    };
  }

  private bindUiButtons(): void {
    const titleScreen = document.getElementById('screen-title')!;
    const modeScreen = document.getElementById('screen-mode')!;
    const quitScreen = document.getElementById('screen-quit')!;
    const arcScreen = document.getElementById('screen-arc')!;
    const btnNextArc = document.getElementById('btn-next-arc')!;

    // Main Menu: PLAY & QUIT
    document.getElementById('btn-main-play')!.addEventListener('click', () => {
      titleScreen.classList.add('hidden');
      modeScreen.classList.remove('hidden');
    });
    document.getElementById('btn-main-quit')!.addEventListener('click', () => {
      try {
        window.close();
      } catch {
        // browsers block window.close on user-opened tabs
      }
      titleScreen.classList.add('hidden');
      quitScreen.classList.remove('hidden');
    });
    document.getElementById('btn-quit-back')!.addEventListener('click', () => {
      quitScreen.classList.add('hidden');
      titleScreen.classList.remove('hidden');
    });
    document.getElementById('btn-mode-back')!.addEventListener('click', () => {
      modeScreen.classList.add('hidden');
      titleScreen.classList.remove('hidden');
    });

    const openArcSelect = (twoPlayers: boolean, online = false) => {
      this.pendingTwoPlayers = twoPlayers;
      this.pendingOnlineStart = online;
      modeScreen.classList.add('hidden');
      roomScreen.classList.add('hidden');
      arcScreen.classList.remove('hidden');
    };
    const closeArcSelect = () => {
      arcScreen.classList.add('hidden');
      if (this.pendingOnlineStart) {
        this.pendingOnlineStart = false;
        roomScreen.classList.remove('hidden');
      } else {
        modeScreen.classList.remove('hidden');
      }
    };

    document.getElementById('btn-start-1p')!.addEventListener('click', () => openArcSelect(false));
    document.getElementById('btn-start-2p')!.addEventListener('click', () => openArcSelect(true));
    document.getElementById('btn-close-arc')!.addEventListener('click', closeArcSelect);
    document.getElementById('btn-arc-back')!.addEventListener('click', closeArcSelect);

    document.querySelectorAll<HTMLButtonElement>('.arc-card').forEach((card) => {
      card.addEventListener('click', () => {
        const arc = (card.dataset.arc as ArcId) || 'cybercity';
        arcScreen.classList.add('hidden');
        if (this.pendingOnlineStart && this.net.role === 'host' && this.net.connected) {
          this.pendingOnlineStart = false;
          document.getElementById('screen-mode')!.classList.add('hidden');
          document.getElementById('screen-title')!.classList.add('hidden');
          this.net.send({ type: 'host_start', arcId: arc });
          this.startGame(true, arc);
          return;
        }
        this.pendingOnlineStart = false;
        this.startGame(this.pendingTwoPlayers, arc);
      });
    });

    btnNextArc.addEventListener('click', () => {
      const next = ARCS[this.activeArc].nextArc;
      if (next) {
        this.startGame(this.p2.active, next);
      }
    });

    document.getElementById('btn-resume')!.addEventListener('click', () => this.togglePause());
    document.getElementById('btn-restart-pause')!.addEventListener('click', () => this.startGame(this.p2.active, this.activeArc));
    document.getElementById('btn-play-again')!.addEventListener('click', () => this.startGame(this.p2.active, this.activeArc));
    document.getElementById('btn-end-menu')!.addEventListener('click', () => this.returnToMenu());
    document.getElementById('btn-pause-menu')!.addEventListener('click', () => this.returnToMenu());
    document.getElementById('btn-pause')!.addEventListener('click', () => this.togglePause());
    document.getElementById('btn-audio')!.addEventListener('click', () => this.toggleMute());
    document.getElementById('btn-pause-audio')?.addEventListener('click', () => this.toggleMute());

    // Guide / How-To-Play Modal
    const guideScreen = document.getElementById('screen-guide')!;
    const openGuide = () => guideScreen.classList.remove('hidden');
    const closeGuide = () => guideScreen.classList.add('hidden');
    document.getElementById('btn-open-guide')!.addEventListener('click', openGuide);
    document.getElementById('btn-pause-guide')!.addEventListener('click', openGuide);

    // Settings Modal (Graphics Quality + Audio Sliders)
    const settingsScreen = document.getElementById('screen-settings')!;
    const openSettings = () => settingsScreen.classList.remove('hidden');
    const closeSettings = () => settingsScreen.classList.add('hidden');
    document.getElementById('btn-open-settings')?.addEventListener('click', openSettings);
    document.getElementById('btn-pause-settings')?.addEventListener('click', openSettings);
    document.getElementById('btn-close-settings')?.addEventListener('click', closeSettings);
    document.getElementById('btn-settings-back')?.addEventListener('click', closeSettings);

    const gfxBtns = Array.from(document.querySelectorAll('.gfx-btn')) as HTMLButtonElement[];
    const applyGfx = (q: 'high' | 'medium' | 'low') => {
      this.world.setGraphicsQuality(q);
      gfxBtns.forEach((b) => b.classList.toggle('active', b.dataset.gfx === q));
      try {
        localStorage.setItem('odc_gfx_v1', q);
      } catch {
        // ignore storage errors
      }
    };
    gfxBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = (btn.dataset.gfx as 'high' | 'medium' | 'low') || 'high';
        applyGfx(q);
      });
    });
    try {
      const savedGfx = localStorage.getItem('odc_gfx_v1') as 'high' | 'medium' | 'low' | null;
      if (savedGfx === 'low' || savedGfx === 'medium' || savedGfx === 'high') {
        applyGfx(savedGfx);
      }
    } catch {
      // ignore storage errors
    }

    const sliderMaster = document.getElementById('slider-master-vol') as HTMLInputElement | null;
    const sliderLobby = document.getElementById('slider-lobby-vol') as HTMLInputElement | null;
    const sliderSfx = document.getElementById('slider-sfx-vol') as HTMLInputElement | null;
    const valMaster = document.getElementById('val-master-vol');
    const valLobby = document.getElementById('val-lobby-vol');
    const valSfx = document.getElementById('val-sfx-vol');

    const initVols = sound.getVolumes();
    if (sliderMaster && sliderLobby && sliderSfx) {
      sliderMaster.value = String(Math.round(initVols.master * 100));
      sliderLobby.value = String(Math.round(initVols.lobby * 100));
      sliderSfx.value = String(Math.round(initVols.sfx * 100));
      const syncVolLabels = () => {
        if (valMaster) valMaster.textContent = `${sliderMaster.value}%`;
        if (valLobby) valLobby.textContent = `${sliderLobby.value}%`;
        if (valSfx) valSfx.textContent = `${sliderSfx.value}%`;
      };
      const onVolChange = () => {
        syncVolLabels();
        sound.setVolumes(
          Number(sliderMaster.value) / 100,
          Number(sliderLobby.value) / 100,
          Number(sliderSfx.value) / 100
        );
      };
      syncVolLabels();
      sliderMaster.addEventListener('input', onVolChange);
      sliderLobby.addEventListener('input', onVolChange);
      sliderSfx.addEventListener('input', onVolChange);
    }
    document.getElementById('btn-close-guide')!.addEventListener('click', closeGuide);
    document.getElementById('btn-guide-back')!.addEventListener('click', closeGuide);

    // Guide Tabs
    const tabBtns = document.querySelectorAll<HTMLButtonElement>('.guide-tab');
    const tabPanes = document.querySelectorAll<HTMLElement>('.guide-pane');
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        tabPanes.forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
      });
    });

    // Online Room / Multiplayer Modal
    const roomScreen = document.getElementById('screen-room')!;
    const roomStatus = document.getElementById('room-status')!;
    const roomCodeWrap = document.getElementById('room-code-wrap')!;
    const roomCodeDisplay = document.getElementById('room-code-display')!;
    const btnStartOnline = document.getElementById('btn-start-online')!;
    const inputHostRoom = document.getElementById('input-host-room') as HTMLInputElement;
    const inputHostPass = document.getElementById('input-host-pass') as HTMLInputElement;
    const inputRoomCode = document.getElementById('input-room-code') as HTMLInputElement;
    const inputJoinPass = document.getElementById('input-join-pass') as HTMLInputElement;

    const openRoom = () => roomScreen.classList.remove('hidden');
    const closeRoom = () => {
      roomScreen.classList.add('hidden');
      if (this.phase === 'title' && !this.net.connected) {
        this.net.disconnect();
      }
    };
    document.getElementById('btn-open-room')!.addEventListener('click', openRoom);
    document.getElementById('btn-close-room')!.addEventListener('click', closeRoom);
    document.getElementById('btn-room-back')!.addEventListener('click', closeRoom);

    this.net.onStatus = (text, isReady, isError) => {
      roomStatus.textContent = text;
      roomStatus.classList.toggle('ready', isReady);
      roomStatus.classList.toggle('error', Boolean(isError));
      if (this.net.role === 'host' && isReady) {
        btnStartOnline.classList.remove('hidden');
      }
    };

    this.net.onPacket = (pkt) => this.handleNetPacket(pkt);

    document.getElementById('btn-create-room')!.addEventListener('click', () => {
      const ok = this.net.createRoom(inputHostRoom.value, inputHostPass.value);
      if (ok) {
        roomCodeDisplay.textContent = this.net.roomCode;
        roomCodeWrap.classList.remove('hidden');
        btnStartOnline.classList.add('hidden');
      }
    });

    document.getElementById('btn-copy-code')!.addEventListener('click', () => {
      if (this.net.roomCode && navigator.clipboard) {
        void navigator.clipboard.writeText(this.net.roomCode);
        roomStatus.textContent = `Nama room "${this.net.roomCode}" disalin! Kirim bersama password ke teman Anda.`;
      }
    });

    document.getElementById('btn-join-room')!.addEventListener('click', () => {
      this.net.joinRoom(inputRoomCode.value, inputJoinPass.value);
    });

    btnStartOnline.addEventListener('click', () => {
      if (this.net.role === 'host' && this.net.connected) {
        openArcSelect(true, true);
      }
    });

    // Big touch QTE trigger button (works for solo, host P1, and online guest P2)
    const btnQteTouch = document.getElementById('btn-qte-touch');
    if (btnQteTouch) {
      const fireQteTap = (ev: Event) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (this.net.role === 'guest') {
          this.guestLocalQte = true;
          window.setTimeout(() => {
            this.guestLocalQte = false;
          }, 180);
        } else {
          this.p1.qtePressed = true;
        }
      };
      btnQteTouch.addEventListener('pointerdown', fireQteTap);
    }

    // Track Guest local mouse / touch / firing / QTE independently for ultra-low latency
    let guestTouchId: number | null = null;
    const setGuestAim = (e: PointerEvent) => {
      const touchOffsetY = e.pointerType === 'touch' ? 0.065 : 0;
      this.guestLocalX = Math.min(1, Math.max(0, e.clientX / window.innerWidth));
      this.guestLocalY = Math.min(1, Math.max(0, e.clientY / window.innerHeight - touchOffsetY));
    };
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && guestTouchId !== null && e.pointerId !== guestTouchId) return;
      setGuestAim(e);
    });
    window.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement)?.closest('button')) return;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        if (guestTouchId === null) {
          guestTouchId = e.pointerId;
          setGuestAim(e);
          this.guestLocalFiring = true;
        }
        return;
      }
      if (e.button === 0) {
        setGuestAim(e);
        this.guestLocalFiring = true;
      }
    });
    const endGuestFire = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        if (e.pointerId === guestTouchId) {
          guestTouchId = null;
          this.guestLocalFiring = false;
        }
        return;
      }
      if (e.button === 0) this.guestLocalFiring = false;
    };
    window.addEventListener('pointerup', endGuestFire);
    window.addEventListener('pointercancel', endGuestFire);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'KeyF') this.guestLocalQte = true;
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'KeyF') this.guestLocalQte = false;
    });

    // Physical Red Overdrive Button on HUD
    document.getElementById('overdrive-btn')!.addEventListener('click', () => {
      if (this.phase !== 'playing') return;
      this.handleQtePress(1);
      if (this.p2.active && this.qte.active) {
        this.handleQtePress(2);
      }
    });
  }

  private toggleMute(): void {
    const muted = sound.toggleMute();
    document.getElementById('btn-audio')!.textContent = muted ? '🔇 MUTED' : '🔊 AUDIO';
    const pauseAudio = document.getElementById('btn-pause-audio');
    if (pauseAudio) {
      pauseAudio.textContent = muted ? '🔇 Suara: Mati' : '🔊 Suara: Aktif';
      pauseAudio.classList.toggle('is-muted', muted);
    }
  }

  private togglePause(): void {
    if (this.cutsceneMode !== 'none') return;
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.hud.setPhase('paused');
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.hud.setPhase('playing');
      this.lastTime = performance.now();
    }
  }

  private enableP2DropIn(): void {
    if (this.phase !== 'playing' || this.p2.active) return;
    this.p2.active = true;
    this.p2.x = 0.65;
    this.p2.y = 0.5;
  }

  public startGame(twoPlayers: boolean, arcId: ArcId = this.activeArc): void {
    this.activeArc = arcId;
    sound.startMusic(this.activeArc);
    sound.setIntensity('normal');

    this.p1 = this.createPlayer(1, true, 0x00f3ff);
    this.p2 = this.createPlayer(2, twoPlayers, 0xff00e5);
    // Reuse InputManager instance — prevents duplicate window event listener leaks on replay!
    this.input.setPlayers(this.p1, this.p2);

    this.hull = 100;
    this.syncCrackOverlay();
    this.shield = 0;
    this.miniEmpCharges = 0;
    this.empCharge = 0;
    this.shockShieldTimer = 0;
    this.qteSuccessCount = 0;
    this.qteTotalCount = 0;
    this.qte.active = false;

    this.sync = {
      multiplier: 1,
      charge: 0,
      electricTimer: 0,
      totalSyncTriggers: 0,
      lastP1TargetId: -1,
      lastP2TargetId: -1,
      lastP1HitTime: 0,
      lastP2HitTime: 0,
    };

    this.enemies.clearAll();
    this.particles.clear();
    this.world.resetEmpWave();
    this.enterStage(1, false);
    this.phase = 'playing';
    this.startCutscene('intro', 4.8);
    this.lastTime = performance.now();
  }

  private triggerBlackout(): void {
    if (this.phase !== 'playing' || this.blackoutActive) return;
    const choice = this.blackoutKeyPool[Math.floor(Math.random() * this.blackoutKeyPool.length)];
    this.blackoutActive = true;
    this.blackoutCode = choice.code;
    this.blackoutKey = choice.label;
    this.blackoutProgress = 0;
    this.blackoutKeyLabel.textContent = choice.label;
    this.blackoutBarFill.style.width = '0%';
    this.blackoutOverlay.classList.toggle('sandstorm', this.activeArc === 'desert');
    const smokeEl = this.blackoutOverlay.querySelector('.blackout-smoke') as HTMLElement | null;
    if (smokeEl) {
      smokeEl.style.opacity = '1';
      smokeEl.style.transform = 'scale(1.03) translateY(0px)';
    }
    this.blackoutOverlay.classList.remove('hidden');
    // Burst of glossy dark ink & toxic green droplets flying toward windshield!
    this.particles.spawnExplosion(new THREE.Vector3(0, 2.2, -5.5), 0x0b1210, 28, 1.8);
    this.particles.spawnExplosion(new THREE.Vector3(0, 2.4, -6.5), 0x2dff6e, 14, 1.2);
    this.world.triggerShake(0.6);
    sound.playBossRoar();
    sound.playInkSpray();
    sound.playQteAlert();
    sound.speakWarning(
      this.activeArc === 'desert'
        ? `Sandstorm detected. Spam ${choice.label} to clear.`
        : `Vision obstructed. Spam ${choice.label} to clear.`
    );
  }

  private advanceBlackoutClear(): void {
    if (!this.blackoutActive) return;
    if (this.net.role === 'guest') {
      this.net.send({
        type: 'guest_input',
        x: this.guestLocalX,
        y: this.guestLocalY,
        firing: this.guestLocalFiring,
        qtePressed: this.guestLocalQte,
        blackoutTap: true,
      });
      sound.playHit(true);
      return;
    }
    const step = this.p2.active ? 7.5 : 11;
    this.blackoutProgress = Math.min(100, this.blackoutProgress + step);
    this.blackoutBarFill.style.width = `${Math.round(this.blackoutProgress)}%`;
    // Visually wipe black ink droplets down & fade them away with every tap!
    const smokeEl = this.blackoutOverlay.querySelector('.blackout-smoke') as HTMLElement | null;
    if (smokeEl) {
      smokeEl.style.opacity = String(Math.max(0.05, 1 - this.blackoutProgress / 100));
      smokeEl.style.transform = `scale(${(1.03 - this.blackoutProgress * 0.0005).toFixed(3)}) translateY(${Math.round(this.blackoutProgress * 0.35)}px)`;
    }
    sound.playHit(true);
    if (this.blackoutProgress >= 100) {
      this.clearBlackout();
      sound.playPowerUp();
      this.showPickupToast('PANDANGAN KEMBALI NORMAL!', false);
      sound.speakWarning('Systems restored.');
    }
  }

  private syncCrackOverlay(): void {
    this.crackOverlay.classList.toggle('dmg-1', this.hull < 75 && this.hull >= 50);
    this.crackOverlay.classList.toggle('dmg-2', this.hull < 50 && this.hull >= 25);
    this.crackOverlay.classList.toggle('dmg-3', this.hull < 25);
  }

  private clearBlackout(): void {
    this.blackoutActive = false;
    this.blackoutProgress = 0;
    this.blackoutOverlay.classList.add('hidden');
  }

  private returnToMenu(): void {
    sound.stopOrbChargeLoop();
    this.clearBlackout();
    this.cutsceneMode = 'none';
    this.cutsceneOverlay.classList.add('hidden');
    this.cliffhangerCard.classList.add('hidden');
    this.qte.active = false;
    this.p1.firing = false;
    this.p2.firing = false;
    this.enemies.clearAll();
    this.particles.clear();
    this.world.resetEmpWave();
    this.world.valkyrieGroup.visible = true;
    this.world.buildStage(1, this.activeArc);
    sound.setIntensity('normal');
    sound.startLobbyMusic();
    this.phase = 'title';
    this.hud.setPhase('title');
  }

  private startCutscene(
    mode: 'intro' | 'boss-intro' | 'boss-defeat' | 'victory-outro' | 'trans-1-2' | 'trans-2-3' | 'trans-3-4',
    durationSec: number
  ): void {
    this.cutsceneMode = mode;
    this.cutsceneTimer = 0;
    this.cutsceneDuration = durationSec;
    this.cutsceneFxTimer = 0;
    this.cutsceneSwapped = false;
    this.p1.firing = false;
    this.p2.firing = false;
    this.world.setMenuMode(false);
    // Hide title/pause/end modals FIRST so the 3D cutscene is clearly visible!
    this.hud.setPhase('playing');
    this.hudEl.classList.add('hidden');
    if (this.net.role === 'host' && this.net.connected) {
      this.net.send({ type: 'host_cutscene', mode, durationSec });
    }
    this.cutsceneOverlay.classList.remove('hidden');

    if (mode === 'intro') {
      const arc = ARCS[this.activeArc];
      this.cineKicker.textContent = `${arc.title.toUpperCase()} // VALKYRIE-X`;
      this.cineCaption.textContent = arc.subtitle;
      this.enemies.spawnByteSwarm(5, this.activeArc);
      sound.playExplosion(true);
      sound.speakWarning(`${arc.title} sector. Valkyrie X deploying.`);
    } else if (mode === 'trans-1-2') {
      this.cineKicker.textContent = 'NITRO BOOST AKTIF';
      this.cineCaption.textContent = 'MELOMPATI JEMBATAN MENUJU JALAN TOL LAYANG (SKYWAY)...';
      this.enemies.clearAll();
      this.world.triggerNitro();
      if (this.activeArc === 'desert') sound.playTruckVroom(2.8);
      else sound.playOverdrive('nitro');
      sound.speakWarning('Nitro boost engaged.');
    } else if (mode === 'trans-2-3') {
      this.cineKicker.textContent = 'KECEPATAN PENUH';
      this.cineCaption.textContent = 'MENEMBUS GERBANG TEROWONGAN BIO-REAKTOR...';
      this.enemies.clearAll();
      this.world.triggerNitro();
      if (this.activeArc === 'desert') sound.playTruckVroom(2.8);
      else sound.playOverdrive('nitro');
      sound.speakWarning('Entering bio reactor tunnel.');
    } else if (mode === 'trans-3-4') {
      this.cineKicker.textContent = 'REAKTOR KRITIS';
      this.cineCaption.textContent = 'MELUNCUR KE PUNCAK MENARA HIVE-9...';
      this.enemies.clearAll();
      this.world.triggerNitro();
      if (this.activeArc === 'desert') sound.playTruckVroom(2.8);
      else sound.playOverdrive('nitro');
      sound.speakWarning('Reactor critical. Launching to rooftop.');
    } else if (mode === 'boss-intro') {
      const arc = ARCS[this.activeArc];
      this.cineKicker.textContent = 'PERINGATAN ANCAMAN TINGKAT OMEGA';
      this.cineCaption.textContent = `${arc.bossName} MUNCUL!`;
      sound.setIntensity('boss');
      sound.playQteAlert();
      if (this.activeArc === 'cybercity') {
        sound.playBossRoar();
      } else if (this.activeArc === 'desert') {
        sound.playBossRoar('/audio/desert_boss_intro.wav');
      }
      sound.speakWarning(arc.bossSpeech);
    } else if (mode === 'boss-defeat') {
      const arc = ARCS[this.activeArc];
      this.bossDefeatBurstDone = false;
      this.cineKicker.textContent = 'REAKTOR BOSS TAK STABIL';
      this.cineCaption.textContent = `${arc.bossName} DILUMPUHKAN — REAKSI BERANTAI DIMULAI!`;
      if (this.activeArc === 'desert') {
        sound.playBossRoar('/audio/desert_boss_defeat.wav');
      }
      sound.playExplosion(true);
      sound.speakWarning('Target neutralized. Reactor meltdown imminent.');
    } else if (mode === 'victory-outro') {
      this.outroAnomalyTriggered = false;
      this.outroCliffTriggered = false;
      this.cliffhangerCard.classList.add('hidden');
      this.cineKicker.textContent = 'INTI EMP 100% DIAKTIFKAN';
      this.cineCaption.textContent = 'SINYAL HIVE-9 TERPUTUS — NEO-VERIDIA SELAMAT!';
      this.enemies.clearAll();
      sound.playOverdrive('emp');
      sound.speakWarning('EMP detonated. HIVE 9 signal terminated.');
    }
  }

  private finishCutscene(fromHostEnd = false): void {
    const endedMode = this.cutsceneMode;
    this.cutsceneMode = 'none';
    this.cutsceneOverlay.classList.add('hidden');
    this.cliffhangerCard.classList.add('hidden');
    this.world.resetCamera();
    if (this.net.role === 'host' && this.net.connected) {
      this.net.send({ type: 'host_cutscene_end' });
    }

    if (fromHostEnd || this.net.role === 'guest') {
      // Guest follows host cutscene transitions directly without spawning duplicate bosses or re-chaining cutscenes
      this.hud.setPhase('playing');
      this.hudEl.classList.remove('hidden');
      return;
    }

    if (endedMode === 'intro') {
      this.enemies.clearAll();
      this.hud.setPhase('playing');
      this.hud.showStageBanner(1, this.activeArc);
    } else if (endedMode === 'trans-1-2') {
      if (!this.cutsceneSwapped) {
        this.stageId = 2;
        this.world.buildStage(2, this.activeArc);
      }
      this.stageTimer = 0;
      this.spawnTimer = 1.0;
      this.stage2QteDone = false;
      this.stage2ExitQteDone = false;
      this.hud.setPhase('playing');
      this.hud.showStageBanner(2, this.activeArc);
      sound.setIntensity('normal');
      this.world.triggerShake(0.32);
    } else if (endedMode === 'trans-2-3') {
      if (!this.cutsceneSwapped) {
        this.stageId = 3;
        this.world.buildStage(3, this.activeArc);
      }
      this.stageTimer = 0;
      this.spawnTimer = 1.0;
      this.stage3QteDone = false;
      this.stage3ExitQteDone = false;
      this.stage3BossSpawned = true;
      this.enemies.spawnCentipedeTitan(this.activeArc, this.p2.active);
      this.startCutscene('boss-intro', 5.8);
    } else if (endedMode === 'trans-3-4') {
      if (!this.cutsceneSwapped) {
        this.stageId = 4;
        this.world.buildStage(4, this.activeArc);
      }
      this.stageTimer = 0;
      this.spawnTimer = 1.0;
      this.stage4QteDone = false;
      this.empCharge = 0;
      this.hud.setPhase('playing');
      this.hud.showStageBanner(4, this.activeArc);
      sound.setIntensity('boss');
      this.world.triggerShake(0.32);
    } else if (endedMode === 'boss-intro') {
      this.hud.setPhase('playing');
      this.hud.showStageBanner(3, this.activeArc);
    } else if (endedMode === 'boss-defeat') {
      this.enemies.clearCollapsingBoss();
      this.hud.setPhase('playing');
      this.startCutscene('trans-3-4', 2.8);
    } else if (endedMode === 'victory-outro') {
      this.world.resetEmpWave();
      this.endGame(true);
    }
  }

  private enterStage(id: StageId, showBanner = true): void {
    this.stageId = id;
    this.stageTimer = 0;
    this.spawnTimer = 1.0;
    this.stage1QteDone = false;
    this.stage2QteDone = false;
    this.stage2ExitQteDone = false;
    this.stage3BossSpawned = false;
    this.stage3QteDone = false;
    this.stage3ExitQteDone = false;
    this.stage4QteDone = false;
    this.enemies.clearAll();
    this.world.buildStage(id, this.activeArc);
    if (showBanner) this.hud.showStageBanner(id, this.activeArc);
    sound.setIntensity(id >= 3 ? 'boss' : 'normal');

    if (id === 3) {
      this.stage3BossSpawned = true;
      this.enemies.spawnCentipedeTitan(this.activeArc, this.p2.active);
      this.startCutscene('boss-intro', 5.8);
    }
  }

  private handleActiveCool(_playerId: 1 | 2): void {
    // Full-auto mode: no reload / no overheat lockout
  }

  private handleQtePress(playerId: 1 | 2): void {
    if (this.phase !== 'playing' || !this.qte.active) return;
    const p = playerId === 1 ? this.p1 : this.p2;
    if (!p.active) return;
    p.qtePressed = true;

    const bothReady = this.p2.active ? this.p1.qtePressed && this.p2.qtePressed : this.p1.qtePressed;
    if (bothReady) {
      this.resolveQte(true);
    }
  }

  private startQte(
    title: string,
    actionText: string,
    effectType: 'nitro' | 'shock' | 'emp',
    durationSec: number,
    onSuccess: () => void,
    onFail: () => void
  ): void {
    this.p1.qtePressed = false;
    this.p2.qtePressed = false;
    this.qteTotalCount++;
    this.qte = {
      active: true,
      title,
      actionText,
      effectType,
      timer: durationSec,
      maxTimer: durationSec,
      onSuccess,
      onFail,
    };
    sound.playQteAlert();
    sound.speakWarning(`Warning. ${title.replace(/[^a-zA-Z0-9 ]/g, '')}. Press Overdrive.`);
  }

  private resolveQte(success: boolean): void {
    if (!this.qte.active) return;
    const { effectType, onSuccess, onFail } = this.qte;
    this.qte.active = false;
    this.p1.qtePressed = false;
    this.p2.qtePressed = false;

    if (success) {
      this.qteSuccessCount++;
      sound.playOverdrive(effectType);
      if (effectType === 'nitro') {
        this.world.triggerNitro();
        this.hud.flashFx('nitro', 450);
      } else if (effectType === 'shock') {
        this.shockShieldTimer = 3.2;
        this.world.triggerShockShield();
        this.enemies.clearAllNonBoss(true);
        this.hud.flashFx('shock', 450);
      } else if (effectType === 'emp') {
        this.enemies.clearAll();
        this.hud.flashFx('nitro', 700);
      }
      this.p1.score += 1000;
      if (this.p2.active) this.p2.score += 1000;
      onSuccess?.();
    } else {
      onFail?.();
    }
  }

  private noteEnemiesSpawned(count: number): void {
    this.enemySpawnCounter += count;
    if (this.enemySpawnCounter >= 3) {
      this.enemySpawnCounter %= 3;
      sound.playEnemyWave();
    }
  }

  private showPickupToast(text: string, isEmp: boolean): void {
    this.pickupToast.textContent = text;
    this.pickupToast.classList.toggle('emp', isEmp);
    this.pickupToast.classList.remove('hidden');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.pickupToast.classList.add('hidden');
    }, 1800);
  }

  private damageHull(amount: number, source?: 'swarm' | 'mantis' | 'web' | 'missile'): void {
    if (this.phase !== 'playing' || this.shockShieldTimer > 0 || this.world.isLookingBack()) return;

    // Bonus shield absorbs damage before hull HP
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, amount);
      this.shield = Math.max(0, this.shield - absorbed);
      const remaining = amount - absorbed;
      this.hud.flashFx('shock', 180);
      if (remaining <= 0) {
        this.world.triggerShake(0.2);
        return;
      }
      amount = remaining;
    }

    this.hull = Math.max(0, this.hull - amount);
    this.world.triggerShake(0.45);
    this.hud.flashFx('hit', 220);
    if (source === 'swarm') sound.playSwarmHit();
    else if (source === 'mantis') sound.playMantisHit();
    else if (source === 'web') sound.playSpiderHit();
    else if (source === 'missile') sound.playBossMissileHit();
    else sound.playHullHit();
    this.syncCrackOverlay();

    // Instant impact flash on windshield cracks
    this.crackOverlay.classList.add('show');
    if (this.crackTimeout !== null) window.clearTimeout(this.crackTimeout);
    this.crackTimeout = window.setTimeout(() => {
      this.crackOverlay.classList.remove('show');
    }, 900);

    if (this.hull <= 0) {
      this.endGame(false);
    }
  }

  private handleEnemyDestroyed(enemy: EnemyEntity): void {
    sound.playExplosion(enemy.kind === 'centipede-titan');
    this.addSyncCharge(enemy.kind === 'byte-swarm' ? 14 : 28);
    if (enemy.kind === 'centipede-titan' && this.phase === 'playing' && this.cutsceneMode === 'none') {
      this.stage3ExitQteDone = true;
      this.startCutscene('boss-defeat', 4.8);
    }
  }

  private addSyncCharge(amount: number): void {
    this.sync.charge += amount;
    if (this.sync.charge >= 100) {
      this.sync.charge = 0;
      this.sync.multiplier = Math.min(4, this.sync.multiplier + 1);
      this.sync.electricTimer = 6.0;
      this.sync.totalSyncTriggers++;
    }
  }

  private updatePlayerWeapon(p: PlayerState, dt: number): void {
    if (!p.active) return;

    if (p.fireCooldown > 0) p.fireCooldown -= dt;

    // Full-auto mode: no reload / no overheat lockout
    p.overheated = false;
    if (p.firing) {
      p.heat = Math.min(100, p.heat + 120 * dt);
    } else {
      p.heat = Math.max(0, p.heat - 140 * dt);
    }

    if (p.firing && p.fireCooldown <= 0) {
      p.fireCooldown = 0.085;
      this.world.triggerGunRecoil(p.id);
      this.firePlayerShot(p);
    }
  }

  private firePlayerShot(p: PlayerState): void {
    p.shotsFired++;
    const electric = this.sync.electricTimer > 0;
    if (this.activeArc === 'desert') {
      sound.playBredetShot(p.id, electric);
    } else {
      sound.playPlasmaShot(p.id, electric);
    }

    const ndc = new THREE.Vector2(p.x * 2 - 1, -(p.y * 2 - 1));
    this.raycaster.setFromCamera(ndc, this.world.camera);

    const hits = this.raycaster.intersectObjects(this.enemies.hitMeshes, false);
    const muzzle = this.world.getMuzzleWorldPos(p.id);
    let targetPoint = new THREE.Vector3();
    this.raycaster.ray.at(55, targetPoint);

    if (hits.length > 0) {
      const hitObj = hits[0].object;
      targetPoint = hits[0].point.clone();
      const { enemyId, isWeakPoint, isOrb, projectileId, powerupId } = hitObj.userData as {
        enemyId?: number;
        isWeakPoint?: boolean;
        isOrb?: boolean;
        projectileId?: number;
        powerupId?: number;
      };

      const dmg = electric ? 1.8 : 1.0;

      if (powerupId !== undefined) {
        const pu = this.enemies.collectPowerUp(powerupId);
        if (pu) {
          p.shotsHit++;
          sound.playPowerUp();
          this.particles.spawnExplosion(pu.pos, pu.kind === 'repair' ? 0x00ff88 : 0x00f3ff, 14, 1.1);
          if (pu.kind === 'repair') {
            if (this.hull >= 100) {
              this.shield = Math.min(100, this.shield + 20);
              this.hud.flashFx('shock', 240);
              this.showPickupToast(`+20% SHIELD AKTIF! (${Math.round(this.shield)}%)`, true);
              sound.speakWarning('Shield boosted.');
            } else {
              const healed = this.hull + 20;
              if (healed > 100) {
                const overflow = healed - 100;
                this.hull = 100;
    this.syncCrackOverlay();
                this.shield = Math.min(100, this.shield + overflow);
                this.showPickupToast(`HULL 100% +${Math.round(overflow)}% SHIELD!`, true);
              } else {
                this.hull = healed;
                this.syncCrackOverlay();
                this.showPickupToast('+20% HULL REPAIRED', false);
              }
              sound.speakWarning('Hull repaired.');
            }
          } else {
            // Always keep center Auto-Laser helper untouched!
            this.autoTurretTimer = 12.0;
            this.autoTurretCooldown = 0.08;
            this.world.setAutoTurretActive(true);

            // In Cybercity & Desert: Mini EMP shockwave triggers automatically at 3/3 charges!
            if (this.activeArc === 'cybercity' || this.activeArc === 'desert') {
              this.miniEmpCharges = Math.min(3, this.miniEmpCharges + 1);
              if (this.miniEmpCharges >= 3) {
                this.miniEmpCharges = 0;
                this.enemies.clearAllNonBoss(true);
                this.world.triggerMiniEmpWave(this.activeArc === 'desert' ? 0xf59e0b : 0x00f3ff);
                this.world.triggerShake(0.62);
                this.hud.flashFx(this.activeArc === 'desert' ? 'shock' : 'nitro', 460);
                sound.playOverdrive('emp');
                this.showPickupToast('MINI EMP 3/3! GELOMBANG KEJUT AKTIF!', true);
                sound.speakWarning('Mini EMP charged. Detonating.');
              } else {
                this.hud.flashFx(this.activeArc === 'desert' ? 'shock' : 'nitro', 220);
                this.showPickupToast(`MINI EMP ${this.miniEmpCharges}/3 + AUTO-LASER (12s)!`, true);
                sound.speakWarning(`Mini EMP charge ${this.miniEmpCharges} of 3. Auto laser online.`);
              }
            } else {
              this.enemies.clearAllNonBoss(true);
              this.hud.flashFx('nitro', 320);
              this.showPickupToast('MINI EMP + AUTO-LASER AKTIF (12s)!', true);
              sound.speakWarning('Mini EMP and auto laser online.');
            }
          }
          p.score += 300;
        }
      } else if (projectileId !== undefined) {
        const res = this.enemies.damageProjectile(projectileId, dmg);
        if (res.hit) {
          p.shotsHit++;
          p.score += 120 * this.sync.multiplier;
          sound.playHit(false);
        }
      } else if (enemyId !== undefined) {
        const res = this.enemies.damageEnemy(enemyId, dmg, Boolean(isWeakPoint), Boolean(isOrb));
        if (res.hit) {
          p.shotsHit++;
          sound.playHit(res.crit);
          const pts = (res.crit ? 120 : 50) * this.sync.multiplier;
          p.score += pts;

          // Sync Bonus detection: both players hitting same target within 1.5s
          if (p.id === 1) {
            this.sync.lastP1TargetId = enemyId;
            this.sync.lastP1HitTime = this.elapsed;
          } else {
            this.sync.lastP2TargetId = enemyId;
            this.sync.lastP2HitTime = this.elapsed;
          }
          if (
            this.p2.active &&
            this.sync.lastP1TargetId === this.sync.lastP2TargetId &&
            Math.abs(this.sync.lastP1HitTime - this.sync.lastP2HitTime) < 1.5
          ) {
            this.addSyncCharge(12);
          } else if (!this.p2.active && res.crit) {
            this.addSyncCharge(8);
          }

          // Electric Chain Lightning to a nearby enemy!
          if (electric && this.enemies.enemies.length > 1) {
            const other = this.enemies.enemies.find((e) => e.id !== enemyId);
            if (other) {
              this.particles.spawnLightningArc(targetPoint, other.group.position);
              this.enemies.damageEnemy(other.id, 0.8, false);
            }
          }
        }
      }
    }

    if (this.net.role === 'host' && this.net.connected) {
      this.net.send({ type: 'host_bolt', playerId: p.id, tx: targetPoint.x, ty: targetPoint.y, tz: targetPoint.z, electric });
    }
    this.particles.spawnPlasmaBolt(muzzle, targetPoint, p.colorHex, electric);
  }

  private updateStageDirector(dt: number): void {
    this.stageTimer += dt;
    this.spawnTimer -= dt;
    this.powerUpTimer -= dt;
    const cfg = getStageConfig(this.activeArc, this.stageId);

    // Periodically spawn a shootable Repair Hull or Mini EMP bonus core
    if (this.powerUpTimer <= 0 && !this.qte.active) {
      this.powerUpTimer = 12 + Math.random() * 4;
      const kind = this.hull < 55 ? (Math.random() < 0.6 ? 'repair' : 'emp-mini') : Math.random() < 0.55 ? 'emp-mini' : 'repair';
      this.enemies.spawnPowerUp(kind);
    }

    if (this.stageId === 1) {
      // Stage 1: Night Market — Byte-Swarm & Volt-Spider + Bridge Jump QTE
      if (this.spawnTimer <= 0 && this.stageTimer < cfg.durationSec - 8) {
        this.spawnTimer = 2.6;
        if (this.enemies.enemies.length < 9) {
          const swarmN = 3 + Math.floor(Math.random() * 2);
          this.enemies.spawnByteSwarm(swarmN, this.activeArc);
          let spawned = swarmN;
          if (this.stageTimer > 18 && Math.random() < 0.55) {
            this.enemies.spawnVoltSpider(this.activeArc);
            spawned += 1;
          }
          this.noteEnemiesSpawned(spawned);
        }
      }
      if (!this.stage1QteDone && this.stageTimer >= cfg.durationSec - 6) {
        this.stage1QteDone = true;
        this.startQte(
          'JEMBATAN PUTUS!',
          'TEKAN OVERDRIVE [SPACE / F] UNTUK MELOMPAT KE SKYWAY!',
          'nitro',
          4.5,
          () => this.startCutscene('trans-1-2', 2.8),
          () => {
            this.damageHull(18);
            if (this.hull > 0) this.startCutscene('trans-1-2', 2.8);
          }
        );
      }
    } else if (this.stageId === 2) {
      // Stage 2: Skyway — Heavy Rain, Mantis-Ripper flankers + Shock Shield QTE + Tunnel Entry QTE
      if (this.spawnTimer <= 0 && this.stageTimer < cfg.durationSec - 7) {
        this.spawnTimer = 2.4;
        if (this.enemies.enemies.length < 9) {
          this.enemies.spawnMantisRipper(Math.random() < 0.5 ? -1 : 1, this.activeArc);
          let spawned = 1;
          if (Math.random() < 0.65) {
            this.enemies.spawnByteSwarm(3, this.activeArc);
            spawned += 3;
          }
          if (Math.random() < 0.45) {
            this.enemies.spawnVoltSpider(this.activeArc);
            spawned += 1;
          }
          this.noteEnemiesSpawned(spawned);
        }
      }
      if (!this.stage2QteDone && this.stageTimer >= 46) {
        this.stage2QteDone = true;
        this.startQte(
          'SERGAPAN KAWANAN MANTIS!',
          'AKTIFKAN PERISAI KEJUT (OVERDRIVE)!',
          'shock',
          4.0,
          () => {},
          () => this.damageHull(24)
        );
      }
      if (!this.stage2ExitQteDone && this.stageTimer >= cfg.durationSec - 6) {
        this.stage2ExitQteDone = true;
        this.startQte(
          'GERBANG TEROWONGAN BIO-REAKTOR!',
          'TEKAN OVERDRIVE [SPACE / F] UNTUK MENEMBUS TEROWONGAN!',
          'nitro',
          4.5,
          () => this.startCutscene('trans-2-3', 2.8),
          () => {
            this.damageHull(18);
            if (this.hull > 0) this.startCutscene('trans-2-3', 2.8);
          }
        );
      }
    } else if (this.stageId === 3) {
      // Stage 3: Bio-Reactor Tunnel — Boss Centipede Titan
      if (!this.stage3BossSpawned && this.stageTimer >= 2.5) {
        this.stage3BossSpawned = true;
        this.enemies.spawnCentipedeTitan(this.activeArc);
      }
      if (this.spawnTimer <= 0 && this.stageTimer > 8 && !this.stage3ExitQteDone) {
        this.spawnTimer = 4.2;
        if (this.enemies.enemies.length < 5) {
          this.enemies.spawnByteSwarm(2, this.activeArc);
          this.noteEnemiesSpawned(2);
        }
      }
      if (!this.stage3QteDone && this.stageTimer >= 42 && !this.stage3ExitQteDone) {
        this.stage3QteDone = true;
        this.startQte(
          'CENTIPEDE TITAN MENYERANG!',
          'TEKAN OVERDRIVE UNTUK PERISAI KEJUT!',
          'shock',
          4.0,
          () => {},
          () => this.damageHull(25)
        );
      }
      const boss = this.enemies.getBoss();
      if (this.stage3BossSpawned && (!boss || this.stageTimer >= cfg.durationSec) && !this.qte.active && !this.stage3ExitQteDone) {
        this.stage3ExitQteDone = true;
        this.startQte(
          'REAKTOR KRITIS!',
          'TEKAN OVERDRIVE [SPACE / F] UNTUK MELUNCUR KE ATAP!',
          'nitro',
          4.5,
          () => this.startCutscene('trans-3-4', 2.8),
          () => {
            this.damageHull(18);
            if (this.hull > 0) this.startCutscene('trans-3-4', 2.8);
          }
        );
      }
    } else if (this.stageId === 4) {
      // Stage 4: HIVE-9 Tower Rooftop — Charge EMP 0%..100% + Final QTE
      this.empCharge = Math.min(100, this.empCharge + (100 / (cfg.durationSec - 8)) * dt);

      if (this.spawnTimer <= 0 && this.empCharge < 98) {
        this.spawnTimer = 2.2;
        if (this.enemies.enemies.length < 10) {
          this.enemies.spawnByteSwarm(3, this.activeArc);
          let spawned = 3;
          if (Math.random() < 0.55) {
            this.enemies.spawnVoltSpider(this.activeArc);
            spawned += 1;
          }
          if (Math.random() < 0.5) {
            this.enemies.spawnMantisRipper(Math.random() < 0.5 ? -1 : 1, this.activeArc);
            spawned += 1;
          }
          this.noteEnemiesSpawned(spawned);
        }
      }

      if (!this.stage4QteDone && this.empCharge >= 100) {
        this.stage4QteDone = true;
        this.startQte(
          'INTI EMP 100% PENUH!',
          'TEKAN OVERDRIVE BERSAMA UNTUK MEMUTUS HIVE-9!',
          'emp',
          5.0,
          () => this.startCutscene('victory-outro', this.activeArc === 'desert' ? 18.0 : 12.0),
          () => {
            this.damageHull(20);
            if (this.hull > 0) this.startCutscene('victory-outro', this.activeArc === 'desert' ? 18.0 : 12.0);
          }
        );
      }
    }
  }

  private endGame(victory: boolean): void {
    sound.stopOrbChargeLoop();
    if (!victory) sound.stopEngineLoop();
    this.clearBlackout();
    this.phase = victory ? 'victory' : 'gameover';
    this.hud.setPhase(this.phase);
    sound.setIntensity('normal');
    if (!victory) {
      this.world.triggerShipDestruction();
      sound.playExplosion(true);
      this.particles.spawnExplosion(new THREE.Vector3(0, 1.5, -2.5), 0xff4500, 32, 2.2);
      this.particles.spawnExplosion(new THREE.Vector3(-1.4, 1.4, -2.2), 0x00f3ff, 22, 1.6);
      this.particles.spawnExplosion(new THREE.Vector3(1.4, 1.4, -2.2), 0xff00e5, 22, 1.6);
    }

    const btnNextArc = document.getElementById('btn-next-arc')!;
    const nextArc = ARCS[this.activeArc].nextArc;
    if (victory && nextArc) {
      btnNextArc.textContent = `Lanjut ke ${ARCS[nextArc].title}`;
      btnNextArc.classList.remove('hidden');
    } else {
      btnNextArc.classList.add('hidden');
    }

    const totalFired = this.p1.shotsFired + this.p2.shotsFired;
    const totalHit = this.p1.shotsHit + this.p2.shotsHit;
    const acc = totalFired > 0 ? Math.round((totalHit / totalFired) * 100) : 0;

    this.hud.showEndScreen(
      victory,
      this.p1.score + this.p2.score,
      acc,
      this.sync.totalSyncTriggers,
      this.qteSuccessCount,
      this.qteTotalCount
    );
    if (this.net.role === 'host' && this.net.connected) {
      this.net.send({
        type: 'host_end',
        victory,
        totalScore: this.p1.score + this.p2.score,
        accuracyPct: acc,
        syncCount: this.sync.totalSyncTriggers,
        qteSuccess: this.qteSuccessCount,
        qteTotal: this.qteTotalCount,
      });
    }
  }

  private handleNetPacket(pkt: NetPacket): void {
    if (this.net.role === 'host') {
      if (pkt.type === 'guest_input') {
        this.p2.active = true;
        this.p2.x = pkt.x;
        this.p2.y = pkt.y;
        this.p2.firing = pkt.firing;
        if (pkt.qtePressed && this.qte.active) {
          this.handleQtePress(2);
        }
        if (pkt.blackoutTap && this.blackoutActive) {
          this.advanceBlackoutClear();
        }
      }
      return;
    }

    if (this.net.role === 'guest') {
      if (pkt.type === 'host_start') {
        document.getElementById('screen-room')!.classList.add('hidden');
        document.getElementById('screen-mode')!.classList.add('hidden');
        document.getElementById('screen-arc')!.classList.add('hidden');
        document.getElementById('screen-title')!.classList.add('hidden');
        this.activeArc = pkt.arcId;
        sound.startMusic(this.activeArc);
        this.enemies.clearAll();
        this.particles.clear();
        this.world.resetEmpWave();
        this.world.buildStage(1, pkt.arcId);
        this.stageId = 1;
        this.p1.active = true;
        this.p2.active = true;
        this.phase = 'playing';
        this.hud.setPhase('playing');
      } else if (pkt.type === 'host_stage') {
        this.activeArc = pkt.arcId;
        this.stageId = pkt.stageId;
        this.enemies.clearCollapsingBoss();
        this.world.buildStage(pkt.stageId, pkt.arcId);
        if (pkt.showBanner) this.hud.showStageBanner(pkt.stageId, pkt.arcId);
        sound.setIntensity(pkt.stageId >= 3 ? 'boss' : 'normal');
      } else if (pkt.type === 'host_cutscene') {
        if (this.cutsceneMode !== pkt.mode) {
          this.startCutscene(pkt.mode, pkt.durationSec);
        }
      } else if (pkt.type === 'host_cutscene_end') {
        this.finishCutscene(true);
      } else if (pkt.type === 'host_fx') {
        this.hud.flashFx(pkt.fx, pkt.durationMs);
      } else if (pkt.type === 'host_explosion') {
        this.particles.spawnExplosion(new THREE.Vector3(pkt.x, pkt.y, pkt.z), pkt.color, pkt.count, pkt.scale);
        sound.playExplosion(pkt.scale >= 2);
      } else if (pkt.type === 'host_bolt') {
        const muzzle = this.world.getMuzzleWorldPos(pkt.playerId);
        this.particles.spawnPlasmaBolt(
          muzzle,
          new THREE.Vector3(pkt.tx, pkt.ty, pkt.tz),
          pkt.playerId === 1 ? 0x00f3ff : 0xff00e5,
          pkt.electric
        );
        this.world.triggerGunRecoil(pkt.playerId);
      } else if (pkt.type === 'host_state') {
        // Host only sends host_state during active combat — immediately release guest if still stuck in any cutscene!
        if (this.cutsceneMode !== 'none') {
          this.finishCutscene(true);
        }
        if (this.activeArc !== pkt.arcId || this.stageId !== pkt.stageId) {
          this.activeArc = pkt.arcId;
          this.stageId = pkt.stageId;
          if (pkt.stageId !== 3) this.enemies.clearCollapsingBoss();
          this.world.buildStage(pkt.stageId, pkt.arcId);
        }
        this.hull = pkt.hull;
        this.syncCrackOverlay();
        this.empCharge = pkt.empCharge;
        if (typeof pkt.miniEmpCharges === 'number') {
          this.miniEmpCharges = pkt.miniEmpCharges;
        }
        this.p1.x = pkt.p1.x;
        this.p1.y = pkt.p1.y;
        this.p1.firing = pkt.p1.firing;
        this.p1.score = pkt.p1.score;
        this.p1.qtePressed = pkt.p1.qtePressed;
        this.p2.x = this.guestLocalX;
        this.p2.y = this.guestLocalY;
        this.p2.firing = this.guestLocalFiring;
        this.p2.score = pkt.p2.score;
        this.p2.qtePressed = pkt.p2.qtePressed;
        this.sync.multiplier = pkt.sync.multiplier;
        this.sync.charge = pkt.sync.charge;
        this.sync.electricTimer = pkt.sync.electricTimer;
        this.sync.totalSyncTriggers = pkt.sync.totalSyncTriggers;
        this.qte = { ...this.qte, ...pkt.qte };

        // Sync Phase 3 HIVE-9 Blackout overlay on Guest
        if (pkt.blackout && pkt.blackout.active) {
          this.blackoutActive = true;
          this.blackoutKey = pkt.blackout.key;
          this.blackoutProgress = pkt.blackout.progress;
          this.blackoutKeyLabel.textContent = pkt.blackout.key;
          this.blackoutBarFill.style.width = `${Math.round(pkt.blackout.progress)}%`;
          const smokeEl = this.blackoutOverlay.querySelector('.blackout-smoke') as HTMLElement | null;
          if (smokeEl) {
            smokeEl.style.opacity = String(Math.max(0.05, 1 - pkt.blackout.progress / 100));
            smokeEl.style.transform = `scale(${(1.03 - pkt.blackout.progress * 0.0005).toFixed(3)}) translateY(${Math.round(pkt.blackout.progress * 0.35)}px)`;
          }
          this.blackoutOverlay.classList.remove('hidden');
        } else if (this.blackoutActive) {
          this.clearBlackout();
        }

        // Sync boss phase & Sparky orb bar on Guest
        const boss = this.enemies.getBoss();
        if (boss && pkt.bossPhase) boss.bossPhase = pkt.bossPhase;
        if (boss && pkt.orbState) {
          boss.orbActive = pkt.orbState.active;
          boss.orbHp = pkt.orbState.hpRatio * (boss.orbMaxHp ?? 1);
          boss.orbTimer = pkt.orbState.timer;
          boss.sparkyStage = pkt.orbState.coilStage;
        }

        this.enemies.syncFromSnapshot(pkt.enemies, pkt.projectiles, pkt.arcId);
        this.world.aimTurrets(this.p1.x, this.p1.y, this.p2.x, this.p2.y);
      } else if (pkt.type === 'host_end') {
        this.phase = pkt.victory ? 'victory' : 'gameover';
        if (!pkt.victory) {
          this.world.triggerShipDestruction();
          sound.playExplosion(true);
          this.particles.spawnExplosion(new THREE.Vector3(0, 1.5, -2.5), 0xff4500, 30, 2.0);
        }
        this.hud.setPhase(this.phase);
        this.hud.showEndScreen(pkt.victory, pkt.totalScore, pkt.accuracyPct, pkt.syncCount, pkt.qteSuccess, pkt.qteTotal);
      } else if (pkt.type === 'host_menu') {
        this.returnToMenu();
      }
    }
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.phase === 'playing' && this.cutsceneMode !== 'none') {
      this.elapsed += dt;
      this.cutsceneTimer += dt;
      this.cutsceneFxTimer -= dt;
      const t = Math.min(1, this.cutsceneTimer / this.cutsceneDuration);

      if (this.cutsceneMode === 'intro') {
        if (this.cutsceneFxTimer <= 0) {
          this.cutsceneFxTimer = 0.45;
          const bx = (Math.random() - 0.5) * 18;
          const by = 2 + Math.random() * 8;
          const bz = -18 - Math.random() * 35;
          this.particles.spawnExplosion(new THREE.Vector3(bx, by, bz), Math.random() < 0.5 ? 0xff003c : 0xffbe0b, 16, 1.8);
          sound.playExplosion(false);
        }
        if (t > 0.62) {
          this.cineCaption.textContent = 'VALKYRIE-X MELUNCUR — LINDUNGI INTI EMP!';
        }
      } else if (this.cutsceneMode === 'trans-1-2') {
        if (!this.cutsceneSwapped && t >= 0.52) {
          this.cutsceneSwapped = true;
          this.stageId = 2;
          this.world.buildStage(2, this.activeArc);
          this.cineCaption.textContent = getStageConfig(this.activeArc, 2).name;
        }
      } else if (this.cutsceneMode === 'trans-2-3') {
        if (!this.cutsceneSwapped && t >= 0.52) {
          this.cutsceneSwapped = true;
          this.stageId = 3;
          this.world.buildStage(3, this.activeArc);
          this.cineCaption.textContent = getStageConfig(this.activeArc, 3).name;
        }
      } else if (this.cutsceneMode === 'trans-3-4') {
        if (!this.cutsceneSwapped && t >= 0.52) {
          this.cutsceneSwapped = true;
          this.stageId = 4;
          this.world.buildStage(4, this.activeArc);
          this.cineCaption.textContent = getStageConfig(this.activeArc, 4).name;
        }
        if (this.cutsceneFxTimer <= 0) {
          this.cutsceneFxTimer = 0.45;
          this.particles.spawnExplosion(new THREE.Vector3((Math.random() - 0.5) * 14, 1, -24), 0xff003c, 12, 1.4);
        }
      } else if (this.cutsceneMode === 'boss-intro') {
        const boss = this.enemies.getBoss();
        if (this.activeArc === 'desert') {
          if (t < 0.34) {
            this.cineKicker.textContent = 'PERINGATAN // DANGER ZONE';
            this.cineCaption.textContent = 'PUSARAN PASIR RAKSASA MUNCUL DI DEPAN TRUK!';
          } else if (t < 0.74) {
            this.cineKicker.textContent = 'CLASS-OMEGA TITAN';
            this.cineCaption.textContent = `${ARCS[this.activeArc].bossName} MELOMPAT DARI BAWAH PASIR!`;
          } else {
            this.cineKicker.textContent = 'JALAN TERBLOKIR — TRUK BERHENTI';
            this.cineCaption.textContent = 'HANCURKAN BOSS UNTUK LANJUT!';
          }
          if (boss) {
            if (t < 0.28) {
              // Deep beneath the sand while vortex builds momentum
              boss.group.position.set(-4.5, -10.5, -36);
              boss.group.rotation.set(0.35, 0.28, -0.18);
              this.enemies.tickBossCutscenePose(dt, false);
            } else if (t < 0.64) {
              // Curved banking leap out of the sand vortex with smooth cubic easing!
              const u = (t - 0.28) / 0.36;
              const ease = 1 - Math.pow(1 - u, 3);
              const arcY = Math.sin(u * Math.PI);
              boss.group.position.set(
                THREE.MathUtils.lerp(-4.5, 1.4, ease) - Math.sin(u * Math.PI) * 1.6,
                THREE.MathUtils.lerp(-10.5, 4.2, ease) + arcY * 6.4,
                THREE.MathUtils.lerp(-36, -24.5, ease)
              );
              boss.group.rotation.set(
                THREE.MathUtils.lerp(-0.42, 0.18, u),
                THREE.MathUtils.lerp(0.32, -0.12, ease),
                THREE.MathUtils.lerp(-0.28, 0.14, ease)
              );
              this.enemies.tickBossCutscenePose(dt, true);
            } else if (t < 0.82) {
              // Heavy impact slam -> damped recoil bounce -> firm ground settle!
              const u = (t - 0.64) / 0.18;
              const slam = Math.sin(u * Math.PI * 1.5) * Math.exp(-u * 2.4);
              boss.group.position.set(
                THREE.MathUtils.lerp(1.4, 0, u),
                3.15 - slam * 1.15,
                THREE.MathUtils.lerp(-24.5, -23.0, u)
              );
              boss.group.rotation.set(slam * 0.22, THREE.MathUtils.lerp(-0.12, 0, u), THREE.MathUtils.lerp(0.14, 0, u));
              this.enemies.tickBossCutscenePose(dt, true);
            } else {
              // Menacing roar glare with subtle breathing/tremor
              const u = (t - 0.82) / 0.18;
              boss.group.position.set(0, 3.15 + Math.sin(u * Math.PI * 4) * 0.14, -23.0);
              boss.group.rotation.set(-0.18 * Math.sin(u * Math.PI), Math.sin(u * Math.PI * 2) * 0.08, Math.sin(u * 36) * 0.02);
              this.enemies.tickBossCutscenePose(dt, true);
            }
          }
          if (t >= 0.64 && t < 0.70 && this.cutsceneFxTimer <= 0) {
            this.cutsceneFxTimer = 0.5;
            this.particles.spawnExplosion(new THREE.Vector3(0, 0.8, -24.5), 0xdca86e, 38, 2.4);
            this.world.triggerShake(1.2);
            sound.playExplosion(true);
          }
          this.particles.update(dt);
        } else {
          if (t < 0.28) {
            this.cineKicker.textContent = 'SINYAL ANCAMAN TINGKAT OMEGA';
            this.cineCaption.textContent = 'SESUATU YANG BESAR BANGKIT DI DALAM TEROWONGAN...';
          } else if (t < 0.58) {
            this.cineKicker.textContent = 'CLASS-OMEGA LEVIATHAN';
            this.cineCaption.textContent = `${ARCS[this.activeArc].bossName} — UNIT PEMUSNAH HIVE-9`;
          } else if (t < 0.82) {
            this.cineKicker.textContent = 'REAKTOR INTI KRITIS';
            this.cineCaption.textContent = 'BIDIK INTI MERAH & HANCURKAN RAHANGNYA!';
          } else {
            this.cineKicker.textContent = 'VALKYRIE-X SIAP TEMPUR';
            this.cineCaption.textContent = 'TEMBAK SEKARANG!';
          }
          if (boss) {
            // Smooth S-curve emergence from the deep dark tunnel
            const ease = 1 - Math.pow(1 - t, 3);
            boss.group.position.set(
              Math.sin(t * Math.PI * 2.5) * 4.2 * (1 - ease),
              THREE.MathUtils.lerp(0.6, 3.9, ease) + Math.sin(t * Math.PI * 2) * 0.45 * (1 - ease),
              THREE.MathUtils.lerp(-58, -23.5, ease)
            );
            boss.group.rotation.y = Math.cos(t * Math.PI * 2.5) * 0.26 * (1 - ease);
            boss.group.rotation.z = -Math.sin(t * Math.PI * 2.5) * 0.16 * (1 - ease);
          }
          this.enemies.tickBossCutscenePose(dt, t > 0.55);
          this.particles.update(dt);
        }
        if (this.cutsceneFxTimer <= 0) {
          this.cutsceneFxTimer = t > 0.58 && t < 0.82 ? 0.24 : 0.42;
          const bx = (Math.random() - 0.5) * 9;
          const by = 3.5 + Math.random() * 3.5;
          const bz = -25 - Math.random() * 8;
          this.particles.spawnExplosion(new THREE.Vector3(bx, by, bz), t < 0.82 ? 0xff003c : 0xffbe0b, 18, 1.65);
          if (boss) {
            this.particles.spawnLightningArc(
              new THREE.Vector3(boss.group.position.x + (Math.random() - 0.5) * 4.5, boss.group.position.y + 2.2, boss.group.position.z + 2.2),
              new THREE.Vector3(boss.group.position.x + (Math.random() - 0.5) * 6, boss.group.position.y - 0.5, boss.group.position.z - 8)
            );
          }
          this.world.triggerShake(t > 0.58 && t < 0.82 ? 0.52 : 0.32);
        }
      } else if (this.cutsceneMode === 'boss-defeat') {
        this.enemies.updateBossCollapse(t, dt);
        if (t < 0.78) {
          this.cineCaption.textContent = t < 0.4 ? 'ARMOR RUNTUH — LEDAKAN BERANTAI!' : 'INTI REAKTOR AKAN MELEDAK!';
          if (this.cutsceneFxTimer <= 0) {
            this.cutsceneFxTimer = 0.22;
            const segs = this.enemies.collapsingBossSegs;
            const idx = Math.min(segs.length - 1, Math.floor(t * (segs.length / 0.78)));
            const burstPos = segs[idx]
              ? segs[idx].getWorldPosition(new THREE.Vector3())
              : new THREE.Vector3((Math.random() - 0.5) * 6, 3.2, -28);
            this.particles.spawnExplosion(burstPos, Math.random() < 0.5 ? 0xff003c : 0xffbe0b, 20, 1.7);
            this.particles.spawnLightningArc(
              burstPos.clone().add(new THREE.Vector3(-2.5, 2.0, 1.0)),
              burstPos.clone().add(new THREE.Vector3(2.5, -1.5, -1.0))
            );
            sound.playExplosion(false);
            this.world.triggerShake(0.45);
          }
        } else if (!this.bossDefeatBurstDone) {
          this.bossDefeatBurstDone = true;
          this.cineKicker.textContent = 'ANOMALI HANCUR';
          this.cineCaption.textContent =
            this.activeArc === 'desert' ? 'BADAI PASIR MULAI MENDEKAT — MELAJU CEPAT!' : 'MELUNCUR KE PUNCAK MENARA HIVE-9...';
          const center = this.enemies.collapsingBoss?.position.clone() ?? new THREE.Vector3(0, 3.2, -28);
          this.particles.spawnExplosion(center, 0xffbe0b, 56, 3.0);
          this.particles.spawnExplosion(center.clone().add(new THREE.Vector3(0, 1, -2)), 0xff003c, 42, 2.8);
          this.enemies.clearCollapsingBoss();
          sound.playExplosion(true);
          this.world.triggerShake(0.95);
          this.hud.flashFx('hit', 360);
        }
        this.particles.update(dt);
      } else if (this.cutsceneMode === 'victory-outro') {
        if (this.activeArc === 'desert') {
          if (t < 0.36) {
            this.cineKicker.textContent = 'BADAI TORNADO MENDEKAT!';
            this.cineCaption.textContent = 'TRUK MENURUNI BUNKER LINGKARAN DI TEBING...';
          } else if (t < 0.52) {
            if (!this.outroAnomalyTriggered) {
              this.outroAnomalyTriggered = true;
              sound.playExplosion(true);
              this.world.triggerShake(1.1);
              sound.speakWarning('Hatch sealed. Tornado impact imminent.');
            }
            this.cineKicker.textContent = 'PALKA BAJA TERKUNCI';
            this.cineCaption.textContent = 'PINTU BUNKER MEMBANTING TERTUTUP RAPAT!';
          } else if (t < 0.86) {
            this.cineKicker.textContent = 'HANTAMAN TORNADO!';
            this.cineCaption.textContent = 'BADAI PASIR RAKSASA MENYAPU ATAS BUNKER...';
          } else if (!this.outroCliffTriggered) {
            this.outroCliffTriggered = true;
            this.cineKicker.textContent = 'MISI SELESAI';
            this.cineCaption.textContent = 'ARC 3: PADANG PASIR — SELAMAT!';
            this.cliffhangerCard.classList.remove('hidden');
          }
          if (this.cutsceneFxTimer <= 0) {
            this.cutsceneFxTimer = t > 0.45 ? 0.25 : 0.55;
            this.particles.spawnExplosion(
              new THREE.Vector3((Math.random() - 0.5) * 22, 2 + Math.random() * 10, -24 + (Math.random() - 0.5) * 8),
              0xdca86e,
              t > 0.45 ? 24 : 14,
              t > 0.45 ? 2.1 : 1.6
            );
          }
        } else if (t < 0.38) {
          if (this.cutsceneFxTimer <= 0) {
            this.cutsceneFxTimer = 0.4;
            const col = Math.random() < 0.5 ? 0x00f3ff : 0x00ff88;
            this.particles.spawnExplosion(
              new THREE.Vector3((Math.random() - 0.5) * 28, 6 + Math.random() * 16, -24 - Math.random() * 30),
              col,
              18,
              1.6
            );
          }
        } else {
          if (!this.outroAnomalyTriggered) {
            this.outroAnomalyTriggered = true;
            this.cineKicker.textContent = 'TUNGGU... ANOMALI TERDETEKSI!';
            this.cineCaption.textContent = 'PROTOKOL OMEGA-0 AKTIF DI BAWAH MENARA...';
            this.hud.flashFx('hit', 420);
            this.world.triggerShake(0.65);
            sound.setIntensity('boss');
            sound.playQteAlert();
            sound.playExplosion(true);
            sound.speakWarning('Warning. Unknown signal detected beneath the tower. Protocol Omega Zero active.');
          }
          if (this.cutsceneFxTimer <= 0) {
            this.cutsceneFxTimer = 0.55;
            this.particles.spawnExplosion(
              new THREE.Vector3((Math.random() - 0.5) * 26, 10 + Math.random() * 14, -56 - Math.random() * 16),
              Math.random() < 0.5 ? 0xff0055 : 0xc026d3,
              14,
              1.8
            );
          }
          if (!this.outroCliffTriggered && t >= 0.68) {
            this.outroCliffTriggered = true;
            this.cineKicker.textContent = 'BERSAMBUNG...';
            this.cineCaption.textContent = 'ANCAMAN BARU TELAH BANGKIT!';
            this.cliffhangerCard.classList.remove('hidden');
          }
        }
      }

      this.particles.update(dt);
      this.world.updateCutscene(this.cutsceneMode, t, dt, this.elapsed);

      if (this.cutsceneTimer >= this.cutsceneDuration) {
        this.finishCutscene();
      }
    } else if (this.phase === 'playing' && this.net.role === 'guest') {
      // Online Guest (P2): throttle input stream (~20 Hz or immediately on fire/QTE change)
      this.elapsed += dt;
      this.guestSendTimer -= dt;
      const stateChanged =
        this.guestLocalFiring !== this.lastSentGuestFiring ||
        this.guestLocalQte !== this.lastSentGuestQte;
      if (stateChanged || this.guestSendTimer <= 0) {
        this.guestSendTimer = 0.05;
        this.lastSentGuestFiring = this.guestLocalFiring;
        this.lastSentGuestQte = this.guestLocalQte;
        this.net.send({
          type: 'guest_input',
          x: this.guestLocalX,
          y: this.guestLocalY,
          firing: this.guestLocalFiring,
          qtePressed: this.guestLocalQte,
        });
      }
      this.p2.x = this.guestLocalX;
      this.p2.y = this.guestLocalY;
      this.p2.firing = this.guestLocalFiring;
      this.enemies.updateVisualsOnly(dt);
      this.particles.update(dt);
      this.world.update(dt, this.elapsed, this.enemies.enemies.length);

      const boss = this.enemies.getBoss();
      const bossRatio = boss ? boss.hp / boss.maxHp : null;
      this.hud.update(
        dt,
        this.stageId,
        this.hull,
        this.empCharge,
        bossRatio,
        this.p1,
        this.p2,
        { ...this.sync, multiplier: Math.floor(this.sync.multiplier) },
        this.qte,
        this.activeArc
      );
    } else if (this.phase === 'playing') {
      this.elapsed += dt;
      this.input.update(dt);
      this.world.aimTurrets(this.p1.x, this.p1.y, this.p2.active ? this.p2.x : this.p1.x, this.p2.active ? this.p2.y : this.p1.y);

      this.updatePlayerWeapon(this.p1, dt);
      this.updatePlayerWeapon(this.p2, dt);

      if (this.shockShieldTimer > 0) this.shockShieldTimer = Math.max(0, this.shockShieldTimer - dt);

      // Center-top auxiliary Auto-Laser Turret (from Mini-EMP pickup)
      if (this.autoTurretTimer > 0) {
        this.autoTurretTimer = Math.max(0, this.autoTurretTimer - dt);
        this.world.setAutoTurretActive(this.autoTurretTimer > 0);
        this.autoTurretCooldown -= dt;

        const target = this.enemies.enemies[0];
        if (target && this.autoTurretTimer > 0) {
          const targetPos = target.group.position.clone();
          this.world.aimAutoTurretAt(targetPos);
          if (this.autoTurretCooldown <= 0) {
            this.autoTurretCooldown = 0.28;
            const muzzle = this.world.getAutoTurretMuzzlePos();
            this.particles.spawnPlasmaBolt(muzzle, targetPos, 0xffbe0b, true);
            if (this.activeArc === 'desert') sound.playBredetShot(1, true);
            else sound.playPlasmaShot(1, true);
            const res = this.enemies.damageEnemy(target.id, 0.85, false, false);
            if (res.hit) {
              this.p1.score += 65;
              if (res.killed) {
                this.particles.spawnExplosion(targetPos, 0xffbe0b, 10, 1.0);
              }
            }
          }
        }
      }

      if (this.sync.electricTimer > 0) {
        this.sync.electricTimer = Math.max(0, this.sync.electricTimer - dt);
      } else {
        this.sync.charge = Math.max(0, this.sync.charge - 4 * dt);
        if (this.sync.charge === 0 && this.sync.multiplier > 1) {
          this.sync.multiplier = Math.max(1, this.sync.multiplier - dt * 0.1);
        }
      }

      if (this.qte.active) {
        this.qte.timer -= dt;
        if (this.qte.timer <= 0) {
          this.resolveQte(false);
        }
      }

      this.updateStageDirector(dt);
      this.enemies.update(dt, this.shockShieldTimer > 0);
      this.particles.update(dt);
      this.world.update(dt, this.elapsed, this.enemies.enemies.length);

      const boss = this.enemies.getBoss();
      const bossRatio = boss ? boss.hp / boss.maxHp : null;

      // Periodic Cybercity Centipede Titan roar mid-fight with subtle camera tremor
      if (boss && this.activeArc === 'cybercity' && this.cutsceneMode === 'none') {
        this.bossRoarTimer -= dt;
        if (this.bossRoarTimer <= 0) {
          this.bossRoarTimer = 11 + Math.random() * 4;
          sound.playBossRoar();
          this.world.triggerShake(0.32);
        }
      }

      // Spawn cracking Sparky-style electric lightning arcs across coils into the charging orb!
      if (boss && boss.orbActive && boss.orbMesh && boss.sparkyCoils && Math.random() < (boss.sparkyStage ?? 1) * 0.14) {
        const cIdx = Math.floor(Math.random() * Math.min(3, boss.sparkyStage ?? 1));
        const coilPos = boss.sparkyCoils[cIdx].getWorldPosition(new THREE.Vector3());
        const orbPos = boss.orbMesh.getWorldPosition(new THREE.Vector3());
        this.particles.spawnLightningArc(coilPos, orbPos);
      }

      const orbState =
        boss && boss.orbActive
          ? {
              active: true,
              hpRatio: (boss.orbHp ?? 0) / (boss.orbMaxHp ?? 1),
              timer: boss.orbTimer ?? 0,
              coilStage: boss.sparkyStage ?? 1,
            }
          : undefined;

      this.hud.update(
        dt,
        this.stageId,
        this.hull,
        this.empCharge,
        bossRatio,
        this.p1,
        this.p2,
        { ...this.sync, multiplier: Math.floor(this.sync.multiplier) },
        this.qte,
        this.activeArc,
        boss?.bossPhase,
        orbState,
        this.shield,
        this.miniEmpCharges
      );

      // Host authoritative state broadcast (~15 Hz with backpressure guard)
      if (this.net.role === 'host' && this.net.connected) {
        this.netSyncTimer -= dt;
        if (this.netSyncTimer <= 0) {
          this.netSyncTimer = 0.065;
          const snap = this.enemies.getSnapshots();
          this.net.send({
            type: 'host_state',
            arcId: this.activeArc,
            stageId: this.stageId,
            hull: this.hull,
            empCharge: this.empCharge,
            miniEmpCharges: this.miniEmpCharges,
            bossHpRatio: bossRatio,
            bossPhase: boss?.bossPhase,
            orbState: orbState
              ? {
                  active: orbState.active,
                  hpRatio: orbState.hpRatio,
                  timer: orbState.timer,
                  coilStage: orbState.coilStage,
                }
              : undefined,
            blackout: this.blackoutActive
              ? { active: true, key: this.blackoutKey, progress: this.blackoutProgress }
              : { active: false, key: this.blackoutKey, progress: 0 },
            p1: { x: this.p1.x, y: this.p1.y, firing: this.p1.firing, score: this.p1.score, qtePressed: this.p1.qtePressed },
            p2: { x: this.p2.x, y: this.p2.y, firing: this.p2.firing, score: this.p2.score, qtePressed: this.p2.qtePressed },
            sync: {
              multiplier: Math.floor(this.sync.multiplier),
              charge: this.sync.charge,
              electricTimer: this.sync.electricTimer,
              totalSyncTriggers: this.sync.totalSyncTriggers,
            },
            qte: {
              active: this.qte.active,
              title: this.qte.title,
              actionText: this.qte.actionText,
              effectType: this.qte.effectType,
              timer: this.qte.timer,
              maxTimer: this.qte.maxTimer,
            },
            enemies: snap.enemies,
            projectiles: snap.projectiles,
          });
        }
      }
    } else if (this.phase === 'title') {
      // Live animated 3D Valkyrie-X vs Centipede Titan battle behind main menu
      this.elapsed += dt;
      this.world.setMenuMode(true);
      this.world.updateMenuScene(dt, this.elapsed);
    } else if (this.phase === 'gameover') {
      this.world.setMenuMode(false);
      this.elapsed += dt;
      // Ongoing secondary hull explosions & tumbling wreckage!
      if (Math.random() < dt * 4.5) {
        const fxPos = new THREE.Vector3(
          (Math.random() - 0.5) * 3.0,
          0.6 + Math.random() * 1.4,
          -1.8 - Math.random() * 1.6
        );
        const col = Math.random() < 0.5 ? 0xff4500 : 0xffbe0b;
        this.particles.spawnExplosion(fxPos, col, 14, 1.2);
      }
      this.particles.update(dt);
      this.world.update(dt, this.elapsed);
    } else {
      this.world.setMenuMode(false);
      // Gentle background motion on pause/end
      this.elapsed += dt * 0.4;
      this.world.update(dt * 0.4, this.elapsed);
    }

    this.world.render();
    requestAnimationFrame(this.loop);
  };
}
