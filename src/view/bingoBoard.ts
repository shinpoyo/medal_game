// スタービンゴの盤（台の奥の壁に貼る、光る板）。Canvas に描いて、動きのあるときだけ描き直す。
import * as THREE from 'three';
import { BINGO } from '../core/balance.ts';
import { BACKWALL_BOTTOM, FIELD } from '../core/config.ts';
import { BINGO_CELLS, BINGO_LINES, completedLines, litCount, reachCells, type BingoDraw } from '../core/bingo.ts';

/** 盤の板の上の端の高さ（液晶のすぐ下） */
export const BINGO_PANEL_TOP = 13;

const W = 1024;
/** 板のたて横の比に合わせる */
const H = Math.round((W * (BINGO_PANEL_TOP - BACKWALL_BOTTOM)) / (FIELD.halfW * 2));
// 盤の位置（壁の下のほうはメダルにかくれるので、上に寄せる）
const CELL = 80;
const GAP = 9;
const GRID = CELL * 3 + GAP * 2;
const GX = (W - GRID) / 2;
const GY = 34;

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, ro: number, ri: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? ro : ri;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** ルーレットが回ってから止まるまで（秒） */
export const BINGO_ROLL = 0.65;

const cellCenter = (c: number) => ({
  x: GX + (c % 3) * (CELL + GAP) + CELL / 2,
  y: GY + Math.floor(c / 3) * (CELL + GAP) + CELL / 2,
});

