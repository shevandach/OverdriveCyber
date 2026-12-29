import Peer, { DataConnection } from 'peerjs';
import { ArcId, EnemyKind, StageId } from './types';

export type NetRole = 'offline' | 'host' | 'guest';

export interface GuestInputPacket {
  type: 'guest_input';
  x: number;
  y: number;
  firing: boolean;
  qtePressed: boolean;
  blackoutTap?: boolean;
}

export interface EnemySnapshot {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  latched: boolean;
}

export interface ProjectileSnapshot {
  id: number;
  kind: 'web' | 'missile';
  x: number;
  y: number;
  z: number;
}

export interface HostStatePacket {
  type: 'host_state';
  arcId: ArcId;
  stageId: StageId;
  hull: number;
  empCharge: number;
  bossHpRatio: number | null;
  bossPhase?: 1 | 2 | 3;
  orbState?: { active: boolean; hpRatio: number; timer: number; coilStage: number };
  blackout?: { active: boolean; key: string; progress: number };
  p1: { x: number; y: number; firing: boolean; score: number; qtePressed: boolean };
  p2: { x: number; y: number; firing: boolean; score: number; qtePressed: boolean };
  sync: { multiplier: number; charge: number; electricTimer: number; totalSyncTriggers: number };
  qte: {
    active: boolean;
    title: string;
    actionText: string;
    effectType: 'nitro' | 'shock' | 'emp';
    timer: number;
    maxTimer: number;
  };
  enemies: EnemySnapshot[];
  projectiles: ProjectileSnapshot[];
}

export type HostEventPacket =
  | { type: 'host_start'; arcId: ArcId }
  | { type: 'host_stage'; arcId: ArcId; stageId: StageId; showBanner: boolean }
  | { type: 'host_cutscene'; mode: 'intro' | 'boss-intro' | 'victory-outro' | 'trans-1-2' | 'trans-2-3' | 'trans-3-4'; durationSec: number }
  | { type: 'host_cutscene_end' }
  | { type: 'host_fx'; fx: 'hit' | 'nitro' | 'shock'; durationMs: number }
  | { type: 'host_explosion'; x: number; y: number; z: number; color: number; count: number; scale: number }
  | { type: 'host_bolt'; playerId: 1 | 2; tx: number; ty: number; tz: number; electric: boolean }
  | { type: 'host_end'; victory: boolean; totalScore: number; accuracyPct: number; syncCount: number; qteSuccess: number; qteTotal: number }
  | { type: 'host_menu' };

export type NetPacket = GuestInputPacket | HostStatePacket | HostEventPacket;

const PEER_PREFIX = 'neon-overdrive-swarm-';
const PEER_CONFIG = {
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      // Public TURN relays so strict NATs / mobile hotspots can host & join reliably
      {
        urls: 'turn:openrelay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
  },
};

