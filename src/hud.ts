import { ARCS, ArcId, GamePhase, PlayerState, QteState, StageId, SyncState, getStageConfig } from './types';

export class HudManager {
  private hud = document.getElementById('hud')!;
  private fxOverlay = document.getElementById('fx-overlay')!;

  private stageLabel = document.getElementById('stage-label')!;
  private scoreValue = document.getElementById('score-value')!;
  private hullPct = document.getElementById('hull-pct')!;
  private hullFill = document.getElementById('hull-bar-fill')!;

  private empWrap = document.getElementById('emp-charge-wrap')!;
  private empPct = document.getElementById('emp-pct')!;
  private empFill = document.getElementById('emp-bar-fill')!;
  private miniEmpWrap = document.getElementById('mini-emp-wrap')!;
  private miniEmpCells = [
    document.getElementById('mini-emp-c1')!,
    document.getElementById('mini-emp-c2')!,
    document.getElementById('mini-emp-c3')!,
  ];
  private miniEmpCount = document.getElementById('mini-emp-count')!;
  private lastMiniEmpShown = -1;

  private bossWrap = document.getElementById('boss-bar-wrap')!;
  private bossName = document.getElementById('boss-name')!;
  private bossPhaseTag = document.getElementById('boss-phase-tag')!;
  private bossHpPct = document.getElementById('boss-hp-pct')!;
  private bossFill = document.getElementById('boss-bar-fill')!;
  private bossPip1 = document.getElementById('boss-pip-1')!;
  private bossPip2 = document.getElementById('boss-pip-2')!;
  private bossPip3 = document.getElementById('boss-pip-3')!;
  private orbWrap = document.getElementById('orb-bar-wrap')!;
  private orbCoilLabel = document.getElementById('orb-coil-label')!;
  private orbFill = document.getElementById('orb-bar-fill')!;
  private orbTimerLabel = document.getElementById('orb-timer-label')!;

  private syncMult = document.getElementById('sync-mult')!;
  private syncFill = document.getElementById('sync-bar-fill')!;
  private electricBadge = document.getElementById('electric-badge')!;

  private p1Score = document.getElementById('p1-score')!;
  private p1HeatStatus = document.getElementById('p1-heat-status')!;
  private p1HeatFill = document.getElementById('p1-heat-fill')!;

  private p2Score = document.getElementById('p2-score')!;
  private p2ActivePanel = document.getElementById('p2-active-panel')!;
  private p2JoinPanel = document.getElementById('p2-join-panel')!;
  private p2HeatStatus = document.getElementById('p2-heat-status')!;
  private p2HeatFill = document.getElementById('p2-heat-fill')!;

  private overdriveBtn = document.getElementById('overdrive-btn')!;
  private odKeysHint = document.getElementById('od-keys-hint')!;

  private qteOverlay = document.getElementById('qte-overlay')!;
  private qteTitle = document.getElementById('qte-title')!;
  private qteAction = document.getElementById('qte-action')!;
  private qteP1Chip = document.getElementById('qte-p1-ready')!;
  private qteP2Chip = document.getElementById('qte-p2-ready')!;
  private qteTimerFill = document.getElementById('qte-timer-fill')!;

  private stageBanner = document.getElementById('stage-banner')!;
  private bannerMain = document.getElementById('banner-main')!;
  private bannerDesc = document.getElementById('banner-desc')!;

  private reticleP1 = document.getElementById('reticle-p1')!;
  private reticleP2 = document.getElementById('reticle-p2')!;

  private screenTitle = document.getElementById('screen-title')!;
  private screenPause = document.getElementById('screen-pause')!;
  private screenEnd = document.getElementById('screen-end')!;
  private endKicker = document.getElementById('end-kicker')!;
  private endTitle = document.getElementById('end-title')!;
  private endDesc = document.getElementById('end-desc')!;
  private endScore = document.getElementById('end-score')!;
  private endAccuracy = document.getElementById('end-accuracy')!;
  private endSync = document.getElementById('end-sync')!;
  private endQte = document.getElementById('end-qte')!;

  private bannerTimer = 0;

  public setPhase(phase: GamePhase): void {
    this.screenTitle.classList.toggle('hidden', phase !== 'title');
    this.screenPause.classList.toggle('hidden', phase !== 'paused');
    this.screenEnd.classList.toggle('hidden', phase !== 'victory' && phase !== 'gameover');
    this.hud.classList.toggle('hidden', phase === 'title');
    this.hud.classList.toggle('playing', phase === 'playing');
  }

