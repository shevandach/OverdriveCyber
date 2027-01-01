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
  miniEmpCharges?: number;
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
  | { type: 'host_cutscene'; mode: 'intro' | 'boss-intro' | 'boss-defeat' | 'victory-outro' | 'trans-1-2' | 'trans-2-3' | 'trans-3-4'; durationSec: number }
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
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.relay.metered.ca:80' },
      {
        urls: 'turn:global.relay.metered.ca:80',
        username: '1f86a2ea363ae29cf7bee402',
        credential: 'cMRNvSMty8uM1Ad8',
      },
      {
        urls: 'turn:global.relay.metered.ca:80?transport=tcp',
        username: '1f86a2ea363ae29cf7bee402',
        credential: 'cMRNvSMty8uM1Ad8',
      },
      {
        urls: 'turn:global.relay.metered.ca:443',
        username: '1f86a2ea363ae29cf7bee402',
        credential: 'cMRNvSMty8uM1Ad8',
      },
      {
        urls: 'turns:global.relay.metered.ca:443?transport=tcp',
        username: '1f86a2ea363ae29cf7bee402',
        credential: 'cMRNvSMty8uM1Ad8',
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

  private normalizeRoomName(raw: string): string {
    return raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  }

  private hashRoomKey(name: string, password: string): string {
    // Deterministic dual-32bit hash (works on both HTTP localhost and HTTPS Vercel)
    const input = `${name}::${password.trim()}`;
    let h1 = 0xdeadbeef ^ input.length;
    let h2 = 0x41c6ce57 ^ input.length;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  public createRoom(rawName: string, password: string): boolean {
    const cleanName = this.normalizeRoomName(rawName);
    const cleanPass = password.trim();
    if (cleanName.length < 2) {
      this.onStatus?.('Nama room minimal 2 karakter (huruf/angka).', false, true);
      return false;
    }
    if (cleanPass.length < 2) {
      this.onStatus?.('Password minimal 2 karakter.', false, true);
      return false;
    }

    this.disconnect();
    this.role = 'host';
    this.roomCode = cleanName;
    const peerId = `${PEER_PREFIX}priv-${this.hashRoomKey(cleanName, cleanPass)}`;

    this.onStatus?.(`Membuat private room "${cleanName}"...`, false);

    try {
      this.peer = new Peer(peerId, PEER_CONFIG);
    } catch {
      this.onStatus?.('Gagal menginisialisasi WebRTC/PeerJS.', false, true);
      return false;
    }

    this.peer.on('open', () => {
      this.onStatus?.(`Private room "${cleanName}" siap! Menunggu teman memasukkan nama & password...`, false);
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
      this.conn = conn;
      this.setupConnection(conn);
    });

    this.peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        this.onStatus?.('Nama room & password ini sedang dipakai Host lain. Ganti nama atau password.', false, true);
      } else {
        this.onStatus?.(`Koneksi error: ${err.type}`, false, true);
      }
    });
    return true;
  }

  public joinRoom(rawName: string, password: string): void {
    const cleanName = this.normalizeRoomName(rawName);
    const cleanPass = password.trim();
    if (cleanName.length < 2 || cleanPass.length < 2) {
      this.onStatus?.('Masukkan Nama Room dan Password yang sama dengan Host.', false, true);
      return;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = cleanName;
    const targetPeerId = `${PEER_PREFIX}priv-${this.hashRoomKey(cleanName, cleanPass)}`;

    this.onStatus?.(`Menghubungkan ke private room "${cleanName}"...`, false);

    try {
      this.peer = new Peer(PEER_CONFIG);
    } catch {
      this.onStatus?.('Gagal menginisialisasi WebRTC/PeerJS.', false, true);
      return;
    }

    this.connectTimer = window.setTimeout(() => {
      if (!this.connected) {
        this.onStatus?.(
          `Timeout ke room "${this.roomCode}". Pastikan Nama Room & Password benar, atau coba tukar posisi Host.`,
          false,
          true
        );
      }
    }, 12000);

    this.peer.on('open', () => {
      if (!this.peer) return;
      this.onStatus?.(`Memverifikasi room "${this.roomCode}"...`, false);
      const conn = this.peer.connect(targetPeerId, { reliable: true });
      this.conn = conn;
      this.setupConnection(conn);
    });

    this.peer.on('error', (err) => {
      this.clearConnectTimer();
      if (err.type === 'peer-unavailable') {
        this.onStatus?.(`Room "${this.roomCode}" tidak ditemukan atau password salah.`, false, true);
      } else {
        this.onStatus?.(`Tidak dapat terhubung ke "${this.roomCode}" (${err.type}).`, false, true);
      }
    });
  }

  private setupConnection(conn: DataConnection): void {
    const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
    if (pc) {
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          this.clearConnectTimer();
          this.connected = false;
          this.onStatus?.(
            'Koneksi P2P diblokir NAT/firewall jaringan host. Tukar posisi Host (kamu yang Buat Room).',
            false,
            true
          );
        }
      };
    }

    conn.on('open', () => {
      this.clearConnectTimer();
      this.connected = true;
      if (this.role === 'host') {
        this.onStatus?.('Pemain 2 terhubung! Siap memulai permainan.', true);
      } else {
        this.onStatus?.(`Terhubung ke ${this.roomCode}! Menunggu Host memulai...`, true);
      }
      this.onPeerConnected?.();
    });

    conn.on('data', (data) => {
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
      // Drop high-frequency snapshots if WebRTC SCTP buffer is backed up (prevents lag/freeze spikes)
      const dc = (this.conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
      if (packet.type === 'host_state' && dc && dc.bufferedAmount > 65536) {
        return;
      }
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
