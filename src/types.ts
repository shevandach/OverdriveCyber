export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type ArcId = 'cybercity' | 'jungle' | 'desert' | 'glacier';

export type EnemyKind = 'byte-swarm' | 'volt-spider' | 'mantis-ripper' | 'centipede-titan';

export type StageId = 1 | 2 | 3 | 4;

export interface ArcConfig {
  id: ArcId;
  order: number;
  title: string;
  subtitle: string;
  bossName: string;
  bossSpeech: string;
  weatherKind: 'rain' | 'tropical' | 'sand' | 'snow';
  weatherColor: number;
  accentHex: string;
  nextArc: ArcId | null;
}

export const ARC_ORDER: ArcId[] = ['cybercity', 'jungle', 'desert', 'glacier'];

export const ARCS: Record<ArcId, ArcConfig> = {
  cybercity: {
    id: 'cybercity',
    order: 1,
    title: 'Arc 1: Cybercity',
    subtitle: 'Neo-Veridia — Jalanan neon, jalan tol layang, reaktor merah & Menara HIVE-9',
    bossName: 'CENTIPEDE TITAN',
    bossSpeech: 'Warning. Omega threat detected. Centipede Titan.',
    weatherKind: 'rain',
    weatherColor: 0x7ae8ff,
    accentHex: '#62f2ff',
    nextArc: 'jungle',
  },
  jungle: {
    id: 'jungle',
    order: 2,
    title: 'Arc 2: Lembah Hutan Basah',
    subtitle: 'Hutan tropis lembap, hujan lebat, jembatan kayu & Kuil Bio-Relay',
    bossName: 'VENOM-BLOOM',
    bossSpeech: 'Warning. Botanical apex detected. Venom Bloom.',
    weatherKind: 'tropical',
    weatherColor: 0xcbe4eb,
    accentHex: '#4ade80',
    nextArc: 'desert',
  },
  desert: {
    id: 'desert',
    order: 3,
    title: 'Arc 3: Padang Pasir',
    subtitle: 'Gurun panas, ladang panel surya, badai pasir & Menara Oasis',
    bossName: 'DESERT WYVERN',
    bossSpeech: 'Warning. Apex winged threat detected. Desert Wyvern.',
    weatherKind: 'sand',
    weatherColor: 0xe3bc8a,
    accentHex: '#f59e0b',
    nextArc: 'glacier',
  },
  glacier: {
    id: 'glacier',
    order: 4,
    title: 'Arc 4: Gletser Beku',
    subtitle: 'Kutub utara bersalju, jembatan es & Stasiun Riset Kutub',
    bossName: 'FROST-OWL',
    bossSpeech: 'Warning. Airborne apex detected. Frost Owl.',
    weatherKind: 'snow',
    weatherColor: 0xffffff,
    accentHex: '#93c5fd',
    nextArc: null,
  },
};

export interface StageConfig {
  id: StageId;
  arcId: ArcId;
  name: string;
  subtitle: string;
  durationSec: number;
  rainIntensity: number;
  fogColor: number;
  ambientColor: number;
  emergencyLight: boolean;
  speed: number;
}