  public showStageBanner(stageId: StageId, arcId: ArcId = 'cybercity'): void {
    const cfg = getStageConfig(arcId, stageId);
    this.bannerMain.textContent = `STAGE ${stageId}`;
    this.bannerDesc.textContent = cfg.name.replace(`STAGE ${stageId} // `, '');
    this.stageBanner.classList.remove('hidden');
    this.bannerTimer = 3.2;
  }

  public flashFx(type: 'hit' | 'nitro' | 'shock', durationMs = 240): void {
    this.fxOverlay.className = type;
    window.setTimeout(() => {
      if (this.fxOverlay.className === type) {
        this.fxOverlay.className = '';
      }
    }, durationMs);
  }

  public showEndScreen(
    victory: boolean,
    totalScore: number,
    accuracyPct: number,
    syncCount: number,
    qteSuccess: number,
    qteTotal: number
  ): void {
    this.endKicker.textContent = victory ? 'SINYAL HIVE-9 TERPUTUS // NEO-VERIDIA SELAMAT' : 'VALKYRIE-X HANCUR // MISI GAGAL';
    this.endTitle.textContent = victory ? 'MISI BERHASIL!' : 'GAME OVER';
    this.endTitle.className = victory ? 'tactical-heading neon-cyan' : 'tactical-heading neon-magenta';
    this.endDesc.textContent = victory
      ? 'Inti EMP meledak di puncak menara! Seluruh kawanan cyber-insectoid HIVE-9 berhasil dilumpuhkan.'
      : 'Kawanan cyber-insectoid menembus pertahanan Valkyrie-X sebelum inti EMP mencapai menara.';
    this.endScore.textContent = totalScore.toLocaleString('id-ID');
    this.endAccuracy.textContent = `${accuracyPct}%`;
    this.endSync.textContent = `${syncCount}×`;
    this.endQte.textContent = `${qteSuccess} / ${qteTotal}`;
  }

