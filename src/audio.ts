// Procedural Web Audio API Synthwave & Industrial SFX Engine

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private muted = false;
  private musicPlaying = false;
  private intensity: 'normal' | 'boss' = 'normal';
  private step = 0;
  private nextNoteTime = 0;
  private timerId: number | null = null;
  private overdriveBuffer: AudioBuffer | null = null;
  private overdriveLoading = false;
  private laserBuffer: AudioBuffer | null = null;
  private laserLoading = false;
  private hullHitBuffer: AudioBuffer | null = null;
  private hullHitLoading = false;
  private swarmHitBuffer: AudioBuffer | null = null;
  private swarmHitLoading = false;
  private mantisHitBuffer: AudioBuffer | null = null;
  private mantisHitLoading = false;
  private spiderShootBuffer: AudioBuffer | null = null;
  private spiderShootLoading = false;
  private spiderHitBuffer: AudioBuffer | null = null;
  private spiderHitLoading = false;
  private bossMissileHitBuffer: AudioBuffer | null = null;
  private bossMissileHitLoading = false;
  private orbChargeBuffer: AudioBuffer | null = null;
  private orbChargeLoading = false;
  private orbChargeSource: AudioBufferSourceNode | null = null;
  private orbExplodeBuffer: AudioBuffer | null = null;
  private orbExplodeLoading = false;
  private inkSprayBuffer: AudioBuffer | null = null;
  private inkSprayLoading = false;
  private enemyWaveBuffer: AudioBuffer | null = null;
  private enemyWaveLoading = false;
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voicePromises = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private lobbyAudio: HTMLAudioElement | null = null;
  private rainAudio: HTMLAudioElement | null = null;
  private activeArcId = 'cybercity';
  private engineAudio: HTMLAudioElement | null = null;
  private masterVolume = 0.7;
  private lobbyVolume = 0.7;
  private sfxVolume = 0.65;

  constructor() {
    try {
      const saved = localStorage.getItem('odc_audio_v1');
      if (saved) {
        const v = JSON.parse(saved) as { master?: number; lobby?: number; sfx?: number };
        if (typeof v.master === 'number') this.masterVolume = Math.max(0, Math.min(1, v.master));
        if (typeof v.lobby === 'number') this.lobbyVolume = Math.max(0, Math.min(1, v.lobby));
        if (typeof v.sfx === 'number') this.sfxVolume = Math.max(0, Math.min(1, v.sfx));
      }
    } catch {
      // ignore storage errors
    }
  }

  private readonly voiceMap: Record<string, string> = {
    'Arc 1: Cybercity sector. Valkyrie X deploying.': '/audio/vo_cybercity_intro.wav',
    'Cybercity sector. Valkyrie X deploying.': '/audio/vo_cybercity_intro.wav',
    'Nitro boost engaged.': '/audio/vo_nitro_boost.wav',
    'Entering bio reactor tunnel.': '/audio/vo_trans_2_3.wav',
    'Reactor critical. Launching to rooftop.': '/audio/vo_trans_3_4.wav',
    'Warning. Omega threat detected. Centipede Titan.': '/audio/vo_boss_cybercity.wav',
    'Warning. Boss regenerated. Phase two sparky coils activated.': '/audio/vo_boss_phase2.wav',
    'Warning. Final phase overdrive. Signal blackout detected.': '/audio/vo_boss_phase3.wav',
    'Warning. Energy sphere charging. Focus fire.': '/audio/vo_orb_charge.wav',
    'Energy sphere neutralized.': '/audio/vo_orb_clear.wav',
    'Critical impact.': '/audio/vo_critical_impact.wav',
    'Systems restored.': '/audio/vo_systems_restored.wav',
    'Hull repaired.': '/audio/vo_hull_repaired.wav',
    'Shield boosted.': '/audio/vo_shield_boosted.wav',
    'Mini EMP and auto laser online.': '/audio/vo_mini_emp.wav',
    'Mini EMP charge 1 of 3. Auto laser online.': '/audio/vo_mini_emp_1.wav',
    'Mini EMP charge 2 of 3. Auto laser online.': '/audio/vo_mini_emp_2.wav',
    'Mini EMP charged. Detonating.': '/audio/vo_mini_emp_detonate.wav',
    'Target neutralized. Reactor meltdown imminent.': '/audio/vo_boss_defeat.wav',
    'Arc 2: Lembah Hutan Basah sector. Valkyrie X deploying.': '/audio/vo_arc2_intro.wav',
    'Warning. Botanical apex detected. Venom Bloom.': '/audio/vo_arc2_boss.wav',
    'Arc 3: Padang Pasir sector. Valkyrie X deploying.': '/audio/vo_arc3_intro.wav',
    'Warning. Armored predator detected. Dune Scorpion.': '/audio/vo_arc3_boss.wav',
    'Arc 4: Gletser Beku sector. Valkyrie X deploying.': '/audio/vo_arc4_intro.wav',
    'Warning. Airborne apex detected. Frost Owl.': '/audio/vo_arc4_boss.wav',
    'EMP detonated. HIVE 9 signal terminated.': '/audio/vo_victory.wav',
    'Warning. Unknown signal detected beneath the tower. Protocol Omega Zero active.': '/audio/vo_omega_zero.wav',
  };

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
    this.masterGain.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.34;
    this.musicGain.connect(this.masterGain);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.masterGain);

    void this.loadOverdriveAudio();
    void this.loadLaserAudio();
    void this.loadHullHitAudio();
    void this.loadSwarmHitAudio();
    void this.loadMantisHitAudio();
    void this.loadSpiderShootAudio();
    void this.loadSpiderHitAudio();
    void this.loadBossMissileHitAudio();
    void this.loadOrbChargeLoopAudio();
    void this.loadOrbExplodeAudio();
    void this.loadInkSprayAudio();
    void this.loadEnemyWaveAudio();
    void this.loadVoiceLines();
  }

  private loadVoiceUrl(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return Promise.resolve(null);
    const cached = this.voiceBuffers.get(url);
    if (cached) return Promise.resolve(cached);
    const existing = this.voicePromises.get(url);
    if (existing) return existing;

    const p = (async () => {
      try {
        if (!this.ctx) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(arr);
        this.voiceBuffers.set(url, buf);
        return buf;
      } catch {
        return null;
      }
    })();
    this.voicePromises.set(url, p);
    return p;
  }

  private loadVoiceLines(): void {
    const uniqueUrls = Array.from(
      new Set([
        ...Object.values(this.voiceMap),
        '/audio/boss_roar.mp3',
        '/audio/desert_boss_intro.wav',
        '/audio/desert_orb_charge.wav',
        '/audio/desert_boss_lastbar.wav',
        '/audio/desert_boss_attack.wav',
        '/audio/desert_boss_defeat.wav',
        '/audio/desert_agnaktor_hit.mp3',
      ])
    );
    for (const url of uniqueUrls) {
      void this.loadVoiceUrl(url);
    }
  }

  public playBossRoar(url = '/audio/boss_roar.mp3'): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const play = (buf: AudioBuffer) => {
      if (!this.ctx || !this.sfxGain || this.muted) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.value = 1.0;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
    };
    const ready = this.voiceBuffers.get(url);
    if (ready) {
      play(ready);
    } else {
      void this.loadVoiceUrl(url).then((buf) => {
        if (buf) play(buf);
      });
    }
  }

  private async loadOverdriveAudio(): Promise<void> {
    if (!this.ctx || this.overdriveBuffer || this.overdriveLoading) return;
    this.overdriveLoading = true;
    try {
      const res = await fetch('/audio/overdrive.wav');
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      this.overdriveBuffer = await this.ctx.decodeAudioData(arr);
    } catch {
      // Fallback to synthesized overdrive SFX if audio load/decode fails
    } finally {
      this.overdriveLoading = false;
    }
  }

  private async loadLaserAudio(): Promise<void> {
    if (!this.ctx || this.laserBuffer || this.laserLoading) return;
    this.laserLoading = true;
    try {
      const res = await fetch('/audio/laser.wav');
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      this.laserBuffer = await this.ctx.decodeAudioData(arr);
    } catch {
      // Fallback to synthesized laser SFX if audio load/decode fails
    } finally {
      this.laserLoading = false;
    }
  }

  public getVolumes(): { master: number; lobby: number; sfx: number } {
    return { master: this.masterVolume, lobby: this.lobbyVolume, sfx: this.sfxVolume };
  }

  public setVolumes(master: number, lobby: number, sfx: number): void {
    this.masterVolume = Math.max(0, Math.min(1, master));
    this.lobbyVolume = Math.max(0, Math.min(1, lobby));
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime);
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
    }
    if (this.lobbyAudio) {
      this.lobbyAudio.volume = this.muted ? 0 : this.lobbyVolume * this.masterVolume;
    }
    if (this.rainAudio) {
      this.rainAudio.volume = this.muted ? 0 : this.ambienceBaseVol() * this.masterVolume;
    }
    if (this.engineAudio) {
      this.engineAudio.volume = this.muted ? 0 : 1.0 * this.masterVolume;
    }
    try {
      localStorage.setItem(
        'odc_audio_v1',
        JSON.stringify({ master: this.masterVolume, lobby: this.lobbyVolume, sfx: this.sfxVolume })
      );
    } catch {
      // ignore storage errors
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime);
    }
    if (this.lobbyAudio) {
      this.lobbyAudio.volume = this.muted ? 0 : this.lobbyVolume * this.masterVolume;
    }
    if (this.rainAudio) {
      this.rainAudio.volume = this.muted ? 0 : this.ambienceBaseVol() * this.masterVolume;
    }
    if (this.engineAudio) {
      this.engineAudio.volume = this.muted ? 0 : 1.0 * this.masterVolume;
    }
    if (this.muted) this.stopOrbChargeLoop();
    return this.muted;
  }

  public startLobbyMusic(): void {
    this.stopMusic();
    if (!this.lobbyAudio) {
      this.lobbyAudio = new Audio('/audio/lobby_bgm.mp3');
      this.lobbyAudio.loop = true;
      this.lobbyAudio.preload = 'auto';
    }
    this.lobbyAudio.volume = this.muted ? 0 : this.lobbyVolume * this.masterVolume;
    if (this.lobbyAudio.paused) {
      void this.lobbyAudio.play().catch(() => {
        // Browser autoplay policy unlocks audio on first user interaction
      });
    }
  }

  public stopLobbyMusic(): void {
    if (this.lobbyAudio && !this.lobbyAudio.paused) {
      this.lobbyAudio.pause();
      this.lobbyAudio.currentTime = 0;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setIntensity(mode: 'normal' | 'boss'): void {
    this.intensity = mode;
  }

  private ambienceBaseVol(): number {
    return this.activeArcId === 'desert' ? 0.35 : 0.12;
  }

  public startRainAmbience(): void {
    const targetSrc = this.activeArcId === 'desert' ? '/audio/desert_ambience.mp3' : '/audio/rain_ambience.mp3';
    if (!this.rainAudio) {
      this.rainAudio = new Audio(targetSrc);
      this.rainAudio.loop = true;
      this.rainAudio.preload = 'auto';
    } else if (!this.rainAudio.src.endsWith(targetSrc)) {
      this.rainAudio.pause();
      this.rainAudio.src = targetSrc;
      this.rainAudio.currentTime = 0;
    }
    this.rainAudio.volume = this.muted ? 0 : this.ambienceBaseVol() * this.masterVolume;
    if (this.rainAudio.paused) {
      void this.rainAudio.play().catch(() => {
        // unlocks on interaction
      });
    }
  }

  public stopRainAmbience(): void {
    if (this.rainAudio && !this.rainAudio.paused) {
      this.rainAudio.pause();
      this.rainAudio.currentTime = 0;
    }
  }

  public startEngineLoop(): void {
    if (!this.engineAudio) {
      this.engineAudio = new Audio('/audio/ship_engine.mp3');
      this.engineAudio.loop = true;
      this.engineAudio.preload = 'auto';
    }
    this.engineAudio.volume = this.muted ? 0 : 1.0 * this.masterVolume;
    if (this.engineAudio.paused) {
      void this.engineAudio.play().catch(() => {
        // unlocks on interaction
      });
    }
  }

  public stopEngineLoop(): void {
    if (this.engineAudio && !this.engineAudio.paused) {
      this.engineAudio.pause();
      this.engineAudio.currentTime = 0;
    }
  }

  public startMusic(arcId?: string): void {
    if (arcId) this.activeArcId = arcId;
    this.stopLobbyMusic();
    this.startRainAmbience();
    this.startEngineLoop();
    this.init();
    // In-game synthwave music disabled — replaced by arc ambience & ship engine SFX
  }

  public stopMusic(): void {
    this.stopRainAmbience();
    this.stopEngineLoop();
    this.musicPlaying = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private scheduler = (): void => {
    if (!this.musicPlaying || !this.ctx) return;
    const bpm = this.intensity === 'boss' ? 148 : 132;
    const stepDur = 60 / bpm / 4; // 16th note

    while (this.nextNoteTime < this.ctx.currentTime + 0.12) {
      this.scheduleStep(this.step, this.nextNoteTime);
      this.nextNoteTime += stepDur;
      this.step = (this.step + 1) % 16;
    }
    this.timerId = window.setTimeout(this.scheduler, 30);
  };

  private scheduleStep(step: number, time: number): void {
    if (!this.ctx || !this.musicGain) return;

    // Driving Synthwave / Industrial Bassline (A minor / F / G / E)
    const bassPattern = [55, 55, 110, 55, 55, 55, 98, 55, 43.65, 43.65, 87.31, 43.65, 49, 49, 98, 65.41];
    const freq = bassPattern[step] * (this.intensity === 'boss' ? 1.0 : 1.0);

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.intensity === 'boss' ? 950 : 620, time);
    filter.frequency.exponentialRampToValueAtTime(160, time + 0.11);

    gain.gain.setValueAtTime(0.26, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.13);

    // Kick on 0, 4, 8, 12 (and extra syncopation in boss mode)
    if (step % 4 === 0 || (this.intensity === 'boss' && (step === 6 || step === 14))) {
      this.playKick(time);
    }

    // Snare on 4, 12
    if (step === 4 || step === 12) {
      this.playSnare(time);
    }

    // Industrial lead arp in boss mode or on off-beats
    if (this.intensity === 'boss' || step % 2 === 1) {
      const arpNotes = [220, 261.63, 329.63, 392, 440, 329.63, 293.66, 261.63];
      const note = arpNotes[step % arpNotes.length] * (this.intensity === 'boss' ? 2 : 1);
      const lead = this.ctx.createOscillator();
      const lGain = this.ctx.createGain();
      lead.type = this.intensity === 'boss' ? 'square' : 'triangle';
      lead.frequency.setValueAtTime(note, time);
      lGain.gain.setValueAtTime(this.intensity === 'boss' ? 0.08 : 0.04, time);
      lGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      lead.connect(lGain);
      lGain.connect(this.musicGain);
      lead.start(time);
      lead.stop(time + 0.1);
    }
  }

  private playKick(time: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.frequency.setValueAtTime(135, time);
    osc.frequency.exponentialRampToValueAtTime(36, time + 0.11);
    gain.gain.setValueAtTime(0.55, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.14);
  }

  private playSnare(time: number): void {
    if (!this.ctx || !this.musicGain) return;
    const bufferSize = this.ctx.sampleRate * 0.1;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1100;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    noise.start(time);
  }

  /** Atmospheric low desert wind rumble + distant haunting wyvern screech for Stage 2 flyover */
  public playFlyoverWindAndScreech(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;

    // 1. Low rumbling desert wind gust (6.5s swelling filtered noise)
    const wDur = 6.8;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * wDur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 2.8;
    }
    const wind = this.ctx.createBufferSource();
    wind.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, t);
    lp.frequency.linearRampToValueAtTime(420, t + 2.8);
    lp.frequency.linearRampToValueAtTime(180, t + wDur);
    const wGain = this.ctx.createGain();
    wGain.gain.setValueAtTime(0.01, t);
    wGain.gain.linearRampToValueAtTime(0.36, t + 1.8);
    wGain.gain.linearRampToValueAtTime(0.28, t + 5.2);
    wGain.gain.exponentialRampToValueAtTime(0.001, t + wDur);
    wind.connect(lp);
    lp.connect(wGain);
    wGain.connect(this.sfxGain);
    wind.start(t);

    // 2. Faint eerie distant wyvern screech (0.4s -> 2.8s)
    const screech = this.ctx.createOscillator();
    const sBp = this.ctx.createBiquadFilter();
    const sGain = this.ctx.createGain();
    screech.type = 'sawtooth';
    screech.frequency.setValueAtTime(920, t + 0.4);
    screech.frequency.exponentialRampToValueAtTime(1320, t + 1.15);
    screech.frequency.exponentialRampToValueAtTime(480, t + 2.8);
    sBp.type = 'bandpass';
    sBp.frequency.value = 1150;
    sBp.Q.value = 2.6;
    sGain.gain.setValueAtTime(0.001, t + 0.4);
    sGain.gain.linearRampToValueAtTime(0.085, t + 0.85);
    sGain.gain.exponentialRampToValueAtTime(0.001, t + 2.85);
    screech.connect(sBp);
    sBp.connect(sGain);
    sGain.connect(this.sfxGain);
    screech.start(t + 0.4);
    screech.stop(t + 2.9);
  }

  /** Heavy double bass-whoosh wing-beat burst when the wyvern shoots straight up */
  public playWingBeatBurst(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    for (const offset of [0.0, 0.24]) {
      const thump = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(125, t + offset);
      thump.frequency.exponentialRampToValueAtTime(34, t + offset + 0.26);
      g.gain.setValueAtTime(0.45, t + offset);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.28);
      thump.connect(g);
      g.connect(this.sfxGain);
      thump.start(t + offset);
      thump.stop(t + offset + 0.3);
    }
  }

  /** Heavy diesel/V8 desert truck "VROOOM!" rev + turbo spool whistle for stage transitions */
  public playTruckVroom(durationSec = 2.6): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const dur = Math.max(0.8, durationSec);

    // Dual detuned diesel V8 engine oscillators sweeping up through a warm lowpass filter
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(190, t);
    lp.frequency.exponentialRampToValueAtTime(680, t + dur * 0.45);
    lp.frequency.exponentialRampToValueAtTime(420, t + dur);
    lp.Q.value = 1.6;

    const engGain = this.ctx.createGain();
    engGain.gain.setValueAtTime(0.01, t);
    engGain.gain.linearRampToValueAtTime(0.42, t + 0.22);
    engGain.gain.setValueAtTime(0.36, t + dur * 0.55);
    engGain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    lp.connect(engGain);
    engGain.connect(this.sfxGain);

    for (const detune of [0, 9]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(52, t);
      osc.frequency.exponentialRampToValueAtTime(142, t + dur * 0.48);
      osc.frequency.exponentialRampToValueAtTime(98, t + dur * 0.78);
      osc.frequency.exponentialRampToValueAtTime(124, t + dur);
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }

    // Turbo spool whistle & air rush
    const turbo = this.ctx.createOscillator();
    const turboGain = this.ctx.createGain();
    turbo.type = 'sine';
    turbo.frequency.setValueAtTime(760, t);
    turbo.frequency.exponentialRampToValueAtTime(2250, t + dur * 0.52);
    turbo.frequency.exponentialRampToValueAtTime(1480, t + dur);
    turboGain.gain.setValueAtTime(0.001, t);
    turboGain.gain.linearRampToValueAtTime(0.075, t + dur * 0.35);
    turboGain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    turbo.connect(turboGain);
    turboGain.connect(this.sfxGain);
    turbo.start(t);
    turbo.stop(t + dur + 0.05);
  }

  public playBredetShot(playerId: 1 | 2, electric: boolean): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;
    const panShift = playerId === 1 ? 1.0 : 0.93;

    // 1. Heavy low-end chest thump (M2 .50 cal recoil kick)
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime((electric ? 210 : 175) * jitter * panShift, t);
    thump.frequency.exponentialRampToValueAtTime(44, t + 0.058);
    thumpGain.gain.setValueAtTime(0.42, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.064);
    thump.connect(thumpGain);
    thumpGain.connect(this.sfxGain);
    thump.start(t);
    thump.stop(t + 0.068);

    // 2. Explosive gunshot crack burst (tight filtered white noise)
    const nLen = Math.floor(this.ctx.sampleRate * 0.058);
    const nBuf = this.ctx.createBuffer(1, nLen, this.ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) {
      nData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (nLen * 0.34));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = nBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (electric ? 2450 : 1750) * jitter;
    bp.Q.value = 1.1;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.55, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.056);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.sfxGain);
    noise.start(t);

    // 3. Sharp metallic bolt clack ("bredet" rattle transient)
    const clack = this.ctx.createOscillator();
    const clackGain = this.ctx.createGain();
    clack.type = 'square';
    clack.frequency.setValueAtTime(3200 * jitter, t);
    clack.frequency.exponentialRampToValueAtTime(920, t + 0.022);
    clackGain.gain.setValueAtTime(0.08, t);
    clackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.024);
    clack.connect(clackGain);
    clackGain.connect(this.sfxGain);
    clack.start(t);
    clack.stop(t + 0.026);
  }

  public playPlasmaShot(playerId: 1 | 2, electric: boolean): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.laserBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.laserBuffer;
      src.playbackRate.value = electric ? 1.12 : playerId === 1 ? 1.0 : 0.92;
      const gain = this.ctx.createGain();
      gain.gain.value = electric ? 0.55 : 0.42;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = electric ? 'sawtooth' : 'triangle';
    const base = playerId === 1 ? 820 : 690;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.085);
    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  public playHit(crit: boolean): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = crit ? 'sine' : 'square';
    osc.frequency.setValueAtTime(crit ? 1400 : 480, t);
    osc.frequency.exponentialRampToValueAtTime(crit ? 2100 : 220, t + 0.06);
    gain.gain.setValueAtTime(crit ? 0.22 : 0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  public playExplosion(large = false): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const dur = large ? 0.55 : 0.24;
    const bufferSize = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(large ? 520 : 900, t);
    filter.frequency.exponentialRampToValueAtTime(90, t + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(large ? 0.55 : 0.3, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(t);
  }

  public playCooling(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.18);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2600;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(t);
  }

  public playOverheat(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.setValueAtTime(340, t + 0.08);
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.23);
  }

  public playQteAlert(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      const offset = i * 0.14;
      osc.frequency.setValueAtTime(880, t + offset);
      osc.frequency.setValueAtTime(1180, t + offset + 0.06);
      gain.gain.setValueAtTime(0.2, t + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.12);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.13);
    }
  }

  public playOverdrive(type: 'nitro' | 'shock' | 'emp'): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.overdriveBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.overdriveBuffer;
      const gain = this.ctx.createGain();
      gain.gain.value = type === 'emp' ? 1.15 : 0.95;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    if (type === 'emp') {
      osc.frequency.setValueAtTime(90, t);
      osc.frequency.exponentialRampToValueAtTime(1400, t + 0.35);
      osc.frequency.exponentialRampToValueAtTime(45, t + 0.9);
      gain.gain.setValueAtTime(0.55, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.96);
      this.playExplosion(true);
    } else {
      osc.frequency.setValueAtTime(180, t);
      osc.frequency.exponentialRampToValueAtTime(960, t + 0.28);
      gain.gain.setValueAtTime(0.35, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.36);
    }
  }

  private async loadHullHitAudio(): Promise<void> {
    if (this.hullHitBuffer || this.hullHitLoading) return;
    this.hullHitLoading = true;
    this.hullHitBuffer = await this.loadVoiceUrl('/audio/hull_hit.wav');
    this.hullHitLoading = false;
  }

  private async loadSwarmHitAudio(): Promise<void> {
    if (this.swarmHitBuffer || this.swarmHitLoading) return;
    this.swarmHitLoading = true;
    this.swarmHitBuffer = await this.loadVoiceUrl('/audio/swarm_hit.mp3');
    this.swarmHitLoading = false;
  }

  private async loadMantisHitAudio(): Promise<void> {
    if (this.mantisHitBuffer || this.mantisHitLoading) return;
    this.mantisHitLoading = true;
    this.mantisHitBuffer = await this.loadVoiceUrl('/audio/mantis_hit.mp3');
    this.mantisHitLoading = false;
  }

  private async loadSpiderShootAudio(): Promise<void> {
    if (this.spiderShootBuffer || this.spiderShootLoading) return;
    this.spiderShootLoading = true;
    this.spiderShootBuffer = await this.loadVoiceUrl('/audio/spider_shoot.mp3');
    this.spiderShootLoading = false;
  }

  private async loadSpiderHitAudio(): Promise<void> {
    if (this.spiderHitBuffer || this.spiderHitLoading) return;
    this.spiderHitLoading = true;
    this.spiderHitBuffer = await this.loadVoiceUrl('/audio/spider_hit.mp3');
    this.spiderHitLoading = false;
  }

  private async loadBossMissileHitAudio(): Promise<void> {
    if (this.bossMissileHitBuffer || this.bossMissileHitLoading) return;
    this.bossMissileHitLoading = true;
    this.bossMissileHitBuffer = await this.loadVoiceUrl('/audio/boss_missile_hit.mp3');
    this.bossMissileHitLoading = false;
  }

  private async loadEnemyWaveAudio(): Promise<void> {
    if (this.enemyWaveBuffer || this.enemyWaveLoading) return;
    this.enemyWaveLoading = true;
    this.enemyWaveBuffer = await this.loadVoiceUrl('/audio/enemy_wave.mp3');
    this.enemyWaveLoading = false;
  }

  public playEnemyWave(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.enemyWaveBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.enemyWaveBuffer;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.8;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadEnemyWaveAudio();
  }

  private async loadInkSprayAudio(): Promise<void> {
    if (this.inkSprayBuffer || this.inkSprayLoading) return;
    this.inkSprayLoading = true;
    this.inkSprayBuffer = await this.loadVoiceUrl('/audio/ink_spray.mp3');
    this.inkSprayLoading = false;
  }

  public playInkSpray(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.inkSprayBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.inkSprayBuffer;
      const gain = this.ctx.createGain();
      gain.gain.value = 1.0;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadInkSprayAudio();
  }

  private async loadOrbExplodeAudio(): Promise<void> {
    if (this.orbExplodeBuffer || this.orbExplodeLoading) return;
    this.orbExplodeLoading = true;
    this.orbExplodeBuffer = await this.loadVoiceUrl('/audio/orb_explode.mp3');
    this.orbExplodeLoading = false;
  }

  public playOrbExplode(): void {
    this.stopOrbChargeLoop();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.orbExplodeBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.orbExplodeBuffer;
      const gain = this.ctx.createGain();
      gain.gain.value = 1.0;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadOrbExplodeAudio();
    this.playExplosion(true);
  }

  private async loadOrbChargeLoopAudio(): Promise<void> {
    if (this.orbChargeBuffer || this.orbChargeLoading) return;
    this.orbChargeLoading = true;
    this.orbChargeBuffer = await this.loadVoiceUrl('/audio/orb_charge_loop.mp3');
    this.orbChargeLoading = false;
  }

  public startOrbChargeLoop(): void {
    this.stopOrbChargeLoop();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.activeArcId === 'desert') {
      const buf = this.voiceBuffers.get('/audio/desert_orb_charge.wav');
      if (!buf) {
        void this.loadVoiceUrl('/audio/desert_orb_charge.wav').then((loaded) => {
          if (loaded && !this.orbChargeSource && !this.muted && this.ctx && this.sfxGain) {
            this.startOrbChargeLoop();
          }
        });
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.9;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      this.orbChargeSource = src;
      return;
    }
    if (!this.orbChargeBuffer) {
      void this.loadOrbChargeLoopAudio().then(() => {
        if (this.orbChargeBuffer && !this.orbChargeSource && !this.muted && this.ctx && this.sfxGain) {
          this.startOrbChargeLoop();
        }
      });
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.orbChargeBuffer;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain);
    gain.connect(this.sfxGain);
    src.start(this.ctx.currentTime);
    this.orbChargeSource = src;
  }

  public stopOrbChargeLoop(): void {
    if (this.orbChargeSource) {
      try {
        this.orbChargeSource.stop();
      } catch {
        // already stopped
      }
      this.orbChargeSource.disconnect();
      this.orbChargeSource = null;
    }
  }

  public playBossMissileHit(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.bossMissileHitBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.bossMissileHitBuffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.12;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.96;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadBossMissileHitAudio();
    this.playHullHit();
  }

  public playSpiderHit(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.spiderHitBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.spiderHitBuffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.14;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.95;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadSpiderHitAudio();
    this.playHullHit();
  }

  public playSpiderShoot(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.spiderShootBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.spiderShootBuffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.12;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.85;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadSpiderShootAudio();
  }

  public playMantisHit(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.activeArcId === 'desert') {
      const buf = this.voiceBuffers.get('/audio/desert_agnaktor_hit.mp3');
      if (buf) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 0.95 + Math.random() * 0.1;
        const gain = this.ctx.createGain();
        gain.gain.value = 0.96;
        src.connect(gain);
        gain.connect(this.sfxGain);
        src.start(this.ctx.currentTime);
        return;
      }
      void this.loadVoiceUrl('/audio/desert_agnaktor_hit.mp3');
    }
    if (this.mantisHitBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.mantisHitBuffer;
      src.playbackRate.value = 0.95 + Math.random() * 0.1;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.96;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadMantisHitAudio();
    this.playHullHit();
  }

  public playSwarmHit(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.swarmHitBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.swarmHitBuffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.14;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.95;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadSwarmHitAudio();
    this.playHullHit();
  }

  public playHullHit(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.hullHitBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.hullHitBuffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.12;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.92;
      src.connect(gain);
      gain.connect(this.sfxGain);
      src.start(this.ctx.currentTime);
      return;
    }
    void this.loadHullHitAudio();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(35, t + 0.2);
    gain.gain.setValueAtTime(0.45, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.23);
  }

  public playPowerUp(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const start = t + i * 0.055;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.22, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  private playVoiceBuffer(buffer: AudioBuffer): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // ignore already stopped source
      }
      this.activeVoiceSource = null;
    }
    window.speechSynthesis?.cancel();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 1.05;
    src.connect(gain);
    gain.connect(this.sfxGain);
    src.onended = () => {
      if (this.activeVoiceSource === src) this.activeVoiceSource = null;
    };
    this.activeVoiceSource = src;
    src.start(this.ctx.currentTime);
  }

  public speakWarning(message: string): void {
    if (this.muted) return;
    const voiceUrl = this.voiceMap[message] || (message.startsWith('Vision obstructed.') ? '/audio/vo_blackout.wav' : undefined);
    if (voiceUrl && this.ctx && this.sfxGain) {
      const ready = this.voiceBuffers.get(voiceUrl);
      if (ready) {
        this.playVoiceBuffer(ready);
        return;
      }
      // Wait for the WAV to finish decoding on first click instead of falling back immediately to browser TTS
      void this.loadVoiceUrl(voiceUrl).then((buf) => {
        if (buf && !this.muted) {
          this.playVoiceBuffer(buf);
        } else {
          this.speakTts(message);
        }
      });
      return;
    }
    this.speakTts(message);
  }

  private speakTts(message: string): void {
    if (this.muted) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(message);
      utter.lang = 'en-US';
      utter.rate = 1.08;
      utter.pitch = 0.88;
      utter.volume = 0.68;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on restricted browsers
    }
  }
}

export const sound = new SoundEngine();
