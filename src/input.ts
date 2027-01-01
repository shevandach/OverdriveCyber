import { PlayerState } from './types';

export interface InputCallbacks {
  onCool: (playerId: 1 | 2) => void;
  onQtePress: (playerId: 1 | 2) => void;
  onP2Join: () => void;
  onPauseToggle: () => void;
  onMuteToggle: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private p1: PlayerState;
  private p2: PlayerState;
  private cb: InputCallbacks;
  private prevPadFire = false;
  private prevPadCool = false;
  private prevPadQte = false;
  private activeTouchId: number | null = null;

  constructor(p1: PlayerState, p2: PlayerState, cb: InputCallbacks) {
    this.p1 = p1;
    this.p2 = p2;
    this.cb = cb;
    this.bindEvents();
  }

  /** Re-bind player state references without leaking duplicate window listeners */
  public setPlayers(p1: PlayerState, p2: PlayerState): void {
    this.p1 = p1;
    this.p2 = p2;
  }

  private setAimFromEvent(e: PointerEvent): void {
    // Slight upward offset on touch so the player's thumb doesn't cover the target
    const touchOffsetY = e.pointerType === 'touch' ? 0.065 : 0;
    this.p1.x = Math.min(1, Math.max(0, e.clientX / window.innerWidth));
    this.p1.y = Math.min(1, Math.max(0, e.clientY / window.innerHeight - touchOffsetY));
  }

  private bindEvents(): void {
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && this.activeTouchId !== null && e.pointerId !== this.activeTouchId) return;
      this.setAimFromEvent(e);
    });

    window.addEventListener('pointerdown', (e) => {
      // Ignore clicks/taps on UI buttons
      if ((e.target as HTMLElement)?.closest('button')) return;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        if (this.activeTouchId === null) {
          this.activeTouchId = e.pointerId;
          this.setAimFromEvent(e);
          this.p1.firing = true;
        }
        return;
      }
      if (e.button === 0) {
        this.setAimFromEvent(e);
        this.p1.firing = true;
      } else if (e.button === 2) {
        this.cb.onCool(1);
      }
    });

    const endFire = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        if (e.pointerId === this.activeTouchId) {
          this.activeTouchId = null;
          this.p1.firing = false;
        }
        return;
      }
      if (e.button === 0) {
        this.p1.firing = false;
      }
    };
    window.addEventListener('pointerup', endFire);
    window.addEventListener('pointercancel', endFire);

    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);

      if (e.code === 'Escape' || e.code === 'KeyP') {
        this.cb.onPauseToggle();
        return;
      }
      if (e.code === 'KeyM') {
        this.cb.onMuteToggle();
        return;
      }

      // P1 Cooling & QTE
      if (e.code === 'KeyR') {
        this.cb.onCool(1);
      }
      if (e.code === 'Space' || e.code === 'KeyF') {
        this.cb.onQtePress(1);
      }

      // P2 Drop-in & Controls
      if (e.code === 'Enter' || e.code === 'Numpad0' || e.code === 'Slash') {
        if (!this.p2.active) {
          this.cb.onP2Join();
        } else {
          this.p2.firing = true;
        }
      }
      if (e.code === 'ShiftRight' || e.code === 'KeyU') {
        if (this.p2.active) this.cb.onCool(2);
      }
      if (e.code === 'Enter' || e.code === 'KeyJ' || e.code === 'ControlRight') {
        if (this.p2.active) this.cb.onQtePress(2);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Enter' || e.code === 'Numpad0' || e.code === 'Slash') {
        this.p2.firing = false;
      }
    });
  }

  public update(dt: number): void {
    if (!this.p2.active) {
      // Check if gamepad pressed to join
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const pad of pads) {
        if (pad && pad.buttons.some((b) => b.pressed)) {
          this.cb.onP2Join();
          break;
        }
      }
      return;
    }

    // P2 Keyboard Aiming (Arrow Keys or IJKL)
    const speed = 0.72 * dt;
    let dx = 0;
    let dy = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyJ')) dx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyL')) dx += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyI')) dy -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyK')) dy += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      this.p2.x = Math.min(1, Math.max(0, this.p2.x + (dx / len) * speed));
      this.p2.y = Math.min(1, Math.max(0, this.p2.y + (dy / len) * speed));
    }

    // P2 Gamepad Polling
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      const ax = Math.abs(pad.axes[0] || 0) > 0.14 ? pad.axes[0] : 0;
      const ay = Math.abs(pad.axes[1] || 0) > 0.14 ? pad.axes[1] : 0;
      this.p2.x = Math.min(1, Math.max(0, this.p2.x + ax * 0.85 * dt));
      this.p2.y = Math.min(1, Math.max(0, this.p2.y + ay * 0.85 * dt));

      const fireDown = Boolean(pad.buttons[0]?.pressed || pad.buttons[7]?.pressed);
      if (fireDown !== this.prevPadFire) {
        this.p2.firing = fireDown;
        this.prevPadFire = fireDown;
      }

      const coolDown = Boolean(pad.buttons[1]?.pressed || pad.buttons[2]?.pressed);
      if (coolDown && !this.prevPadCool) {
        this.cb.onCool(2);
      }
      this.prevPadCool = coolDown;

      const qteDown = Boolean(pad.buttons[4]?.pressed || pad.buttons[5]?.pressed);
      if (qteDown && !this.prevPadQte) {
        this.cb.onQtePress(2);
      }
      this.prevPadQte = qteDown;
    }
  }
}
