// 操作：画面を押しっぱなしで発射、左右になぞってねらう。キーボードでも遊べる。
export interface InputHandlers {
  /** 押した瞬間（1枚すぐ出す） */
  onPress: () => void;
  /** 押しているかどうか */
  onTrigger: (down: boolean) => void;
  /** ねらい（-1〜1） */
  onAim: (aim: number) => void;
  onAutoToggle: () => void;
  onMenu: () => void;
  /** 何か操作があった（音のロック解除など） */
  onGesture: () => void;
}

export class Input {
  enabled = false;
  /** 画面の x 座標（px）をねらい（-1〜1）に変える。カメラに合わせて main が差し替える */
  aimFromX: (clientX: number) => number = (x) => (x / window.innerWidth) * 2 - 1;
  private pointerId: number | null = null;
  private keys = new Set<string>();
  private aim = 0;
  private h: InputHandlers;

  constructor(target: HTMLElement, h: InputHandlers) {
    this.h = h;
    target.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e), { passive: true });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS の長押しメニューやダブルタップの拡大を止める
    target.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.release());
    // 操作のたびに音を起こす（iOS はユーザー操作の中でしか鳴らせない）
    const gesture = () => this.h.onGesture();
    window.addEventListener('pointerup', gesture, { capture: true });
    window.addEventListener('touchend', gesture, { capture: true });
    window.addEventListener('keydown', gesture, { capture: true });
  }

  private down(e: PointerEvent) {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.pointerId !== null) return; // 2本目の指は使わない
    this.pointerId = e.pointerId;
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* 使えない環境 */
    }
    this.setAim(this.aimFromX(e.clientX));
    this.h.onTrigger(true);
    this.h.onPress();
  }

  private move(e: PointerEvent) {
    if (!this.enabled || e.pointerId !== this.pointerId) return;
    this.setAim(this.aimFromX(e.clientX));
  }

  private up(e: PointerEvent) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.h.onTrigger(false);
  }

  /** 押しっぱなしを解除（メニューを開いたときなど） */
  release() {
    if (this.pointerId !== null) {
      this.pointerId = null;
      this.h.onTrigger(false);
    }
    if (this.keys.has(' ')) this.h.onTrigger(false);
    this.keys.clear();
  }

  private setAim(a: number) {
    this.aim = Math.max(-1, Math.min(1, a));
    this.h.onAim(this.aim);
  }

  private key(e: KeyboardEvent, down: boolean) {
    if (!this.enabled) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON') && (e.key === ' ' || e.key === 'Enter')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (down) {
      if (e.repeat && this.keys.has(k)) return;
      this.keys.add(k);
      if (k === ' ' || k === 'Enter') {
        e.preventDefault();
        this.h.onTrigger(true);
        this.h.onPress();
      } else if (k === 'a') {
        this.h.onAutoToggle();
      } else if (k === 'm') {
        this.h.onMenu();
      } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault();
      }
    } else {
      this.keys.delete(k);
      if (k === ' ' || k === 'Enter') this.h.onTrigger(false);
    }
  }

  /** 毎フレーム：矢印キーでねらいを動かす */
  update(dt: number) {
    if (!this.enabled) return;
    let d = 0;
    if (this.keys.has('ArrowLeft')) d -= 1;
    if (this.keys.has('ArrowRight')) d += 1;
    if (d !== 0) this.setAim(this.aim + d * dt * 1.4);
  }

  get pressing() {
    return this.pointerId !== null || this.keys.has(' ') || this.keys.has('Enter');
  }
}