  public update(
    dt: number,
    stageId: StageId,
    hull: number,
    empCharge: number,
    bossHpRatio: number | null,
    p1: PlayerState,
    p2: PlayerState,
    sync: SyncState,
    qte: QteState,
    arcId: ArcId = 'cybercity',
    bossPhase?: 1 | 2 | 3,
    orbState?: { active: boolean; hpRatio: number; timer: number; coilStage?: number },
    shield = 0,
    miniEmpCharges = 0
  ): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.stageBanner.classList.add('hidden');
      }
    }

    const cfg = getStageConfig(arcId, stageId);
    this.stageLabel.textContent = `${ARCS[arcId].title.toUpperCase()} · ${cfg.name}`;
    this.bossName.textContent = ARCS[arcId].bossName;
    const totalScore = p1.score + p2.score;
    this.scoreValue.textContent = totalScore.toString().padStart(6, '0');

    const hPct = Math.max(0, Math.round(hull));
    const sPct = Math.max(0, Math.round(shield));
    this.hullPct.textContent = sPct > 0 ? `${hPct}% · SHIELD +${sPct}%` : `${hPct}%`;
    this.hullFill.style.width = `${hPct}%`;
    this.hullFill.classList.toggle('low', hPct <= 30 && sPct === 0);
    this.hullFill.style.boxShadow = sPct > 0 ? '0 0 12px rgba(0, 243, 255, 0.75)' : '';

    // Stage 4 EMP bar
    this.empWrap.classList.toggle('hidden', stageId !== 4);
    if (stageId === 4) {
      const ePct = Math.min(100, Math.round(empCharge));
      this.empPct.textContent = `${ePct}%`;
      this.empFill.style.width = `${ePct}%`;
    }

    // Mini EMP 0/3 -> 3/3 battery meter (Cybercity & Desert amber theme)
    const showMiniEmp = arcId === 'cybercity' || arcId === 'desert';
    this.miniEmpWrap.classList.toggle('hidden', !showMiniEmp);
    this.miniEmpWrap.classList.toggle('desert', arcId === 'desert');
    if (showMiniEmp) {
      const clamped = Math.max(0, Math.min(3, miniEmpCharges));
      this.miniEmpCount.textContent = `${clamped}/3`;
      this.miniEmpCells.forEach((cell, i) => cell.classList.toggle('filled', i < clamped));
      if (this.lastMiniEmpShown !== -1 && clamped !== this.lastMiniEmpShown) {
        this.miniEmpWrap.classList.add('flash');
        window.setTimeout(() => this.miniEmpWrap.classList.remove('flash'), 320);
      }
      this.lastMiniEmpShown = clamped;
    }

    // Boss HP bar + 3 full-refill bar pips
    this.bossWrap.classList.toggle('hidden', bossHpRatio === null);
    if (bossHpRatio !== null) {
      const bPct = Math.max(0, Math.round(bossHpRatio * 100));
      this.bossHpPct.textContent = `${bPct}%`;
      this.bossFill.style.width = `${bPct}%`;
      const phase = bossPhase ?? 1;
      this.bossPhaseTag.textContent = `BAR ${phase} / 3`;
      this.bossFill.classList.toggle('phase-2', phase === 2);
      this.bossFill.classList.toggle('phase-3', phase === 3);
      // Remaining full bars stay lit
      this.bossPip1.classList.toggle('active', phase <= 1);
      this.bossPip2.classList.toggle('active', phase <= 2);
      this.bossPip3.classList.toggle('active', phase <= 3);
    }

    // Phase 2 Sparky Coil Orb bar
    const showOrb = Boolean(orbState && orbState.active);
    this.orbWrap.classList.toggle('hidden', !showOrb);
    if (showOrb && orbState) {
      this.orbFill.style.width = `${Math.max(0, Math.round(orbState.hpRatio * 100))}%`;
      this.orbCoilLabel.textContent = `⚡ SPARKY COIL ${orbState.coilStage ?? 1}/3 — TEMBAK BOLA!`;
      this.orbTimerLabel.textContent = `${Math.max(0, orbState.timer).toFixed(1)}s`;
    }

    // Sync
    this.syncMult.textContent = `×${sync.multiplier}`;
    this.syncFill.style.width = `${Math.min(100, Math.round(sync.charge))}%`;
    this.electricBadge.classList.toggle('hidden', sync.electricTimer <= 0);

    // P1 HUD & Reticle (Full-auto: No reload / No overheat)
    this.p1Score.textContent = p1.score.toLocaleString('id-ID');
    this.p1HeatFill.style.width = `${p1.firing ? 100 : Math.max(20, Math.round(p1.heat))}%`;
    this.p1HeatFill.classList.remove('overheated');
    this.p1HeatStatus.textContent = p1.firing ? 'FULL AUTO ⚡' : 'READY ∞';

    this.reticleP1.style.left = `${p1.x * 100}%`;
    this.reticleP1.style.top = `${p1.y * 100}%`;
    this.reticleP1.classList.toggle('firing', p1.firing);
    this.reticleP1.classList.remove('overheated');

    // P2 HUD & Reticle
    this.p2ActivePanel.classList.toggle('hidden', !p2.active);
    this.p2JoinPanel.classList.toggle('hidden', p2.active);
    this.reticleP2.classList.toggle('hidden', !p2.active);
    if (p2.active) {
      this.p2Score.textContent = p2.score.toLocaleString('id-ID');
      this.p2HeatFill.style.width = `${p2.firing ? 100 : Math.max(20, Math.round(p2.heat))}%`;
      this.p2HeatFill.classList.remove('overheated');
      this.p2HeatStatus.textContent = p2.firing ? 'FULL AUTO ⚡' : 'READY ∞';

      this.reticleP2.style.left = `${p2.x * 100}%`;
      this.reticleP2.style.top = `${p2.y * 100}%`;
      this.reticleP2.classList.toggle('firing', p2.firing);
      this.reticleP2.classList.remove('overheated');
      this.odKeysHint.textContent = 'P1: [SPACE/F] + P2: [ENTER/J]';
    } else {
      this.odKeysHint.textContent = 'TEKAN [SPACE / F] ATAU KLIK TOMBOL MERAH';
    }

    // QTE Overlay
    this.qteOverlay.classList.toggle('hidden', !qte.active);
    this.overdriveBtn.classList.toggle('qte-active', qte.active);
    if (qte.active) {
      this.qteTitle.textContent = qte.title;
      this.qteAction.textContent = qte.actionText;
      this.qteP1Chip.classList.toggle('done', p1.qtePressed);
      this.qteP2Chip.classList.toggle('hidden', !p2.active);
      this.qteP2Chip.classList.toggle('done', p2.qtePressed);
      const pct = Math.max(0, (qte.timer / qte.maxTimer) * 100);
      this.qteTimerFill.style.width = `${pct}%`;
    }
  }
}
