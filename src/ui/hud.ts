// 画面の上にかぶせる HTML（数字・ボタン・演出の文字・メニュー）。
import { expToNext } from '../core/balance.ts';
import type { HoldColor } from '../core/notice.ts';
import type { Quality, Settings, Stats } from '../core/save.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} がありません`);
  return el as T;
};

const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');

export type BannerStyle = 'gold' | 'red' | 'cyan' | 'rainbow';

export interface BannerOptions {
  sub?: string;
  /** sub を日本語の文字で出す */
  subJa?: boolean;
  style?: BannerStyle;
  size?: 'small' | 'normal' | 'huge';
  /** 表示する秒数 */
  dur?: number;
  /** 大きいほど優先（表示中のものより低いと出さない） */
  priority?: number;
}

export interface HudHandlers {
  onStart: () => void;
  onAuto: () => void;
  onRescue: () => void;
  onMenu: (open: boolean) => void;
  onSettings: (s: Settings) => void;
  onReset: () => void;
  onButtonSound: () => void;
}

export type RescueState = { kind: 'hidden' } | { kind: 'wait'; sec: number } | { kind: 'ready'; amount: number };

export class Hud {
  readonly root = $('hud');
  private creditsEl = $('credits');
  private jpEl = $('jp');
  private lvEl = $('lv');
  private expBar = $('exp-bar');
  private holdEls: HTMLElement[];
  private autoBtn = $<HTMLButtonElement>('btn-auto');
  private rescueBtn = $<HTMLButtonElement>('btn-rescue');
  private bannerEl = $('banner');
  private popupsEl = $('popups');
  private deckCountEl = $('deck-count');
  private toastsEl = $('toasts');
  private hintEl = $('hint');
  private hintText = $('hint-text');
  private fpsEl = $('fps');
  private titleEl = $('title');
  private menuEl = $('menu');
  private confirmEl = $('confirm');

  private shownCredits = -1;
  private targetCredits = 0;
  private creditAcc = 0;
  private shownJp = -1;
  private targetJp = 0;
  private lastBump = 0;
  private holdKey = '-';
  private level = -1;
  private expPct = -1;
  private bannerTimer = 0;
  private bannerPriority = -1;
  private bannerNode: HTMLElement | null = null;
  private rescueKey = '';
  private popCount = 0;
  private settings: Settings | null = null;
  private handlers: HudHandlers | null = null;
  menuOpen = false;

  constructor() {
    this.holdEls = Array.from(document.querySelectorAll<HTMLElement>('#hud-bottom .holds i'));
  }

  bind(h: HudHandlers, settings: Settings) {
    this.handlers = h;
    this.settings = { ...settings };
    const click = (id: string, fn: () => void) => {
      $(id).addEventListener('click', (e) => {
        e.preventDefault();
        fn();
      });
    };
    click('btn-start', () => h.onStart());
    click('btn-auto', () => h.onAuto());
    click('btn-rescue', () => h.onRescue());
    click('btn-menu', () => this.openMenu('settings'));
    click('btn-menu-title', () => this.openMenu('settings'));
    click('btn-howto-title', () => this.openMenu('howto'));
    click('btn-close', () => this.closeMenu());
    click('btn-reset', () => {
      h.onButtonSound();
      this.confirmEl.classList.remove('hidden');
    });
    click('btn-confirm-no', () => {
      h.onButtonSound();
      this.confirmEl.classList.add('hidden');
    });
    click('btn-confirm-yes', () => {
      this.confirmEl.classList.add('hidden');
      h.onReset();
    });
    // 背景を押したら閉じる
    this.menuEl.addEventListener('click', (e) => {
      if (e.target === this.menuEl) this.closeMenu();
    });

    for (const tab of Array.from(this.menuEl.querySelectorAll<HTMLButtonElement>('.tab'))) {
      tab.addEventListener('click', () => {
        h.onButtonSound();
        this.showTab(tab.dataset.tab ?? 'settings');
      });
    }

    const bgm = $<HTMLInputElement>('set-bgm');
    const sfx = $<HTMLInputElement>('set-sfx');
    const vib = $<HTMLInputElement>('set-vib');
    const fps = $<HTMLInputElement>('set-fps');
    const apply = () => {
      if (!this.settings) return;
      this.settings.bgm = Number(bgm.value) / 100;
      this.settings.sfx = Number(sfx.value) / 100;
      this.settings.vibrate = vib.checked;
      this.settings.showFps = fps.checked;
      h.onSettings({ ...this.settings });
    };
    bgm.addEventListener('input', apply);
    sfx.addEventListener('input', apply);
    sfx.addEventListener('change', () => h.onButtonSound());
    vib.addEventListener('change', apply);
    fps.addEventListener('change', apply);
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#set-quality button'))) {
      b.addEventListener('click', () => {
        if (!this.settings) return;
        h.onButtonSound();
        this.settings.quality = (b.dataset.q as Quality) ?? 'auto';
        this.syncSettings();
        h.onSettings({ ...this.settings });
      });
    }
    this.syncSettings();