export class NetManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private connectTimer: number | null = null;
  public role: NetRole = 'offline';
  public roomCode = '';
  public connected = false;

  public onStatus?: (text: string, isReady: boolean, isError?: boolean) => void;
  public onPacket?: (packet: NetPacket) => void;
  public onPeerConnected?: () => void;
  public onDisconnect?: () => void;

  private generateCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return `NV-${out}`;
  }

  private normalizeCode(raw: string): string {
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const core = cleaned.startsWith('NV') && cleaned.length >= 6 ? cleaned.slice(2) : cleaned;
    return core ? `NV-${core}` : '';
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  public createRoom(): void {
    this.disconnect();
    this.role = 'host';
    this.roomCode = this.generateCode();
    const peerId = `${PEER_PREFIX}${this.roomCode}`;

    this.onStatus?.('Menghubungkan ke server room...', false);

    try {
      this.peer = new Peer(peerId, PEER_CONFIG);
    } catch {
      this.onStatus?.('Gagal menginisialisasi WebRTC/PeerJS.', false, true);
      return;
    }

    this.peer.on('open', () => {
      this.onStatus?.(`Room siap! Menunggu Pemain 2 bergabung...`, false);
    });

    this.peer.on('connection', (conn) => {
      if (this.conn && this.conn.open) {
        conn.close();
        return;
      }
      if (this.conn) {
        try {
          this.conn.close();
        } catch {
          // ignore stale closed socket
        }
      }
      this.onStatus?.('Pemain 2 terdeteksi! Membuka jalur koneksi...', false);
      this.conn = conn;
      this.setupConnection(conn);
    });

    this.peer.on('disconnected', () => {
      if (this.peer && !this.peer.destroyed) {
        this.onStatus?.('Sinyal terputus sementara, menyambung ulang...', false);
        try {
          this.peer.reconnect();
        } catch {
          // ignore
        }
      }
    });

    this.peer.on('error', (err) => {
      this.onStatus?.(`Koneksi error: ${err.type}`, false, true);
    });
  }

  public joinRoom(rawCode: string): void {
    const normalized = this.normalizeCode(rawCode);
    if (!normalized || normalized.length < 7) {
      this.onStatus?.('Masukkan kode room yang valid (contoh: NV-4K2P).', false, true);
      return;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = normalized;
    const targetPeerId = `${PEER_PREFIX}${this.roomCode}`;

    this.onStatus?.(`Menghubungkan ke room ${this.roomCode}...`, false);

    try {
      this.peer = new Peer(PEER_CONFIG);
    } catch {
      this.onStatus?.('Gagal menginisialisasi WebRTC/PeerJS.', false, true);
      return;
    }

    this.connectTimer = window.setTimeout(() => {
      if (!this.connected) {
        this.onStatus?.(
          `Timeout ke ${this.roomCode}. Kemungkinan NAT/firewall jaringan host memblokir koneksi — coba tukar posisi host atau samakan jaringan.`,
          false,
          true
        );
      }
    }, 18000);

    this.peer.on('open', () => {
      if (!this.peer) return;
      this.onStatus?.(`Server siap. Menghubungkan WebRTC ke ${this.roomCode}...`, false);
      const conn = this.peer.connect(targetPeerId, { reliable: true });
      this.conn = conn;
      this.setupConnection(conn);
    });

    this.peer.on('error', (err) => {
      this.clearConnectTimer();
      this.onStatus?.(`Tidak dapat terhubung ke ${this.roomCode} (${err.type}).`, false, true);
    });
  }

  private setupConnection(conn: DataConnection): void {
    const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
    if (pc) {
      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'checking' && !this.connected) {
          this.onStatus?.(
            this.role === 'host'
              ? 'Pemain 2 sedang masuk (menegosiasikan jaringan P2P)...'
              : `Menegosiasikan jaringan P2P ke ${this.roomCode}...`,
            false
          );
        } else if (state === 'failed') {
          this.clearConnectTimer();
          this.connected = false;
          this.onStatus?.(
            'Koneksi P2P diblokir NAT/firewall jaringan host. Tukar posisi Host (teman yang Buat Room) atau pakai 1 Wi-Fi/hotspot yang sama.',
            false,
            true
          );
        } else if (state === 'disconnected' && this.connected) {
          this.onStatus?.('Koneksi melemah / terputus sementara...', false, true);
        }
      };
    }

    const markOpen = (): void => {
      if (this.connected) return;
      this.clearConnectTimer();
      this.connected = true;
      if (this.role === 'host') {
        this.onStatus?.('Pemain 2 terhubung! Siap memulai permainan.', true);
      } else {
        this.onStatus?.(`Terhubung ke ${this.roomCode}! Menunggu Host memulai...`, true);
        // Send immediate lightweight handshake so Host UI always flips ready
        try {
          conn.send({ type: 'guest_input', x: 0.58, y: 0.48, firing: false, qtePressed: false });
        } catch {
          // ignore
        }
      }
      this.onPeerConnected?.();
    };

    conn.on('open', markOpen);

    conn.on('data', (data) => {
      // Fallback: if data arrives before 'open' callback fired on Host, force-mark connected!
      if (!this.connected) markOpen();
      this.onPacket?.(data as NetPacket);
    });

    conn.on('close', () => {
      this.clearConnectTimer();
      this.connected = false;
      this.onStatus?.('Koneksi dengan pemain lain terputus.', false, true);
      this.onDisconnect?.();
    });

    conn.on('error', () => {
      this.clearConnectTimer();
      this.connected = false;
      this.onStatus?.('Terjadi gangguan koneksi peer-to-peer.', false, true);
    });
  }

  public send(packet: NetPacket): void {
    if (this.conn && this.conn.open) {
      this.conn.send(packet);
    }
  }

  public disconnect(): void {
    this.clearConnectTimer();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.connected = false;
    this.role = 'offline';
    this.roomCode = '';
  }
}
