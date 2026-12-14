// スロットの図柄を Canvas に描く（画像ファイルなし）。
import { SYM, SYMBOL_COUNT } from '../core/slot.ts';

export const SYMBOL_SIZE = 200;

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, ro: number, ri: number, n = 5) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? ro : ri;
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function gold(ctx: CanvasRenderingContext2D, y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#fffbe0');
  g.addColorStop(0.35, '#ffd44a');
  g.addColorStop(0.7, '#f09a10');
  g.addColorStop(1, '#9a5200');
  return g;
}

function drawSeven(ctx: CanvasRenderingContext2D, s: number) {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.font = `italic 900 ${s * 0.86}px Orbitron, "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = s * 0.075;
  ctx.strokeStyle = gold(ctx, -s * 0.4, s * 0.4);
  ctx.strokeText('7', 0, s * 0.04);
  const g = ctx.createLinearGradient(0, -s * 0.4, 0, s * 0.4);
  g.addColorStop(0, '#ff9b9b');
  g.addColorStop(0.45, '#ff1a3c');
  g.addColorStop(1, '#8a0018');
  ctx.fillStyle = g;
  ctx.fillText('7', 0, s * 0.04);
  ctx.lineWidth = s * 0.012;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.strokeText('7', 0, s * 0.04);
  ctx.restore();
}

function drawStar(ctx: CanvasRenderingContext2D, s: number) {
  const c = s / 2;
  starPath(ctx, c, c * 1.04, s * 0.45, s * 0.19);
  const g = ctx.createRadialGradient(c * 0.9, c * 0.8, s * 0.02, c, c, s * 0.5);
  g.addColorStop(0, '#fffde8');
  g.addColorStop(0.4, '#ffd23f');
  g.addColorStop(1, '#ff8a00');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = s * 0.03;
  ctx.strokeStyle = '#a04a00';
  ctx.lineJoin = 'round';
  ctx.stroke();
  starPath(ctx, c, c * 1.04, s * 0.22, s * 0.09);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fill();
}

function drawCrown(ctx: CanvasRenderingContext2D, s: number) {
  const x0 = s * 0.12;
  const x1 = s * 0.88;
  const yb = s * 0.78;
  const yt = s * 0.3;
  ctx.beginPath();
  ctx.moveTo(x0, yb);
  ctx.lineTo(x0, yt + s * 0.1);
  ctx.lineTo(s * 0.32, s * 0.52);
  ctx.lineTo(s * 0.5, yt - s * 0.05);
  ctx.lineTo(s * 0.68, s * 0.52);
  ctx.lineTo(x1, yt + s * 0.1);
  ctx.lineTo(x1, yb);
  ctx.closePath();
  ctx.fillStyle = gold(ctx, yt, yb);
  ctx.fill();
  ctx.lineWidth = s * 0.025;
  ctx.strokeStyle = '#7a3c00';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // 帯
  ctx.fillStyle = gold(ctx, yb - s * 0.12, yb);
  ctx.fillRect(x0, yb - s * 0.12, x1 - x0, s * 0.12);
  ctx.strokeRect(x0, yb - s * 0.12, x1 - x0, s * 0.12);
  // 宝石
  const jewel = (x: number, y: number, r: number, c0: string, c1: string) => {
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  jewel(s * 0.5, yt - s * 0.07, s * 0.06, '#fff', '#ff2a6a');
  jewel(x0, yt + s * 0.08, s * 0.05, '#fff', '#29b6ff');
  jewel(x1, yt + s * 0.08, s * 0.05, '#fff', '#29b6ff');
  jewel(s * 0.5, yb - s * 0.06, s * 0.045, '#fff', '#2aff8a');
  jewel(s * 0.3, yb - s * 0.06, s * 0.035, '#fff', '#ff2a6a');
  jewel(s * 0.7, yb - s * 0.06, s * 0.035, '#fff', '#ff2a6a');
}

function drawBell(ctx: CanvasRenderingContext2D, s: number) {
  const c = s / 2;
  ctx.beginPath();
  ctx.moveTo(c, s * 0.14);
  ctx.bezierCurveTo(s * 0.78, s * 0.14, s * 0.7, s * 0.55, s * 0.88, s * 0.74);
  ctx.lineTo(s * 0.12, s * 0.74);
  ctx.bezierCurveTo(s * 0.3, s * 0.55, s * 0.22, s * 0.14, c, s * 0.14);
  ctx.closePath();
  const g = ctx.createLinearGradient(s * 0.15, 0, s * 0.85, 0);
  g.addColorStop(0, '#b86a00');
  g.addColorStop(0.3, '#ffe58a');
  g.addColorStop(0.6, '#ffc21a');
  g.addColorStop(1, '#a85a00');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = s * 0.025;
  ctx.strokeStyle = '#6e3a00';
  ctx.stroke();
  ctx.fillStyle = '#ffd34d';
  ctx.beginPath();
  ctx.ellipse(c, s * 0.74, s * 0.39, s * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, s * 0.83, s * 0.07, 0, Math.PI * 2);
  ctx.fillStyle = '#e08a00';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, s * 0.12, s * 0.05, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.ellipse(s * 0.38, s * 0.38, s * 0.04, s * 0.13, 0.25, 0, Math.PI * 2);
  ctx.fill();
}

function drawGem(ctx: CanvasRenderingContext2D, s: number) {
  const top = s * 0.24;
  const mid = s * 0.42;
  const bot = s * 0.86;
  const pts: [number, number][] = [
    [s * 0.3, top],
    [s * 0.7, top],
    [s * 0.9, mid],
    [s * 0.5, bot],
    [s * 0.1, mid],
  ];
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  const g = ctx.createLinearGradient(0, top, 0, bot);
  g.addColorStop(0, '#e8fdff');
  g.addColorStop(0.35, '#5fe0ff');
  g.addColorStop(1, '#0a47d6');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = s * 0.022;
  ctx.strokeStyle = '#0a2a80';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.lineWidth = s * 0.012;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(s * 0.1, mid);
  ctx.lineTo(s * 0.9, mid);
  ctx.moveTo(s * 0.3, top);
  ctx.lineTo(s * 0.4, mid);
  ctx.lineTo(s * 0.5, bot);
  ctx.lineTo(s * 0.6, mid);
  ctx.lineTo(s * 0.7, top);
  ctx.moveTo(s * 0.4, mid);
  ctx.lineTo(s * 0.5, top);
  ctx.lineTo(s * 0.6, mid);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.moveTo(s * 0.32, s * 0.27);
  ctx.lineTo(s * 0.42, s * 0.27);
  ctx.lineTo(s * 0.36, s * 0.38);
  ctx.closePath();
  ctx.fill();
}

function drawCherry(ctx: CanvasRenderingContext2D, s: number) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2f9a2a';
  ctx.lineWidth = s * 0.045;
  ctx.beginPath();
  ctx.moveTo(s * 0.33, s * 0.6);
  ctx.quadraticCurveTo(s * 0.4, s * 0.3, s * 0.62, s * 0.16);
  ctx.moveTo(s * 0.68, s * 0.66);
  ctx.quadraticCurveTo(s * 0.66, s * 0.35, s * 0.62, s * 0.16);
  ctx.stroke();
  ctx.fillStyle = '#4fd14a';
  ctx.beginPath();
  ctx.ellipse(s * 0.74, s * 0.18, s * 0.13, s * 0.06, -0.4, 0, Math.PI * 2);
  ctx.fill();
  const berry = (x: number, y: number, r: number) => {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffc2cc');
    g.addColorStop(0.35, '#ff2a4a');
    g.addColorStop(1, '#7a0016');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = s * 0.018;
    ctx.strokeStyle = '#5a0010';
    ctx.stroke();
  };
  berry(s * 0.3, s * 0.7, s * 0.17);
  berry(s * 0.68, s * 0.74, s * 0.17);
}

/** 流れ星（尾を引く星） */
function drawComet(ctx: CanvasRenderingContext2D, s: number) {
  const hx = s * 0.66;
  const hy = s * 0.36;
  // 尾
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(Math.atan2(s * 0.5, -s * 0.5));
  const len = s * 0.72;
  for (let k = 0; k < 3; k++) {
    const w = s * (0.17 - k * 0.045);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    const col = ['255,120,220', '120,200,255', '255,255,255'][k];
    g.addColorStop(0, `rgba(${col},0.95)`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -w);
    ctx.quadraticCurveTo(len * 0.6, -w * 0.4, len, 0);
    ctx.quadraticCurveTo(len * 0.6, w * 0.4, 0, w);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // 頭の星
  starPath(ctx, hx, hy, s * 0.24, s * 0.1);
  const g = ctx.createRadialGradient(hx - s * 0.04, hy - s * 0.05, s * 0.01, hx, hy, s * 0.26);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, '#fff07a');
  g.addColorStop(1, '#ff9a1a');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = s * 0.02;
  ctx.strokeStyle = '#a04a00';
  ctx.lineJoin = 'round';
  ctx.stroke();
  // きらめき
  ctx.fillStyle = '#ffffff';
  starPath(ctx, s * 0.22, s * 0.78, s * 0.05, s * 0.018);
  ctx.fill();
  starPath(ctx, s * 0.4, s * 0.86, s * 0.03, s * 0.012);
  ctx.fill();
}

const DRAW: Record<number, (ctx: CanvasRenderingContext2D, s: number) => void> = {
  [SYM.SEVEN]: drawSeven,
  [SYM.STAR]: drawStar,
  [SYM.CROWN]: drawCrown,
  [SYM.BELL]: drawBell,
  [SYM.GEM]: drawGem,
  [SYM.CHERRY]: drawCherry,
  [SYM.COMET]: drawComet,
};

/** 図柄を横に並べた画像（ふつう・ブレ）を作る */
export function buildSymbolAtlas(): { sharp: HTMLCanvasElement; blurred: HTMLCanvasElement } {
  const s = SYMBOL_SIZE;
  const sharp = document.createElement('canvas');
  sharp.width = s * SYMBOL_COUNT;
  sharp.height = s;
  const ctx = sharp.getContext('2d')!;
  for (let i = 0; i < SYMBOL_COUNT; i++) {
    ctx.save();
    ctx.translate(i * s, 0);
    // 影
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = s * 0.04;
    ctx.shadowOffsetY = s * 0.02;
    DRAW[i](ctx, s);
    ctx.restore();
  }
  const blurred = document.createElement('canvas');
  blurred.width = sharp.width;
  blurred.height = s;
  const b = blurred.getContext('2d')!;
  const n = 9;
  for (let k = 0; k < n; k++) {
    b.globalAlpha = 1 / (k * 0.6 + 1.6);
    b.drawImage(sharp, 0, ((k - (n - 1) / 2) * s) / 22);
  }
  b.globalAlpha = 1;
  return { sharp, blurred };
}

export const SYMBOL_NAMES = ['7', 'スター', '王冠', 'ベル', 'ダイヤ', 'チェリー', '流れ星'];
