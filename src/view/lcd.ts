// 台の液晶：3つのリール、保留ランプ（色つき）、JP の額、予告（流れ星・カットイン）、
// 3種類のリーチ（ノーマル・コメット・スーパーノヴァ）、流星群、JPチャンスのルーレット。
import * as THREE from 'three';
import { JP_WHEEL } from '../core/balance.ts';
import type { ActiveJpc, ActiveSpin } from '../core/game.ts';
import type { CutinColor, HoldColor } from '../core/notice.ts';
import { STRIPS, symbolAt, type ReachKind } from '../core/slot.ts';
import { buildSymbolAtlas, SYMBOL_SIZE } from './symbols.ts';

const W = 1024;
const H = 512;
const REEL_W = 268;
const REEL_H = 316;
const REEL_Y = 84;
const REEL_GAP = 22;
const REEL_X0 = (W - REEL_W * 3 - REEL_GAP * 2) / 2;
const CELL = 122;
const SYM_DRAW = 116;
const SAMPLE = 120;

interface ReelAnim {
  p0: number;
  pFinal: number;
  c: number;
  D: Float32Array;
  T: number;
}

export interface LcdView {
  time: number;
  jpPool: number;
  /** 待っている保留の色（先頭から） */
  holdColors: readonly HoldColor[];
  spin: ActiveSpin | null;
  jpc: ActiveJpc | null;
  feverActive: boolean;
  feverLeft: number;
  credits: number;
}

function buildAnim(p0: number, stop: number, n: number, T: number, v: number, vs: number, k: number, accelT = 0.25): ReelAnim {
  const steps = Math.max(2, Math.ceil(T * SAMPLE));
  const dtS = T / steps;
  const D = new Float32Array(steps + 1);
  for (let j = steps - 1; j >= 0; j--) {
    const t = j * dtS;
    const tau = T - t;
    let a = Math.min(1, t / accelT);
    a = a * a * (3 - 2 * a);
    const speed = a * (vs + (v - vs) * (1 - Math.exp(-tau / k)));
    D[j] = D[j + 1] + speed * dtS;
  }
  const total = D[0];
  let pFinal = stop;
  while (pFinal < p0 + total) pFinal += n;
  return { p0, pFinal, c: (pFinal - p0) / total, D, T };
}

function animAt(a: ReelAnim, t: number): { p: number; speed: number } {
  if (t >= a.T) {
    const tau = t - a.T;
    const bounce = tau < 0.7 ? 0.28 * Math.sin(tau * 17) * Math.exp(-tau * 9) : 0;
    return { p: a.pFinal + bounce, speed: 0 };
  }
  const steps = a.D.length - 1;
  const f = Math.max(0, (t / a.T) * steps);
  const j = Math.min(steps - 1, Math.floor(f));
  const fr = f - j;
  const d = a.D[j] * (1 - fr) + a.D[j + 1] * fr;
  const speed = ((a.D[j] - a.D[j + 1]) * steps) / a.T;
  return { p: a.pFinal - a.c * d, speed: speed * a.c };
}

const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');

const JA = '"Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif';
const NUM = 'Orbitron, "Arial Black", sans-serif';

/** 保留・カットインの色 */
const HOLD_RGB: Record<Exclude<HoldColor, 'rainbow'>, [string, string, string]> = {
  white: ['#ffffff', '#dfe6ff', '#8a96c8'],
  blue: ['#e6f6ff', '#3fa9ff', '#0b4fb8'],
  green: ['#eafff2', '#3dff8a', '#0b8a3c'],
  red: ['#fff0f0', '#ff3355', '#8a0018'],
  gold: ['#fffbe0', '#ffd23f', '#c06a00'],
};

const CUTIN_TEXT: Record<Exclude<CutinColor, 'none'>, string> = {
  blue: 'チャンス！',
  green: 'アツいぞ！',
  red: '激アツ!!',
  gold: '超激アツ!!!',
  rainbow: 'キセキ!!!',
};

export function holdGradient(ctx: CanvasRenderingContext2D, color: HoldColor, x: number, y: number, r: number, t: number) {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  if (color === 'rainbow') {
    const h = (t * 240) % 360;
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, `hsl(${h},100%,65%)`);
    g.addColorStop(1, `hsl(${(h + 120) % 360},100%,45%)`);
  } else {
    const [a, b, c] = HOLD_RGB[color];
    g.addColorStop(0, a);
    g.addColorStop(0.45, b);
    g.addColorStop(1, c);
  }
  return g;
}

function holdGlow(color: HoldColor, t: number): string {
  if (color === 'rainbow') return `hsl(${(t * 240) % 360},100%,60%)`;
  return HOLD_RGB[color][1];
}

/** 保留ランプの並び */
const LAMP_Y = 452;
const LAMP_X0 = REEL_X0 + 100;
const LAMP_STEP = 58;

/** 液晶の中での、保留ランプの場所（0〜1）。星が飛んでいく先 */
export function lampSpot(k: number): { u: number; v: number } {
  return { u: (LAMP_X0 + k * LAMP_STEP) / W, v: LAMP_Y / H };
}