const ARC_STAGES: Record<ArcId, Record<StageId, Omit<StageConfig, 'id' | 'arcId'>>> = {
  cybercity: {
    1: {
      name: 'STAGE 1 // DISTRIK NEON PASAR MALAM',
      subtitle: 'Jalanan padat reklame hologram — waspadai kawanan Byte-Swarm',
      durationSec: 85,
      rainIntensity: 0.25,
      fogColor: 0x060918,
      ambientColor: 0x263566,
      emergencyLight: false,
      speed: 36,
    },
    2: {
      name: 'STAGE 2 // JALAN TOL LAYANG (SKYWAY)',
      subtitle: 'Kejar-kejaran berkecepatan tinggi di tengah hujan deras',
      durationSec: 95,
      rainIntensity: 1.0,
      fogColor: 0x040712,
      ambientColor: 0x1a2748,
      emergencyLight: false,
      speed: 52,
    },
    3: {
      name: 'STAGE 3 // TEROWONGAN BIO-REAKTOR',
      subtitle: 'Pencahayaan darurat merah — Boss: Centipede Titan',
      durationSec: 105,
      rainIntensity: 0,
      fogColor: 0x120308,
      ambientColor: 0x38101c,
      emergencyLight: true,
      speed: 44,
    },
    4: {
      name: 'STAGE 4 // PUNCAK MENARA HIVE-9',
      subtitle: 'Lindungi Valkyrie-X saat mengisi daya peledak EMP!',
      durationSec: 105,
      rainIntensity: 0.65,
      fogColor: 0x070414,
      ambientColor: 0x241645,
      emergencyLight: false,
      speed: 24,
    },
  },
  jungle: {
    1: {
      name: 'STAGE 1 // TEPI SUNGAI HUTAN',
      subtitle: 'Lembah tropis berkabut dengan pepohonan rimbun',
      durationSec: 80,
      rainIntensity: 0.72,
      fogColor: 0x2c4738,
      ambientColor: 0x8eb89d,
      emergencyLight: false,
      speed: 34,
    },
    2: {
      name: 'STAGE 2 // JEMBATAN AKAR BERKABUT',
      subtitle: 'Hujan lebat melintasi jembatan kayu di tengah hutan',
      durationSec: 88,
      rainIntensity: 1.0,
      fogColor: 0x233b2e,
      ambientColor: 0x7ca68b,
      emergencyLight: false,
      speed: 48,
    },
    3: {
      name: 'STAGE 3 // SARANG KANOPIS RAKSASA',
      subtitle: 'Hutan pedalaman lebat — Boss: Venom-Bloom',
      durationSec: 98,
      rainIntensity: 0.6,
      fogColor: 0x263d2d,
      ambientColor: 0x84ad8c,
      emergencyLight: false,
      speed: 40,
    },
    4: {
      name: 'STAGE 4 // KUIL BATU BIO-RELAY',
      subtitle: 'Lindungi Valkyrie-X saat mengisi daya EMP di altar hutan!',
      durationSec: 98,
      rainIntensity: 0.85,
      fogColor: 0x2d4a3b,
      ambientColor: 0x91baa0,
      emergencyLight: false,
      speed: 22,
    },
  },
  desert: {
    1: {
      name: 'STAGE 1 // LEMBAH PANEL SURYA',
      subtitle: 'Reruntuhan panel surya di bawah terik matahari gurun',
      durationSec: 80,
      rainIntensity: 0.45,
      fogColor: 0xd4a472,
      ambientColor: 0xf7dfc0,
      emergencyLight: false,
      speed: 38,
    },
    2: {
      name: 'STAGE 2 // NGARAI BADAI PASIR',
      subtitle: 'Angin pasir kencang melintasi tebing batu merah',
      durationSec: 88,
      rainIntensity: 0.95,
      fogColor: 0xc98c55,
      ambientColor: 0xf2cda0,
      emergencyLight: false,
      speed: 54,
    },
    3: {
      name: 'STAGE 3 // KAWAH REAKTOR PASIR',
      subtitle: 'Badai debu panas — Boss: Dune-Scorpion',
      durationSec: 98,
      rainIntensity: 0.75,
      fogColor: 0xbd7d4a,
      ambientColor: 0xe8bc8b,
      emergencyLight: false,
      speed: 42,
    },
    4: {
      name: 'STAGE 4 // MENARA PEMANCAR OASIS',
      subtitle: 'Tahan gelombang serbuan hingga EMP 100% di menara gurun!',
      durationSec: 98,
      rainIntensity: 0.6,
      fogColor: 0xcfa06e,
      ambientColor: 0xf7dfb8,
      emergencyLight: false,
      speed: 24,
    },
  },
  glacier: {
    1: {
      name: 'STAGE 1 // JEMBATAN GLETSER RETAK',
      subtitle: 'Laju cepat di atas es bersalju di bawah langit kutub',
      durationSec: 80,
      rainIntensity: 0.65,
      fogColor: 0x9fc2db,
      ambientColor: 0xdbeaf5,
      emergencyLight: false,
      speed: 42,
    },
    2: {
      name: 'STAGE 2 // TEROWONGAN ES SALJU',
      subtitle: 'Badai salju melintasi lembah kristal beku',
      durationSec: 88,
      rainIntensity: 1.0,
      fogColor: 0x8fb4cf,
      ambientColor: 0xcfe2f0,
      emergencyLight: false,
      speed: 56,
    },
    3: {
      name: 'STAGE 3 // FASILITAS PENDINGIN UTAMA',
      subtitle: 'Badai es kutub — Boss: Frost-Owl',
      durationSec: 98,
      rainIntensity: 0.75,
      fogColor: 0x94b8d4,
      ambientColor: 0xd4e6f5,
      emergencyLight: false,
      speed: 42,
    },
    4: {
      name: 'STAGE 4 // STASIUN RISET KUTUB',
      subtitle: 'Klimaks akhir! Aktifkan EMP di pusat stasiun kutub!',
      durationSec: 98,
      rainIntensity: 0.85,
      fogColor: 0xa2c5de,
      ambientColor: 0xe1eef7,
      emergencyLight: false,
      speed: 24,
    },
  },
};

export function getStageConfig(arcId: ArcId, stageId: StageId): StageConfig {
  return {
    id: stageId,
    arcId,
    ...ARC_STAGES[arcId][stageId],
  };
}

export const STAGES: Record<StageId, StageConfig> = {
  1: getStageConfig('cybercity', 1),
  2: getStageConfig('cybercity', 2),
  3: getStageConfig('cybercity', 3),
  4: getStageConfig('cybercity', 4),
};

export interface PlayerState {
  id: 1 | 2;
  active: boolean;
  x: number; // 0..1 screen space
  y: number; // 0..1 screen space
  firing: boolean;
  heat: number; // 0..100
  overheated: boolean;
  fireCooldown: number;
  score: number;
  shotsFired: number;
  shotsHit: number;
  qtePressed: boolean;
  colorHex: number;
}

export interface QteState {
  active: boolean;
  title: string;
  actionText: string;
  effectType: 'nitro' | 'shock' | 'emp';
  timer: number;
  maxTimer: number;
  onSuccess?: () => void;
  onFail?: () => void;
}

export interface SyncState {
  multiplier: number; // 1..4
  charge: number; // 0..100
  electricTimer: number; // >0 means electric shots active
  totalSyncTriggers: number;
  lastP1TargetId: number;
  lastP2TargetId: number;
  lastP1HitTime: number;
  lastP2HitTime: number;
}