export class BingoBoard {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshBasicMaterial;
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;
  /** 表示中の光り方 */
  private mask = 0;
  private time = 0;
  private acc = 1;
  private dirty = true;
  /** マスごとの「光った瞬間」「はずれ」の演出の残り時間 */
  private pop = new Float32Array(BINGO_CELLS);
  private miss = new Float32Array(BINGO_CELLS);
  private lineFx: { line: number; t: number }[] = [];
  private bingoText = 0;
  private fullT = 0;
  /** 回っているルーレット */
  private roll: { d: BingoDraw; pay: number; t: number; path: number[] } | null = null;
  /** ルーレットが止まったとき（音や文字はここで出す） */
  onLand: (d: BingoDraw, pay: number) => void = () => {};

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.bg = this.makeBackground();
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: true });
    this.material.color.setScalar(1.1);
    this.draw();
  }

  /** セーブから戻したとき */
  setMask(mask: number) {
    this.mask = mask;
    this.dirty = true;
  }

  /** ビンゴを1回引いた：盤の上をルーレットが走って、d.cell で止まる */
  onDraw(d: BingoDraw, pay = 0) {
    if (this.roll) this.land(); // 前のがまだ回っていたら、すぐ止める
    // 走る道すじ：ばらばらのマスを通って、最後に d.cell
    const path: number[] = [];
    let prev = -1;
    for (let i = 0; i < 9; i++) {
      let c = Math.floor(Math.random() * 9);
      if (c === prev || c === d.cell) c = (c + 4) % 9;
      path.push(c);
      prev = c;
    }
    path.push(d.cell);
    this.roll = { d, pay, t: 0, path };
    this.dirty = true;
  }

  get rolling(): boolean {
    return this.roll !== null;
  }

  private land() {
    const r = this.roll;
    if (!r) return;
    this.roll = null;
    const d = r.d;
    if (this.fullT > 0) this.fullT = 0; // 全部そろいの演出中に次が来たら、すぐ新しい盤へ
    if (d.hit) this.pop[d.cell] = 1;
    else this.miss[d.cell] = 1;
    for (const l of d.lines) this.lineFx.push({ line: l, t: 0 });
    if (d.lines.length) this.bingoText = 1;
    this.mask = d.after;
    if (d.full) this.fullT = 3.2;
    this.dirty = true;
    this.onLand(d, r.pay);
  }

  /** いまリーチになっているマスがあるか */
  get reaching(): boolean {
    return reachCells(this.mask).length > 0;
  }

  update(dt: number) {
    this.time += dt;
    this.acc += dt;
    let anim = false;
    if (this.roll) {
      this.roll.t += dt;
      anim = true;
      if (this.roll.t >= BINGO_ROLL) this.land();
    }
    for (let c = 0; c < BINGO_CELLS; c++) {
      if (this.pop[c] > 0) {
        this.pop[c] = Math.max(0, this.pop[c] - dt * 1.6);
        anim = true;
      }
      if (this.miss[c] > 0) {
        this.miss[c] = Math.max(0, this.miss[c] - dt * 2.2);
        anim = true;
      }
    }
    for (const f of this.lineFx) f.t += dt;
    this.lineFx = this.lineFx.filter((f) => f.t < 1.2);
    if (this.lineFx.length) anim = true;
    if (this.bingoText > 0) {
      this.bingoText = Math.max(0, this.bingoText - dt * 0.55);
      anim = true;
    }
    if (this.fullT > 0) {
      this.fullT = Math.max(0, this.fullT - dt);
      if (this.fullT === 0) this.mask = 0;
      anim = true;
    }
    // リーチのマスの点滅は、ゆっくり描き直す
    const interval = anim ? 1 / 30 : this.reaching ? 1 / 12 : 1;
    if (!this.dirty && this.acc < interval) return;
    this.acc = 0;
    this.dirty = false;
    this.draw();
  }

  private makeBackground(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a0f45');
    g.addColorStop(1, '#070920');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, GY + GRID / 2);
    for (let i = 0; i < 32; i++) {
      ctx.rotate(Math.PI / 16);
      ctx.fillStyle = i % 2 ? 'rgba(90,60,200,0.16)' : 'rgba(40,140,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-W * 0.05, -H * 1.3);
      ctx.lineTo(W * 0.05, -H * 1.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.6})`;
      ctx.beginPath();
      ctx.arc(Math.random() * W, Math.random() * H, 0.8 + Math.random() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 盤の枠
    ctx.save();
    ctx.shadowColor = 'rgba(255,190,60,0.8)';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 7;
    const fg = ctx.createLinearGradient(0, GY, 0, GY + GRID);
    fg.addColorStop(0, '#fff0b0');
    fg.addColorStop(0.5, '#c98a1a');
    fg.addColorStop(1, '#ffe7a0');
    ctx.strokeStyle = fg;
    ctx.beginPath();
    ctx.roundRect(GX - 18, GY - 18, GRID + 36, GRID + 36, 26);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(6,8,30,0.72)';
    ctx.beginPath();
    ctx.roundRect(GX - 15, GY - 15, GRID + 30, GRID + 30, 24);
    ctx.fill();
    // 左右の文字
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 64px Orbitron, "Arial Black", sans-serif';
    const tg = ctx.createLinearGradient(0, GY + 20, 0, GY + 170);
    tg.addColorStop(0, '#fff8d8');
    tg.addColorStop(1, '#ffb02e');
    ctx.shadowColor = 'rgba(255,170,40,0.9)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = tg;
    ctx.fillText('STAR', 168, GY + 60);
    ctx.fillText('BINGO', 168, GY + 130);
    ctx.shadowBlur = 0;
    ctx.font = '800 30px "Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif';
    ctx.fillStyle = '#bfe9ff';
    ctx.fillText(`1列そろうと +${BINGO.linePay}`, W - 168, GY + 46);
    ctx.fillStyle = '#ffd9f4';
    ctx.fillText('ぜんぶで', W - 168, GY + 112);
    ctx.font = 'italic 900 34px Orbitron, "Arial Black", sans-serif';
    ctx.fillStyle = '#ffe27a';
    ctx.shadowColor = 'rgba(255,120,220,0.9)';
    ctx.shadowBlur = 12;
    ctx.fillText('METEOR', W - 168, GY + 156);
    ctx.fillText('SHOWER', W - 168, GY + 196);
    ctx.shadowBlur = 0;
    return c;
  }

  private draw() {
    const ctx = this.ctx;
    const t = this.time;
    ctx.drawImage(this.bg, 0, 0);
    const mask = this.mask;
    const lines = new Set(completedLines(mask));
    const reach = new Set(reachCells(mask));
    const full = this.fullT > 0;

    // そろった列の光の帯
    ctx.save();
    ctx.lineCap = 'round';
    for (const li of lines) {
      const l = BINGO_LINES[li];
      const a = cellCenter(l[0]);
      const b = cellCenter(l[2]);
      ctx.strokeStyle = full ? `hsla(${(t * 300 + li * 40) % 360},100%,65%,0.75)` : 'rgba(255,200,70,0.55)';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // 新しくそろった列：光が走る
    for (const f of this.lineFx) {
      const l = BINGO_LINES[f.line];
      const a = cellCenter(l[0]);
      const b = cellCenter(l[2]);
      const u = Math.min(1, f.t / 0.45);
      ctx.strokeStyle = `rgba(255,255,255,${1 - Math.max(0, f.t - 0.45) / 0.75})`;
      ctx.lineWidth = 14;
      ctx.shadowColor = '#fff3a0';
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.restore();

    // マス
    for (let c = 0; c < BINGO_CELLS; c++) {
      const { x, y } = cellCenter(c);
      const on = (mask & (1 << c)) !== 0;
      const pop = this.pop[c];
      const k = 1 + pop * pop * 0.7;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(k, k);
      // マスの丸い台
      ctx.fillStyle = on ? 'rgba(255,190,60,0.16)' : 'rgba(40,60,140,0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, CELL * 0.48, 0, Math.PI * 2);
      ctx.fill();
      if (on) {
        const g = ctx.createRadialGradient(-6, -10, 2, 0, 0, CELL * 0.45);
        if (full) {
          const h = (t * 240 + c * 40) % 360;
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.5, `hsl(${h},100%,70%)`);
          g.addColorStop(1, `hsl(${(h + 60) % 360},100%,45%)`);
        } else {
          g.addColorStop(0, '#fffef0');
          g.addColorStop(0.45, '#ffd84a');
          g.addColorStop(1, '#ff8a00');
        }
        ctx.shadowColor = full ? '#ffffff' : '#ffb300';
        ctx.shadowBlur = 26 + pop * 30;
        ctx.fillStyle = g;
        starPath(ctx, 0, 3, CELL * 0.44, CELL * 0.19);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(120,50,0,0.8)';
        ctx.stroke();
      } else {
        const blink = reach.has(c) ? 0.5 + 0.5 * Math.sin(t * 9) : 0;
        starPath(ctx, 0, 3, CELL * 0.4, CELL * 0.17);
        ctx.fillStyle = blink > 0 ? `rgba(120,230,255,${0.15 + blink * 0.5})` : 'rgba(70,90,190,0.4)';
        ctx.fill();
        ctx.lineWidth = blink > 0 ? 5 : 3;
        ctx.strokeStyle = blink > 0 ? `rgba(190,250,255,${0.5 + blink * 0.5})` : 'rgba(140,160,255,0.55)';
        if (blink > 0) {
          ctx.shadowColor = '#7ff0ff';
          ctx.shadowBlur = 18 * blink;
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      // 光った瞬間の白いきらめき
      if (pop > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(255,255,255,${pop * 0.8})`;
        starPath(ctx, 0, 3, CELL * 0.5 * (2 - pop), CELL * 0.12);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      // もう光っていたマス：小さく × を出す
      const miss = this.miss[c];
      if (miss > 0) {
        ctx.strokeStyle = `rgba(255,120,140,${miss})`;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(-18, -18);
        ctx.lineTo(18, 18);
        ctx.moveTo(18, -18);
        ctx.lineTo(-18, 18);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ルーレット：走っているマスを光の輪で囲む（だんだん遅くなる）
    const r = this.roll;
    if (r) {
      const u = Math.min(1, r.t / BINGO_ROLL);
      const idx = Math.min(r.path.length - 1, Math.floor((1 - (1 - u) * (1 - u)) * r.path.length));
      const { x, y } = cellCenter(r.path[idx]);
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 9;
      ctx.shadowColor = '#7ff0ff';
      ctx.shadowBlur = 30;
      ctx.beginPath();
      ctx.arc(x, y, CELL * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(120,220,255,0.35)';
      ctx.fill();
      ctx.restore();
    }

    // 光っている数。ルーレットが回っている間は CHANCE!（盤の下はメダルにかくれるので、ここに出す）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (r) {
      ctx.font = 'italic 900 44px Orbitron, "Arial Black", sans-serif';
      ctx.fillStyle = `rgba(190,250,255,${0.7 + 0.3 * Math.sin(t * 30)})`;
      ctx.shadowColor = '#7ff0ff';
      ctx.shadowBlur = 16;
      ctx.fillText('CHANCE!', 168, GY + 198);
      ctx.shadowBlur = 0;
    } else {
      ctx.font = '900 30px Orbitron, "Arial Black", sans-serif';
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText(`${litCount(mask)} / 9`, 168, GY + 194);
    }

    // BINGO! の文字
    const bt = this.bingoText;
    if (bt > 0 || full) {
      const age = 1 - bt;
      const s = full ? 1 + 0.06 * Math.sin(t * 14) : Math.min(1, age * 6) * (1 + 0.04 * Math.sin(t * 16));
      ctx.save();
      ctx.translate(W / 2, GY + GRID / 2);
      ctx.rotate(-0.12);
      ctx.scale(s, s);
      ctx.font = `italic 900 ${full ? 118 : 132}px Orbitron, "Arial Black", sans-serif`;
      ctx.lineWidth = 16;
      ctx.strokeStyle = 'rgba(30,0,40,0.9)';
      const text = full ? 'COMPLETE!' : 'BINGO!';
      ctx.globalAlpha = full ? 1 : Math.min(1, bt * 3);
      ctx.strokeText(text, 0, 0);
      const g = ctx.createLinearGradient(0, -60, 0, 60);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, full ? `hsl(${(t * 300) % 360},100%,65%)` : '#ffd23f');
      g.addColorStop(1, full ? `hsl(${(t * 300 + 120) % 360},100%,55%)` : '#ff7a00');
      ctx.fillStyle = g;
      ctx.shadowColor = '#ffcc33';
      ctx.shadowBlur = 30;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    this.texture.needsUpdate = true;
  }
}