/** 液晶の中での、JACKPOT の額の場所 */
export function jpSpot(): { u: number; v: number } {
  return { u: (W / 2 + 90) / W, v: 46 / H };
}

export class Lcd {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private atlas: { sharp: HTMLCanvasElement; blurred: HTMLCanvasElement };
  private pos: number[];
  private anims: (ReelAnim | null)[] = [null, null, null];
  private animSpin = -1;
  private flashT = 0;
  private flashColor = '#fff';
  private rainbowFlash = 0;
  private reachAt = -1;
  private reachKind: ReachKind = 'none';
  /** いま回っている保留の色と、変わった瞬間 */
  private activeColor: HoldColor | null = null;
  private activeChangeAt = -9;
  /** 流れ星予告（始まった時刻と大きさ） */
  private shooting: { t0: number; n: number }[] = [];
  private cutin: { t0: number; color: Exclude<CutinColor, 'none'> } | null = null;
  private meteorUntil = -1;
  private meteorAt = -9;
  private novaBurst = -9;
  private result: { t: number; text: string; sub: string; color: string; big: boolean; win: boolean } | null = null;
  private stars: { x: number; y: number; r: number; ph: number }[] = [];
  private redrawAcc = 1;
  private jpcAnim: ReelAnim | null = null;
  private winSyms: number[] | null = null;
  private dirty = true;
  /** 保留ランプがともった時刻・JACKPOT がふえた時刻 */
  private lampAt = [-9, -9, -9, -9];
  private jpAt = -9;
  private reelGrad: CanvasGradient;
  private reelShade: CanvasGradient;
  /** 画面の更新間隔（秒）。低画質では大きくする */
  minInterval = 1 / 60;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.atlas = buildSymbolAtlas();
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.pos = STRIPS.map((s) => Math.floor(Math.random() * s.length));
    for (let i = 0; i < 90; i++) {
      this.stars.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.8, ph: Math.random() * 6.28 });
    }
    const ctx = this.ctx;
    this.reelGrad = ctx.createLinearGradient(0, REEL_Y, 0, REEL_Y + REEL_H);
    this.reelGrad.addColorStop(0, '#c9cede');
    this.reelGrad.addColorStop(0.5, '#ffffff');
    this.reelGrad.addColorStop(1, '#c9cede');
    this.reelShade = ctx.createLinearGradient(0, REEL_Y, 0, REEL_Y + REEL_H);
    this.reelShade.addColorStop(0, 'rgba(10,10,40,0.62)');
    this.reelShade.addColorStop(0.22, 'rgba(10,10,40,0)');
    this.reelShade.addColorStop(0.78, 'rgba(10,10,40,0)');
    this.reelShade.addColorStop(1, 'rgba(10,10,40,0.62)');
  }

  // ------------------------------------------------------------------
  // ゲームからの合図

  onSpinStart(spin: ActiveSpin) {
    this.animSpin = spin.id;
    this.reachAt = -1;
    this.reachKind = 'none';
    this.result = null;
    this.winSyms = null;
    this.activeColor = spin.plan.firstColor;
    this.activeChangeAt = -9;
    // 先頭の保留が回り始めたので、ランプの光も1つずつ前へつめる
    this.lampAt = [...this.lampAt.slice(1), -9];
    this.shooting = [];
    this.cutin = null;
    const r = spin.result;
    for (let i = 0; i < 3; i++) {
      const n = STRIPS[i].length;
      const p0 = ((this.pos[i] % n) + n) % n;
      const T = spin.stopAt[i];
      const reachReel = i === 1 && r.reach !== 'none';
      const v = 15;
      if (!reachReel) this.anims[i] = buildAnim(p0, r.stops[i], n, T, v, v * 0.92, 0.3);
      else if (r.reach === 'normal') this.anims[i] = buildAnim(p0, r.stops[i], n, T, v, 1.7, 0.85);
      else if (r.reach === 'comet') this.anims[i] = buildAnim(p0, r.stops[i], n, T, v, 1.3, 1.2);
      else this.anims[i] = buildAnim(p0, r.stops[i], n, T, v, 0.9, 1.75);
    }
    this.dirty = true;
  }

  onReach(spin: ActiveSpin, time: number) {
    this.reachAt = time;
    this.reachKind = spin.result.reach;
    this.flash(this.reachKind === 'nova' ? '#ffffff' : this.reachKind === 'comet' ? '#7fd0ff' : '#ff3355');
  }

  /** 星が着いて、k 番目の保留がともった */
  onHoldLand(k: number, time: number) {
    if (k >= 0 && k < this.lampAt.length) this.lampAt[k] = time;
    this.dirty = true;
  }

  /** 保留がいっぱいのときに入った：JACKPOT の額がふえる */
  onJpPlus(time: number) {
    this.jpAt = time;
    this.dirty = true;
  }

  /** 保留の色が変わった */
  onHoldChange(to: HoldColor, time: number) {
    this.activeColor = to;
    this.activeChangeAt = time;
    this.flash(holdGlow(to, time));
  }

  /** 流れ星予告 */
  onStar(n: number, time: number) {
    this.shooting.push({ t0: time, n });
    this.dirty = true;
  }

  onCutin(color: CutinColor, time: number) {
    if (color === 'none') return;
    this.cutin = { t0: time, color };
    this.dirty = true;
  }

  /** 台が虹色に光る（プレミア） */
  onPremium() {
    this.rainbowFlash = 1;
    this.flash('#ffffff');
  }

  /** 流星群：しばらく液晶に流れ星が降る */
  onMeteorShower(time: number, dur: number) {
    this.meteorAt = time;
    this.meteorUntil = time + dur;
    this.flash('#9fe8ff');
  }

  onResult(spin: ActiveSpin, payout: number, time: number) {
    const wasNova = this.reachKind === 'nova';
    this.reachAt = -1;
    this.reachKind = 'none';
    this.cutin = null;
    const o = spin.result.outcome;
    const labels: Record<string, [string, string, string]> = {
      cherry: ['WIN', `+${payout}`, '#ff6b8a'],
      bell: ['WIN', `+${payout}`, '#ffd54a'],
      gem: ['BIG WIN', `+${payout}`, '#6fe3ff'],
      ball: ['BALL GET!', payout ? `+${payout}` : '', '#ffe27a'],
      meteor: ['流星群!!', '', '#9fe8ff'],
      fever: ['FEVER!!', '', '#ff5ce1'],
      jpc: ['JP CHANCE!', '', '#ffd700'],
    };
    if (o === 'lose') {
      this.result = { t: time, text: '', sub: '', color: '#fff', big: false, win: false };
      return;
    }
    if (wasNova) this.novaBurst = time;
    const [text, sub, color] = labels[o];
    this.result = { t: time, text, sub, color, big: o === 'fever' || o === 'jpc' || o === 'ball' || o === 'meteor', win: true };
    this.winSyms = [STRIPS[0][spin.result.stops[0]], STRIPS[1][spin.result.stops[1]], STRIPS[2][spin.result.stops[2]]];
    this.flash(color);
  }

  onJpcStart(jpc: ActiveJpc) {
    const n = JP_WHEEL.length;
    // ボールの角度（ポケット単位）。最後はゆっくり止まる
    this.jpcAnim = buildAnim(Math.random() * n, jpc.result.pocket, n, jpc.spin, 7, 0, 1.3, 0.4);
    this.flash('#ffd700');
  }

  flash(color: string) {
    this.flashT = 1;
    this.flashColor = color;
    this.dirty = true;
  }

  // ------------------------------------------------------------------

  update(dt: number, view: LcdView) {
    this.redrawAcc += dt;
    this.flashT = Math.max(0, this.flashT - dt * 2.2);
    this.rainbowFlash = Math.max(0, this.rainbowFlash - dt * 0.7);
    if (!view.spin && this.activeColor !== null && this.result === null) this.activeColor = null;
    this.shooting = this.shooting.filter((s) => view.time - s.t0 < 1.1);
    if (this.cutin && view.time - this.cutin.t0 > 1.35) this.cutin = null;
    const animating =
      !!view.spin ||
      !!view.jpc ||
      this.flashT > 0 ||
      view.feverActive ||
      this.result !== null ||
      this.reachAt >= 0 ||
      this.shooting.length > 0 ||
      this.cutin !== null ||
      view.time < this.meteorUntil + 0.5 ||
      this.rainbowFlash > 0 ||
      this.lampAt.some((a) => view.time - a < 0.7) ||
      view.time - this.jpAt < 0.8;
    const interval = animating ? this.minInterval : 1 / 12;
    if (!this.dirty && this.redrawAcc < interval) return;
    this.redrawAcc = 0;
    this.dirty = false;
    this.draw(view);
    this.texture.needsUpdate = true;
  }

  private reelState(i: number, view: LcdView): { p: number; speed: number } {
    const spin = view.spin;
    const a = this.anims[i];
    if (spin && a && spin.id === this.animSpin) {
      const st = animAt(a, spin.t);
      this.pos[i] = st.p;
      return st;
    }
    if (a && this.animSpin >= 0) {
      // 回転が終わったあとも少しだけバウンドを見せる
      return { p: this.pos[i], speed: 0 };
    }
    return { p: this.pos[i], speed: 0 };
  }

  private draw(view: LcdView) {
    const ctx = this.ctx;
    const t = view.time;
    ctx.save();
    this.drawBackground(ctx, view);
    if (view.jpc) this.drawJpc(ctx, view, view.jpc);
    else this.drawSlot(ctx, view);
    this.drawMeteorShower(ctx, t);
    this.drawShootingStars(ctx, t);
    this.drawCutin(ctx, t);
    // 虹のフラッシュ（プレミア）
    if (this.rainbowFlash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.rainbowFlash * 0.5;
      const rg = ctx.createLinearGradient(0, 0, W, H);
      for (let i = 0; i <= 6; i++) rg.addColorStop(i / 6, `hsl(${(i * 60 + t * 400) % 360},100%,60%)`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // フラッシュ
    if (this.flashT > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.flashT * 0.45;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // 外枠の光
    ctx.lineWidth = 8;
    const hue = (t * 60) % 360;
    ctx.strokeStyle = view.feverActive ? `hsl(${hue},95%,62%)` : 'rgba(120,170,255,0.55)';
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.restore();
  }

  private drawBackground(ctx: CanvasRenderingContext2D, view: LcdView) {
    const t = view.time;
    const kind = this.reachAt >= 0 ? this.reachKind : 'none';
    let c0 = '#0b0f33';
    let c1 = '#1d0f4a';
    if (view.feverActive) {
      c0 = '#3a0748';
      c1 = '#7a0a6b';
    }
    const pulse = 0.5 + 0.5 * Math.sin(t * (kind === 'nova' ? 14 : 9));
    if (kind === 'normal') {
      c0 = `hsl(350,80%,${12 + pulse * 10}%)`;
      c1 = '#2a0410';
    } else if (kind === 'comet') {
      c0 = '#020a2e';
      c1 = `hsl(220,80%,${14 + pulse * 6}%)`;
    } else if (kind === 'nova') {
      c0 = `hsl(${(t * 120) % 360},70%,${10 + pulse * 8}%)`;
      c1 = '#05010f';
    }
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (view.feverActive || kind === 'normal' || kind === 'nova') {
      // 放射状の光
      ctx.save();
      ctx.translate(W / 2, H * 0.55);
      ctx.rotate(t * (kind === 'nova' ? 2.2 : kind === 'normal' ? 1.4 : 0.5));
      ctx.globalAlpha = kind === 'nova' ? 0.3 : kind === 'normal' ? 0.22 : 0.16;
      for (let i = 0; i < 16; i++) {
        ctx.rotate(Math.PI / 8);
        ctx.fillStyle = kind === 'nova' ? `hsl(${(i * 45 + t * 200) % 360},100%,70%)` : i % 2 ? '#ffffff' : '#ffd0f5';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-60, -700);
        ctx.lineTo(60, -700);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    if (kind === 'nova') {
      // 超新星：まん中の星がだんだん大きく、明るくなる
      const age = t - this.reachAt;
      const grow = Math.min(1, age / 4.4);
      const r = 60 + grow * 200 + 12 * Math.sin(t * 20);
      const sg = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, r);
      sg.addColorStop(0, 'rgba(255,255,255,0.95)');
      sg.addColorStop(0.25, `hsla(${(t * 200) % 360},100%,75%,0.7)`);
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, W, H);
    }
    if (kind === 'comet') {
      // 斜めに流れる流れ星
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < 14; i++) {
        const sp = 700 + (i % 5) * 160;
        const u = ((t * sp) / 1400 + i * 0.137) % 1;
        const x = W + 200 - u * (W + 500) + (i * 97) % 300;
        const y = -80 + u * (H + 200) + ((i * 53) % 120) - 60;
        const len = 120 + (i % 4) * 50;
        const lg = ctx.createLinearGradient(x, y, x + len, y - len * 0.6);
        lg.addColorStop(0, 'rgba(255,255,255,0.95)');
        lg.addColorStop(1, 'rgba(120,190,255,0)');
        ctx.strokeStyle = lg;
        ctx.lineWidth = 2 + (i % 3);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + len, y - len * 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const s of this.stars) {
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + s.ph));
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.fillRect(s.x, s.y, s.r, s.r);
    }
    // スーパーノヴァの当たり：白くはじける
    const nb = t - this.novaBurst;
    if (nb >= 0 && nb < 1.2) {
      ctx.globalCompositeOperation = 'lighter';
      const rg = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, 100 + nb * 900);
      rg.addColorStop(0, `rgba(255,255,255,${1 - nb / 1.2})`);
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  private drawShootingStars(ctx: CanvasRenderingContext2D, t: number) {
    for (const s of this.shooting) {
      const u = (t - s.t0) / 0.75;
      if (u < 0 || u > 1.4) continue;
      const k = 0.8 + s.n * 0.25;
      const x0 = W + 120;
      const y0 = 30 + s.n * 30;
      const x1 = -160;
      const y1 = H - 60 - s.n * 40;
      const p = Math.min(1, u);
      const hx = x0 + (x1 - x0) * p;
      const hy = y0 + (y1 - y0) * p;
      const dx = x0 - x1;
      const dy = y0 - y1;
      const len = 380 * k;
      const L = Math.hypot(dx, dy);
      const tx = hx + (dx / L) * len;
      const ty = hy + (dy / L) * len;
      const fade = u > 1 ? 1 - (u - 1) / 0.4 : 1;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade;
      ctx.lineCap = 'round';
      for (const [w, col] of [
        [26 * k, 'rgba(255,110,220,0.5)'],
        [14 * k, 'rgba(120,200,255,0.8)'],
        [6 * k, 'rgba(255,255,255,1)'],
      ] as [number, string][]) {
        const lg = ctx.createLinearGradient(hx, hy, tx, ty);
        lg.addColorStop(0, col);
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.strokeStyle = lg;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 40 * k);
      hg.addColorStop(0, 'rgba(255,255,255,1)');
      hg.addColorStop(0.4, 'rgba(255,240,150,0.8)');
      hg.addColorStop(1, 'rgba(255,200,80,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(hx - 40 * k, hy - 40 * k, 80 * k, 80 * k);
      ctx.restore();
    }
  }

  private drawCutin(ctx: CanvasRenderingContext2D, t: number) {
    const c = this.cutin;
    if (!c) return;
    const age = t - c.t0;
    // 右から入って、止まって、左へ抜ける
    const inU = Math.min(1, age / 0.16);
    const outU = Math.max(0, (age - 1.1) / 0.2);
    const off = (1 - inU) * W * 1.2 - outU * W * 1.3;
    const cy = H * 0.52;
    const bh = 190;
    ctx.save();
    ctx.translate(off, 0);
    ctx.beginPath();
    ctx.moveTo(-40, cy - bh / 2 + 40);
    ctx.lineTo(W + 40, cy - bh / 2 - 40);
    ctx.lineTo(W + 40, cy + bh / 2 - 40);
    ctx.lineTo(-40, cy + bh / 2 + 40);
    ctx.closePath();
    let g: CanvasGradient;
    if (c.color === 'rainbow') {
      g = ctx.createLinearGradient(0, 0, W, 0);
      for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `hsl(${(i * 60 + t * 500) % 360},100%,55%)`);
    } else {
      const [a, b, d] = HOLD_RGB[c.color];
      g = ctx.createLinearGradient(0, cy - bh / 2, 0, cy + bh / 2);
      g.addColorStop(0, d);
      g.addColorStop(0.5, b);
      g.addColorStop(1, a);
    }
    ctx.fillStyle = g;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 20;
    ctx.fill();
    ctx.shadowBlur = 0;
    // 速さの線
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 9; i++) {
      const y = cy - bh / 2 + 20 + i * 20;
      const x = ((i * 173 + age * 2600) % (W + 400)) - 200;
      ctx.beginPath();
      ctx.moveTo(x, y + 20 - i * 2);
      ctx.lineTo(x + 180, y + 6 - i * 2);
      ctx.stroke();
    }
    const text = CUTIN_TEXT[c.color];
    const k = 1 + 0.06 * Math.sin(age * 30) * Math.max(0, 1 - age * 2);
    ctx.translate(W / 2, cy);
    ctx.rotate(-0.08);
    ctx.scale(k, k);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${c.color === 'gold' || c.color === 'rainbow' ? 118 : 124}px ${JA}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 18;
    ctx.strokeStyle = 'rgba(10,0,20,0.92)';
    ctx.strokeText(text, 0, 6);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = c.color === 'rainbow' ? '#ffffff' : HOLD_RGB[c.color][1];
    ctx.shadowBlur = 24;
    ctx.fillText(text, 0, 6);
    ctx.restore();
  }

  private drawMeteorShower(ctx: CanvasRenderingContext2D, t: number) {
    if (t > this.meteorUntil + 0.5 || t < this.meteorAt) return;
    const age = t - this.meteorAt;
    const fade = Math.min(1, age * 3) * Math.min(1, (this.meteorUntil + 0.5 - t) * 2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const sp = 0.9 + (i % 7) * 0.18;
      const u = (age * sp * 0.8 + i * 0.173) % 1;
      const x = ((i * 157) % (W + 300)) + 150 - u * 500;
      const y = -60 + u * (H + 120);
      const len = 70 + (i % 5) * 30;
      const lg = ctx.createLinearGradient(x, y, x + len * 0.7, y - len);
      lg.addColorStop(0, 'rgba(255,255,255,1)');
      lg.addColorStop(0.3, i % 3 ? 'rgba(140,210,255,0.6)' : 'rgba(255,150,230,0.6)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 3 + (i % 3) * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len * 0.7, y - len);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    // 題字
    if (age < 3.2) {
      const k = Math.min(1, age * 5) * (1 + 0.04 * Math.sin(age * 14));
      ctx.translate(W / 2, 64);
      ctx.scale(k, k);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `italic 900 64px ${NUM}`;
      ctx.lineWidth = 12;
      ctx.strokeStyle = 'rgba(5,10,40,0.9)';
      ctx.strokeText('METEOR SHOWER', 0, 0);
      const g = ctx.createLinearGradient(0, -30, 0, 30);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#7fd8ff');
      ctx.fillStyle = g;
      ctx.shadowColor = '#7fd8ff';
      ctx.shadowBlur = 22;
      ctx.fillText('METEOR SHOWER', 0, 0);
    }
    ctx.restore();
  }

  private drawSlot(ctx: CanvasRenderingContext2D, view: LcdView) {
    const t = view.time;
    // 上：JACKPOT の額
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 30px Orbitron, "Arial Black", sans-serif';
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText('JACKPOT', W / 2 - 205, 44);
    const jg = ctx.createLinearGradient(0, 18, 0, 70);
    jg.addColorStop(0, '#fff8d0');
    jg.addColorStop(0.5, '#ffcc33');
    jg.addColorStop(1, '#ff8a00');
    ctx.font = '900 54px Orbitron, "Arial Black", sans-serif';
    ctx.fillStyle = jg;
    ctx.shadowColor = 'rgba(255,170,0,0.9)';
    ctx.shadowBlur = 14;
    const jpAge = t - this.jpAt;
    const jpPop = jpAge >= 0 && jpAge < 0.6 ? 1 + 0.35 * (1 - jpAge / 0.6) : 1;
    ctx.save();
    ctx.translate(W / 2 + 90, 46);
    ctx.scale(jpPop, jpPop);
    ctx.translate(-(W / 2 + 90), -46);
    ctx.fillText(fmt(view.jpPool), W / 2 + 90, 46);
    ctx.restore();
    ctx.shadowBlur = 0;

    const reach = this.reachAt >= 0;
    const spinning = !!view.spin && view.spin.id === this.animSpin;
    for (let i = 0; i < 3; i++) {
      const x = REEL_X0 + i * (REEL_W + REEL_GAP);
      const st = this.reelState(i, view);
      const focus = reach && i === 1;
      // 枠
      ctx.save();
      const zoom = focus && this.reachKind !== 'normal' ? 1 + 0.04 * Math.sin(t * 10) : 1;
      ctx.translate(x + REEL_W / 2, REEL_Y + REEL_H / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-(x + REEL_W / 2), -(REEL_Y + REEL_H / 2));
      ctx.beginPath();
      ctx.roundRect(x, REEL_Y, REEL_W, REEL_H, 18);
      ctx.fillStyle = this.reelGrad;
      ctx.fill();
      ctx.save();
      ctx.clip();
      const base = Math.floor(st.p);
      const fr = st.p - base;
      const blur = Math.min(1, st.speed / 9);
      const cy = REEL_Y + REEL_H / 2;
      for (let k = -2; k <= 2; k++) {
        const idx = base + k;
        const sym = symbolAt(i, idx);
        const y = cy + (fr - k) * CELL;
        const sx = sym * SYMBOL_SIZE;
        const dx = x + (REEL_W - SYM_DRAW) / 2;
        const dy = y - SYM_DRAW / 2;
        let scale = 1;
        if (!spinning && this.winSyms && k === 0 && Math.abs(fr) < 0.01 && this.result?.win) {
          scale = 1 + 0.08 * Math.sin((t - this.result.t) * 12);
        }
        const s = SYM_DRAW * scale;
        const ox = x + REEL_W / 2 - s / 2;
        const oy = y - s / 2;
        if (blur < 0.98) {
          ctx.globalAlpha = 1 - blur;
          ctx.drawImage(this.atlas.sharp, sx, 0, SYMBOL_SIZE, SYMBOL_SIZE, ox, oy, s, s);
        }
        if (blur > 0.02) {
          ctx.globalAlpha = blur;
          ctx.drawImage(this.atlas.blurred, sx, 0, SYMBOL_SIZE, SYMBOL_SIZE, dx, dy - 8, SYM_DRAW, SYM_DRAW + 16);
        }
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = this.reelShade;
      ctx.fillRect(x, REEL_Y, REEL_W, REEL_H);
      ctx.restore();
      // 枠線
      ctx.lineWidth = focus ? 8 : 6;
      if (focus) {
        ctx.strokeStyle =
          this.reachKind === 'nova'
            ? `hsl(${(t * 400) % 360},100%,60%)`
            : this.reachKind === 'comet'
              ? `rgba(${120 + 100 * Math.sin(t * 16)},200,255,1)`
              : `rgba(255,${80 + 80 * Math.sin(t * 16)},90,1)`;
        ctx.shadowColor = ctx.strokeStyle;
        ctx.shadowBlur = 24;
      } else {
        const fg = ctx.createLinearGradient(0, REEL_Y, 0, REEL_Y + REEL_H);
        fg.addColorStop(0, '#ffe7a0');
        fg.addColorStop(0.5, '#c98a1a');
        fg.addColorStop(1, '#ffe7a0');
        ctx.strokeStyle = fg;
      }
      ctx.beginPath();
      ctx.roundRect(x, REEL_Y, REEL_W, REEL_H, 18);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();
    }
    // 当たりライン
    const ly = REEL_Y + REEL_H / 2;
    ctx.strokeStyle = this.result?.win ? `rgba(255,230,120,${0.6 + 0.4 * Math.sin(t * 14)})` : 'rgba(255,80,120,0.55)';
    ctx.lineWidth = this.result?.win ? 6 : 3;
    ctx.beginPath();
    ctx.moveTo(REEL_X0 - 14, ly);
    ctx.lineTo(W - REEL_X0 + 14, ly);
    ctx.stroke();

    // 保留ランプ（色つき）
    const hy = LAMP_Y;
    ctx.font = `800 26px ${JA}`;
    ctx.fillStyle = '#b9c6ff';
    ctx.textAlign = 'left';
    ctx.fillText('保留', REEL_X0, hy + 2);
    for (let k = 0; k < 4; k++) {
      const x = LAMP_X0 + k * LAMP_STEP;
      const col = view.holdColors[k];
      const age = t - this.lampAt[k];
      const pop = col && age >= 0 && age < 0.45 ? 1 + 0.7 * (1 - age / 0.45) ** 2 : 1;
      if (col && age >= 0 && age < 0.55) {
        ctx.strokeStyle = holdGlow(col, t);
        ctx.globalAlpha = 1 - age / 0.55;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(x, hy, 20 + age * 85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.arc(x, hy, 19 * pop, 0, Math.PI * 2);
      if (col) {
        ctx.fillStyle = holdGradient(ctx, col, x, hy, 20, t);
        ctx.shadowColor = holdGlow(col, t);
        ctx.shadowBlur = col === 'white' ? 10 : 22;
        ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = 'rgba(40,50,110,0.9)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(140,160,255,0.5)';
        ctx.stroke();
      }
    }
    // まん中下：いま回っている保留
    if (this.activeColor && spinning) {
      const ax = W / 2;
      const ay = hy - 2;
      const ch = t - this.activeChangeAt;
      const pop = ch >= 0 && ch < 0.6 ? 1 + 0.5 * (1 - ch / 0.6) : 1;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.scale(pop, pop);
      ctx.beginPath();
      ctx.arc(0, 0, 25, 0, Math.PI * 2);
      ctx.fillStyle = holdGradient(ctx, this.activeColor, 0, 0, 26, t);
      ctx.shadowColor = holdGlow(this.activeColor, t);
      ctx.shadowBlur = 30;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.stroke();
      ctx.restore();
      if (ch >= 0 && ch < 0.6) {
        ctx.strokeStyle = `rgba(255,255,255,${1 - ch / 0.6})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(ax, ay, 26 + ch * 90, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 右下：状態
    ctx.textAlign = 'right';
    let msg = '';
    let col = '#9fe8ff';
    if (view.feverActive) {
      msg = `FEVER  ${Math.ceil(view.feverLeft)}`;
      col = `hsl(${(t * 200) % 360},100%,70%)`;
      ctx.font = '900 40px Orbitron, "Arial Black", sans-serif';
    } else if (spinning) {
      msg = view.spin!.fast ? 'SPIN ▶▶' : 'SPIN';
      col = '#ffffff';
      ctx.font = '900 34px Orbitron, "Arial Black", sans-serif';
    } else {
      msg = Math.floor(t * 0.5) % 2 ? '光る輪に転がしこめ！' : '穴に入ると抽選スタート！';
      ctx.font = `800 28px ${JA}`;
    }
    ctx.fillStyle = col;
    ctx.fillText(msg, W - REEL_X0, hy + 2);

    // リーチの文字
    if (reach) {
      const age = t - this.reachAt;
      const s = Math.min(1, age * 5);
      const kind = this.reachKind;
      ctx.save();
      ctx.translate(W / 2, REEL_Y + REEL_H / 2);
      ctx.rotate(-0.08);
      ctx.scale(s * (1 + 0.05 * Math.sin(t * 12)), s);
      const text = kind === 'nova' ? 'SUPERNOVA' : kind === 'comet' ? 'COMET REACH' : 'REACH!';
      ctx.font = `italic 900 ${kind === 'nova' ? 104 : kind === 'comet' ? 80 : 84}px ${NUM}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 12;
      ctx.strokeStyle = 'rgba(30,0,20,0.85)';
      ctx.globalAlpha = 0.92;
      ctx.strokeText(text, 0, -110);
      const g = ctx.createLinearGradient(0, -160, 0, -60);
      if (kind === 'nova') {
        g.addColorStop(0, `hsl(${(t * 300) % 360},100%,80%)`);
        g.addColorStop(1, `hsl(${(t * 300 + 90) % 360},100%,55%)`);
      } else if (kind === 'comet') {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(1, '#4fb8ff');
      } else {
        g.addColorStop(0, '#fff');
        g.addColorStop(1, '#ff2d55');
      }
      ctx.fillStyle = g;
      ctx.shadowColor = kind === 'comet' ? '#7fd0ff' : kind === 'nova' ? '#ffffff' : '#ff2d55';
      ctx.shadowBlur = 18;
      ctx.fillText(text, 0, -110);
      if (kind === 'nova') {
        ctx.font = `italic 900 48px ${NUM}`;
        ctx.shadowBlur = 0;
        ctx.strokeText('REACH', 0, -40);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('REACH', 0, -40);
      }
      ctx.restore();
    }

    // 結果
    const res = this.result;
    if (res && res.win) {
      const age = t - res.t;
      if (age < (res.big ? 2.6 : 1.4)) {
        const pop = Math.min(1, age * 6);
        const k = 1 + 0.25 * (1 - pop) + 0.04 * Math.sin(age * 10);
        ctx.save();
        ctx.translate(W / 2, REEL_Y + REEL_H / 2);
        ctx.scale(k, k);
        ctx.textAlign = 'center';
        ctx.font = `italic 900 ${res.big ? 92 : 76}px Orbitron, "Arial Black", sans-serif`;
        ctx.lineWidth = 14;
        ctx.strokeStyle = 'rgba(20,0,30,0.9)';
        ctx.strokeText(res.text, 0, res.sub ? -30 : 0);
        ctx.fillStyle = res.color;
        ctx.shadowColor = res.color;
        ctx.shadowBlur = 26;
        ctx.fillText(res.text, 0, res.sub ? -30 : 0);
        if (res.sub) {
          ctx.font = '900 64px Orbitron, "Arial Black", sans-serif';
          ctx.strokeText(res.sub, 0, 56);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(res.sub, 0, 56);
        }
        ctx.restore();
      } else if (!view.spin) {
        this.result = null;
      }
    } else if (res && !res.win && t - res.t > 0.5) {
      this.result = null;
    }
  }

  private drawJpc(ctx: CanvasRenderingContext2D, view: LcdView, jpc: ActiveJpc) {
    const t = view.time;
    const n = JP_WHEEL.length;
    const cx = W / 2;
    const cy = 282;
    const R = 196;
    // タイトル
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 48px Orbitron, "Arial Black", sans-serif';
    const title = jpc.result.super ? 'SUPER JP CHANCE' : 'JP CHANCE';
    ctx.fillStyle = `hsl(${(t * 160) % 360},100%,72%)`;
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 18;
    ctx.fillText(title, cx, 44);
    ctx.shadowBlur = 0;
    // 盤
    const glow = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R * 1.25);
    glow.addColorStop(0, 'rgba(255,200,80,0.25)');
    glow.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
    const seg = (Math.PI * 2) / n;
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + (i - 0.5) * seg;
      const a1 = a0 + seg;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a1);
      ctx.closePath();
      const v = JP_WHEEL[i];
      if (v === 'JP') {
        const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
        g.addColorStop(0, '#fff3b0');
        g.addColorStop(1, `hsl(${(t * 220) % 360},100%,55%)`);
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = i % 2 ? '#3b1d8f' : '#8f1d4f';
      }
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd77a';
      ctx.stroke();
      const am = a0 + seg / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(am) * R * 0.7, cy + Math.sin(am) * R * 0.7);
      ctx.rotate(am + Math.PI / 2);
      ctx.font = v === 'JP' ? '900 34px Orbitron, "Arial Black", sans-serif' : '900 30px Orbitron, "Arial Black", sans-serif';
      ctx.fillStyle = v === 'JP' ? '#4a1500' : '#ffffff';
      ctx.fillText(String(v), 0, 0);
      ctx.restore();
    }
    // 中心
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.32, 0, Math.PI * 2);
    const cg = ctx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, R * 0.32);
    cg.addColorStop(0, '#fff7c2');
    cg.addColorStop(1, '#c77a00');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.font = '900 30px Orbitron, "Arial Black", sans-serif';
    ctx.fillStyle = '#3a1600';
    ctx.fillText('JP', cx, cy - 12);
    ctx.font = '900 22px Orbitron, "Arial Black", sans-serif';
    ctx.fillText(fmt(view.jpPool), cx, cy + 18);
    // 外周のランプ
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const on = (Math.floor(t * 14) + i) % 3 === 0;
      ctx.fillStyle = on ? '#fff6b0' : 'rgba(255,200,90,0.35)';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (R + 18), cy + Math.sin(a) * (R + 18), on ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // ボール
    if (this.jpcAnim) {
      const st = animAt(this.jpcAnim, jpc.t);
      const a = -Math.PI / 2 + st.p * seg;
      const br = R * 0.88;
      const bx = cx + Math.cos(a) * br;
      const by = cy + Math.sin(a) * br;
      const bg = ctx.createRadialGradient(bx - 4, by - 5, 1, bx, by, 15);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#9fb6ff');
      ctx.fillStyle = bg;
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(bx, by, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    // 結果
    if (jpc.paid) {
      const age = jpc.t - jpc.spin;
      const jp = jpc.result.value === 'JP';
      const k = Math.min(1, age * 5);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(k, k);
      ctx.font = `italic 900 ${jp ? 110 : 96}px Orbitron, "Arial Black", sans-serif`;
      ctx.lineWidth = 16;
      ctx.strokeStyle = 'rgba(20,0,30,0.9)';
      const text = jp ? 'JACKPOT!!' : `+${jpc.amount}`;
      ctx.strokeText(text, 0, 0);
      ctx.fillStyle = jp ? `hsl(${(t * 400) % 360},100%,65%)` : '#ffe066';
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 30;
      ctx.fillText(text, 0, 0);
      if (jp) {
        ctx.font = '900 64px Orbitron, "Arial Black", sans-serif';
        ctx.strokeText(fmt(jpc.amount), 0, 96);
        ctx.fillStyle = '#fff';
        ctx.fillText(fmt(jpc.amount), 0, 96);
      }
      ctx.restore();
    }
  }
}