    // メニューを開いている間のキー操作
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!this.confirmEl.classList.contains('hidden')) this.confirmEl.classList.add('hidden');
        else if (this.menuOpen) this.closeMenu();
      }
    });
  }

  private syncSettings() {
    const s = this.settings;
    if (!s) return;
    $<HTMLInputElement>('set-bgm').value = String(Math.round(s.bgm * 100));
    $<HTMLInputElement>('set-sfx').value = String(Math.round(s.sfx * 100));
    $<HTMLInputElement>('set-vib').checked = s.vibrate;
    $<HTMLInputElement>('set-fps').checked = s.showFps;
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#set-quality button'))) {
      b.classList.toggle('on', b.dataset.q === s.quality);
      b.setAttribute('aria-pressed', String(b.dataset.q === s.quality));
    }
  }

  private showTab(name: string) {
    for (const t of Array.from(this.menuEl.querySelectorAll<HTMLElement>('.tab'))) {
      const on = t.dataset.tab === name;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', String(on));
    }
    for (const p of Array.from(this.menuEl.querySelectorAll<HTMLElement>('.pane'))) {
      p.classList.toggle('hidden', p.dataset.pane !== name);
    }
  }

  openMenu(tab: 'settings' | 'howto' | 'stats') {
    if (this.menuOpen) return;
    this.menuOpen = true;
    this.handlers?.onButtonSound();
    this.showTab(tab);
    this.menuEl.classList.remove('hidden');
    this.handlers?.onMenu(true);
    $('btn-close').focus({ preventScroll: true });
  }

  closeMenu() {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.handlers?.onButtonSound();
    this.menuEl.classList.add('hidden');
    this.confirmEl.classList.add('hidden');
    this.handlers?.onMenu(false);
  }

  // ------------------------------------------------------------------
  // タイトル

  setProgress(p: number, text?: string) {
    $('progress-bar').style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`;
    if (text !== undefined) $('loading-text').textContent = text;
  }

  showStart(text = '') {
    $('loading-text').textContent = text;
    $('progress-bar').parentElement?.classList.add('hidden');
    const b = $('btn-start');
    b.classList.remove('hidden');
    $('title-links').classList.remove('hidden');
    b.focus({ preventScroll: true });
  }

  showError(text: string) {
    $('loading-text').textContent = text;
    $('progress-bar').parentElement?.classList.add('hidden');
  }

  leaveTitle() {
    this.titleEl.classList.add('leaving');
    this.root.classList.remove('hidden');
    window.setTimeout(() => this.titleEl.classList.add('hidden'), 650);
  }

  // ------------------------------------------------------------------
  // 数字

  setCredits(n: number, instant = false) {
    this.targetCredits = n;
    if (instant || n < this.shownCredits || this.shownCredits < 0) {
      this.shownCredits = n;
      this.creditsEl.textContent = fmt(n);
    }
  }

  setJp(n: number) {
    this.targetJp = Math.floor(n);
    if (this.shownJp < 0 || this.targetJp < this.shownJp) {
      this.shownJp = this.targetJp;
      this.jpEl.textContent = fmt(this.shownJp);
    }
  }

  setLevel(level: number, exp: number) {
    if (level !== this.level) {
      this.level = level;
      this.lvEl.textContent = String(level);
    }
    const pct = Math.round((exp / expToNext(level)) * 100);
    if (pct !== this.expPct) {
      this.expPct = pct;
      this.expBar.style.width = `${pct}%`;
    }
  }

  /** 保留ランプ（色つき） */
  setHolds(colors: readonly HoldColor[]) {
    const key = colors.join(',');
    if (key === this.holdKey) return;
    this.holdKey = key;
    this.holdEls.forEach((el, i) => {
      const c = colors[i];
      el.className = c ? `on ${c}` : '';
    });
  }

  setAuto(on: boolean) {
    this.autoBtn.setAttribute('aria-pressed', String(on));
  }

  setRescue(st: RescueState) {
    const key = st.kind === 'wait' ? `w${Math.ceil(st.sec)}` : st.kind;
    if (key === this.rescueKey) return;
    this.rescueKey = key;
    const b = this.rescueBtn;
    if (st.kind === 'hidden') {
      b.classList.add('hidden');
      return;
    }
    b.classList.remove('hidden');
    if (st.kind === 'ready') {
      b.disabled = false;
      b.style.animation = '';
      b.style.filter = '';
      b.innerHTML = `無料メダル<br /><b>+${st.amount}</b>`;
    } else {
      const s = Math.ceil(st.sec);
      b.disabled = true;
      b.style.animation = 'none';
      b.style.filter = 'grayscale(0.85) brightness(0.7)';
      b.innerHTML = `無料メダル<br /><b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b>`;
    }
  }

  /** 数字のカウントアップ */
  update(dt: number, now: number) {
    if (this.shownCredits < this.targetCredits) {
      const diff = this.targetCredits - this.shownCredits;
      // 少しなら1枚ずつ、多いときは一気に（最長1.5秒くらい）
      const rate = Math.max(14, diff * 2.2);
      this.creditAcc += rate * dt;
      const step = Math.min(diff, Math.floor(this.creditAcc));
      if (step > 0) {
        this.creditAcc -= step;
        this.shownCredits += step;
        this.creditsEl.textContent = fmt(this.shownCredits);
        if (now - this.lastBump > 140) {
          this.lastBump = now;
          this.creditsEl.animate(
            [{ transform: 'scale(1.16)', color: '#fff3b0' }, { transform: 'scale(1)', color: '#fff' }],
            { duration: 220, easing: 'ease-out' },
          );
        }
      }
    } else {
      this.creditAcc = 0;
    }
    if (this.shownJp < this.targetJp) {
      const diff = this.targetJp - this.shownJp;
      this.shownJp += Math.max(1, Math.ceil(diff * Math.min(1, dt * 8)));
      if (this.shownJp > this.targetJp) this.shownJp = this.targetJp;
      this.jpEl.textContent = fmt(this.shownJp);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.hideBanner();
    }
  }

  // ------------------------------------------------------------------
  // 演出

  banner(main: string, o: BannerOptions = {}) {
    const pr = o.priority ?? 1;
    if (this.bannerNode && this.bannerTimer > 0 && pr < this.bannerPriority) return;
    this.bannerEl.textContent = '';
    const node = document.createElement('div');
    node.className = `bn ${o.style ?? 'gold'} ${o.size ?? 'normal'}`;
    const m = document.createElement('span');
    m.className = 'main';
    m.textContent = main;
    node.appendChild(m);
    if (o.sub) {
      const s = document.createElement('span');
      s.className = o.subJa ? 'sub ja' : 'sub';
      s.textContent = o.sub;
      node.appendChild(s);
    }
    this.bannerEl.appendChild(node);
    this.bannerNode = node;
    this.bannerTimer = o.dur ?? 1.8;
    this.bannerPriority = pr;
  }

  hideBanner() {
    const node = this.bannerNode;
    if (!node) return;
    this.bannerNode = null;
    this.bannerPriority = -1;
    this.bannerTimer = 0;
    node.classList.add('out');
    window.setTimeout(() => node.remove(), 360);
  }

  /** 画面の位置（px）に、ふわっと上がる文字を出す */
  popup(x: number, y: number, text: string, cls = '') {
    if (this.popCount > 28 || this.root.classList.contains('hidden')) return;
    const el = document.createElement('div');
    el.className = cls ? `pop ${cls}` : 'pop';
    el.textContent = text;
    // transform で置くと、アニメーションの拡大で位置までずれるので、left・top で置く
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    this.popCount++;
    el.addEventListener('animationend', () => {
      el.remove();
      this.popCount--;
    });
    this.popupsEl.appendChild(el);
  }

  /** 上段から続けて落ちている枚数。数がふえるたびにはねて、途切れると自然に消える（slide：星なだれの最中） */
  deckCount(x: number, y: number, n: number, slide: boolean) {
    const el = this.deckCountEl;
    el.textContent = `×${n}`;
    el.className = slide ? 'slide' : '';
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    for (const a of el.getAnimations()) a.cancel();
    el.animate(
      [
        { opacity: 1, scale: 1.35 },
        { opacity: 1, scale: 1, offset: 0.14 },
        { opacity: 1, scale: 1, offset: 0.75 },
        { opacity: 0, scale: 1 },
      ],
      { duration: slide ? 1300 : 900 },
    );
  }

  toast(html: string, cls = '', dur = 3.2) {
    while (this.toastsEl.childElementCount >= 2) this.toastsEl.firstElementChild?.remove();
    const el = document.createElement('div');
    el.className = cls ? `toast ${cls}` : 'toast';
    el.innerHTML = html;
    this.toastsEl.appendChild(el);
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 320);
    }, dur * 1000);
  }

  /** 説明（tip）が出ているか */
  get tipVisible(): boolean {
    return this.toastsEl.querySelector('.toast.tip:not(.out)') !== null;
  }

  /** 出ている説明（cls の付いたもの）をすぐ消す。リーチの前など、液晶を見せたいとき */
  dismissToasts(cls = 'tip') {
    for (const el of Array.from(this.toastsEl.children)) {
      if (!el.classList.contains(cls) || el.classList.contains('out')) continue;
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 320);
    }
  }

  showHint(html: string | null) {
    if (html === null) {
      this.hintEl.classList.add('hidden');
      return;
    }
    this.hintText.innerHTML = html;
    this.hintEl.classList.remove('hidden');
  }

  get hintVisible() {
    return !this.hintEl.classList.contains('hidden');
  }

  // ------------------------------------------------------------------
  // メニュー

  renderStats(st: Stats, level: number, credits: number) {
    const h = Math.floor(st.playSec / 3600);
    const m = Math.floor((st.playSec % 3600) / 60);
    // ボーナスを除いた、台から返ってきた割合
    const rate = st.launched >= 50 ? Math.round(((st.credited - st.bonus) / st.launched) * 100) : -1;
    const rows: [string, string][] = [
      ['いまのメダル', fmt(credits)],
      ['レベル', String(level)],
      ['遊んだ時間', h > 0 ? `${h}時間${m}分` : `${m}分`],
      ['入れたメダル', fmt(st.launched)],
      ['もらったメダル', fmt(st.credited)],
      ['もどり率', rate >= 0 ? `${rate}%` : '—'],
      ['いちばん多かったメダル', fmt(st.maxCredits)],
      ['STAR HOLE', `${fmt(st.holeIns)}回`],
      ['スロット', `${fmt(st.spins)}回（当たり ${fmt(st.slotWins)}）`],
      ['フィーバー', `${fmt(st.fevers)}回`],
      ['JPチャンス', `${fmt(st.jpChances)}回`],
      ['ジャックポット', `${fmt(st.jackpots)}回`],
      ['最高ジャックポット', fmt(st.bestJackpot)],
      ['BALL POCKET', `${fmt(st.ballsWon)}回`],
      ['ビンゴ', `${fmt(st.bingoLines)}列（ぜんぶ ${fmt(st.bingoFull)}回）`],
      ['流星群', `${fmt(st.meteors)}回`],
      ['星なだれ', st.avalanches > 0 ? `${fmt(st.avalanches)}回（最高 ${fmt(st.bestAvalanche)}枚）` : '0回'],
    ];
    const dl = $('stats');
    dl.textContent = '';
    for (const [k, v] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
  }

  setTechInfo(text: string) {
    $('tech-info').textContent = text;
  }

  setFpsVisible(on: boolean) {
    this.fpsEl.classList.toggle('hidden', !on);
  }

  setFps(text: string) {
    this.fpsEl.textContent = text;
  }
}
