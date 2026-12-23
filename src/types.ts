export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type EnemyKind = 'byte-swarm' | 'volt-spider' | 'mantis-ripper' | 'centipede-titan';

export type StageId = 1 | 2 | 3 | 4;

export interface StageConfig {
  id: StageId;
  name: string;
  subtitle: string;
  durationSec: number;
  rainIntensity: number;
  fogColor: number;
  ambientColor: number;
  emergencyLight: boolean;
  speed: number;
}

export const STAGES: Record<StageId, StageConfig> = {
  1: {
    id: 1,
    name: 'STAGE 1 // DISTRIK NEON PASAR MALAM',
    subtitle: 'Jalanan padat reklame hologram — waspadai kawanan Byte-Swarm',
    durationSec: 85,
    rainIntensity: 0.15,
    fogColor: 0x060918,
    ambientColor: 0x1a2344,
    emergencyLight: false,
    speed: 36,
  },
  2: {
    id: 2,
    name: 'STAGE 2 // JALAN TOL LAYANG (SKYWAY)',
    subtitle: 'Kejar-kejaran berkecepatan tinggi di tengah hujan deras',
    durationSec: 95,
    rainIntensity: 1.0,
    fogColor: 0x040712,
    ambientColor: 0x131d38,
    emergencyLight: false,
    speed: 52,
  },
  3: {
    id: 3,
    name: 'STAGE 3 // TEROWONGAN BIO-REAKTOR',
    subtitle: 'Pencahayaan darurat merah — Boss: Centipede Titan',
    durationSec: 105,
    rainIntensity: 0,
    fogColor: 0x120308,
    ambientColor: 0x2b0a12,
    emergencyLight: true,
    speed: 44,
  },
  4: {
    id: 4,
    name: 'STAGE 4 // PUNCAK MENARA HIVE-9',
    subtitle: 'Lindungi Valkyrie-X saat mengisi daya peledak EMP!',
    durationSec: 105,
    rainIntensity: 0.65,
    fogColor: 0x070414,
    ambientColor: 0x1d1238,
    emergencyLight: false,
    speed: 24,
  },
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
