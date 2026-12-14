// 振動。Android は Vibration API、iPhone（Safari 18 以降）は「スイッチ」の触覚を使う。
type Kind = 'tap' | 'hole' | 'win' | 'big' | 'jackpot';

const PATTERNS: Record<Kind, number | number[]> = {
  tap: 6,
  hole: 14,
  win: [10, 30, 10],
  big: [30, 40, 30, 40, 60],
  jackpot: [60, 50, 60, 50, 120, 60, 200],
};

export class Haptics {
  enabled = true;
  private label: HTMLLabelElement | null = null;
  private last = 0;

  constructor() {
    if (!('vibrate' in navigator)) {
      // iOS：switch 属性つきチェックボックスを押すと触覚が返る
      try {
        const wrap = document.createElement('div');
        wrap.setAttribute('aria-hidden', 'true');
        wrap.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.id = 'haptic-switch';
        input.tabIndex = -1;
        const label = document.createElement('label');
        label.htmlFor = 'haptic-switch';
        wrap.append(input, label);
        document.body.appendChild(wrap);
        this.label = label;
      } catch {
        this.label = null;
      }
    }
  }

  /** userGesture: タップなどの操作の中から呼ぶとき true（iOS はそのときだけ効く） */
  fire(kind: Kind, userGesture = false) {
    if (!this.enabled) return;
    const now = performance.now();
    if (kind === 'tap' && now - this.last < 60) return;
    this.last = now;
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate(PATTERNS[kind]);
      } catch {
        /* 使えない端末 */
      }
    } else if (this.label && userGesture) {
      this.label.click();
    }
  }
}
