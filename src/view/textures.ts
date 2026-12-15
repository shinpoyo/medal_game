// 画像ファイルを使わず、Canvas で描いて作るテクスチャ。
import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** 箱ぼかし（3回でガウスぼかしに近い） */
function blur(h: Float32Array, w: number, hh: number, r: number, passes = 3) {
  const tmp = new Float32Array(h.length);
  for (let p = 0; p < passes; p++) {
    // 横
    for (let y = 0; y < hh; y++) {
      let acc = 0;
      const row = y * w;
      for (let x = -r; x <= r; x++) acc += h[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc / (2 * r + 1);
        acc += h[row + Math.min(w - 1, x + r + 1)] - h[row + Math.max(0, x - r)];
      }
    }
    // 縦
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(hh - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < hh; y++) {
        h[y * w + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(hh - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
}

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, ro: number, ri: number, n = 5, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? ro : ri;
    const a = rot + (i * Math.PI) / n;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** 高さ（白=高い）を描いた Canvas から、法線マップと陰影用の色マップを作る */
function heightToMaps(c: HTMLCanvasElement, strength: number, blurR: number) {
  const w = c.width;
  const hgt = c.height;
  const ctx = c.getContext('2d')!;
  const src = ctx.getImageData(0, 0, w, hgt).data;
  const h = new Float32Array(w * hgt);
  for (let i = 0; i < w * hgt; i++) h[i] = src[i * 4] / 255;
  blur(h, w, hgt, blurR);
  const [nc, nctx] = canvas(w, hgt);
  const [ac, actx] = canvas(w, hgt);
  const nimg = nctx.createImageData(w, hgt);
  const aimg = actx.createImageData(w, hgt);
  const at = (x: number, y: number) => h[Math.min(hgt - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const dx = at(x + 1, y) - at(x - 1, y);
      const dy = at(x, y + 1) - at(x, y - 1);
      let nx = -dx * strength;
      let ny = dy * strength; // Canvas は下向きが +y、テクスチャは上向きが +v
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * w + x) * 4;
      nimg.data[i] = (nx * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      nimg.data[i + 3] = 255;
      // くぼみを少し暗く（にせの環境遮蔽）
      const v = h[y * w + x];
      const ao = 0.62 + 0.38 * Math.min(1, v * 1.25);
      aimg.data[i] = aimg.data[i + 1] = aimg.data[i + 2] = ao * 255;
      aimg.data[i + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  actx.putImageData(aimg, 0, 0);
  const normal = tex(nc, false);
  const ao = tex(ac, true);
  return { normal, ao };
}

/** メダルの刻印（星と文字） */
export function coinMaps(size = 512) {
  const [c, ctx] = canvas(size, size);
  const R = size / 2;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  // ふち
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(R, R, R * 0.995, 0, Math.PI * 2);
  ctx.fill();
  // 内側のくぼみ
  ctx.fillStyle = '#4a4a4a';
  ctx.beginPath();
  ctx.arc(R, R, R * 0.84, 0, Math.PI * 2);
  ctx.fill();
  // 内側の細い輪
  ctx.strokeStyle = '#9a9a9a';
  ctx.lineWidth = R * 0.025;
  ctx.beginPath();
  ctx.arc(R, R, R * 0.6, 0, Math.PI * 2);
  ctx.stroke();
  // 星（2段で面取りしたように）
  ctx.fillStyle = '#b8b8b8';
  starPath(ctx, R, R, R * 0.5, R * 0.21);
  ctx.fill();
  ctx.fillStyle = '#f2f2f2';
  starPath(ctx, R, R, R * 0.4, R * 0.17);
  ctx.fill();
  // 文字（上に STARDUST、下に小さな星）
  ctx.fillStyle = '#d8d8d8';
  ctx.font = `900 ${Math.round(R * 0.15)}px Orbitron, "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = 'STARDUST';
  const span = 1.55;
  for (let i = 0; i < text.length; i++) {
    const a = -Math.PI / 2 - span / 2 + (span * (i + 0.5)) / text.length;
    ctx.save();
    ctx.translate(R + Math.cos(a) * R * 0.72, R + Math.sin(a) * R * 0.72);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(text[i], 0, 0);
    ctx.restore();
  }
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + (i - 2) * 0.32;
    ctx.fillStyle = '#d0d0d0';
    starPath(ctx, R + Math.cos(a) * R * 0.72, R + Math.sin(a) * R * 0.72, R * 0.06, R * 0.025);
    ctx.fill();
  }
  return heightToMaps(c, size / 70, Math.max(1, Math.round(size / 256)));
}

/** 台の床：深い青に星座の線 */
export function fieldTexture(size = 1024) {
  const [c, ctx] = canvas(size, size);
  const [ec, ectx] = canvas(size, size);
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#0c0f2e');
  g.addColorStop(0.55, '#141747');
  g.addColorStop(1, '#251457');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);
  // 細かい六角の模様
  ctx.strokeStyle = 'rgba(120,150,255,0.07)';
  ctx.lineWidth = 1;
  const hs = size / 28;
  for (let row = 0; row < 40; row++) {
    for (let col = 0; col < 34; col++) {
      const cx = col * hs * 1.5;
      const cy = row * hs * Math.sqrt(3) + (col % 2 ? (hs * Math.sqrt(3)) / 2 : 0);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const x = cx + Math.cos(a) * hs * 0.95;
        const y = cy + Math.sin(a) * hs * 0.95;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  // 星座
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const both = (fn: (k: CanvasRenderingContext2D) => void) => {
    fn(ctx);
    fn(ectx);
  };
  for (let k = 0; k < 9; k++) {
    const cx = rnd() * size;
    const cy = rnd() * size * 0.85;
    const pts: [number, number][] = [];
    const n = 4 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) pts.push([cx + (rnd() - 0.5) * size * 0.3, cy + (rnd() - 0.5) * size * 0.25]);
    both((k2) => {
      k2.strokeStyle = 'rgba(110,220,255,0.35)';
      k2.lineWidth = size / 512;
      k2.beginPath();
      pts.forEach(([x, y], i) => (i ? k2.lineTo(x, y) : k2.moveTo(x, y)));
      k2.stroke();
      for (const [x, y] of pts) {
        const r = size / 300 + rnd() * (size / 200);
        const gg = k2.createRadialGradient(x, y, 0, x, y, r * 3);
        gg.addColorStop(0, 'rgba(220,245,255,0.95)');
        gg.addColorStop(1, 'rgba(120,200,255,0)');
        k2.fillStyle = gg;
        k2.beginPath();
        k2.arc(x, y, r * 3, 0, Math.PI * 2);
        k2.fill();
      }
    });
  }
  // 小さな星くず
  for (let i = 0; i < 260; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.fillStyle = `rgba(200,220,255,${0.15 + rnd() * 0.4})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  // 手前：落とし口へ向かう矢印
  both((k2) => {
    k2.fillStyle = 'rgba(255,200,90,0.55)';
    for (let i = 0; i < 5; i++) {
      const y = size * (0.79 + i * 0.04);
      for (const x of [size * 0.18, size * 0.5, size * 0.82]) {
        k2.beginPath();
        k2.moveTo(x - size * 0.035, y);
        k2.lineTo(x, y + size * 0.022);
        k2.lineTo(x + size * 0.035, y);
        k2.lineTo(x + size * 0.035, y + size * 0.008);
        k2.lineTo(x, y + size * 0.03);
        k2.lineTo(x - size * 0.035, y + size * 0.008);
        k2.closePath();
        k2.globalAlpha = 0.25 + i * 0.17;
        k2.fill();
      }
    }
    k2.globalAlpha = 1;
  });
  const map = tex(c);
  const emissive = tex(ec);
  return { map, emissive };
}

/** プッシャー上面：ヘアライン仕上げの金属 */
export function brushedTexture(size = 512, tint = '#c9d3e6') {
  const [c, ctx] = canvas(size, size);
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1400; i++) {
    const y = Math.random() * size;
    const a = Math.random() * 0.12;
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    ctx.fillRect(0, y, size, 1 + Math.random() * 1.5);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** プッシャーの上面：磨いた金属。矢印は手前（メダルが落ちる方）を向く */
export function pusherTopTexture(w = 1024, h = 1024) {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#8a9bc0');
  g.addColorStop(1, '#d9e2f2');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const y = Math.random() * h;
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${Math.random() * 0.14})` : `rgba(20,30,60,${Math.random() * 0.1})`;
    ctx.fillRect(0, y, w, 1 + Math.random());
  }
  // 手前へ向かう矢印
  ctx.strokeStyle = 'rgba(40,60,130,0.35)';
  ctx.lineWidth = w * 0.012;
  ctx.lineJoin = 'round';
  for (let col = -2; col <= 2; col++) {
    for (let i = 0; i < 2; i++) {
      const x = w / 2 + col * w * 0.19;
      const y = h * (0.78 + i * 0.06);
      ctx.beginPath();
      ctx.moveTo(x - w * 0.04, y - h * 0.018);
      ctx.lineTo(x, y + h * 0.018);
      ctx.lineTo(x + w * 0.04, y - h * 0.018);
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(30,45,100,0.4)';
  ctx.font = `900 ${h * 0.05}px Orbitron, "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STARDUST  PUSHER', w / 2, h * 0.6);
  return tex(c);
}

/** プッシャーの正面：深い藍色に、まん中の穴から広がる光の筋と星 */
export function pusherFaceTexture(w = 1024, h = 196) {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#2b2f86');
  g.addColorStop(0.5, '#161a52');
  g.addColorStop(1, '#0b0d30');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  for (let i = 0; i < 40; i++) {
    ctx.rotate(Math.PI / 20);
    ctx.fillStyle = i % 2 ? 'rgba(150,110,255,0.10)' : 'rgba(90,200,255,0.07)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-w * 0.03, -w);
    ctx.lineTo(w * 0.03, -w);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  const halo = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.26);
  halo.addColorStop(0, 'rgba(150,90,255,0.55)');
  halo.addColorStop(1, 'rgba(150,90,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.5})`;
    ctx.beginPath();
    ctx.arc(Math.random() * w, Math.random() * h, 0.6 + Math.random() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  return tex(c);
}

/** 穴の中：奥へ流れていく光の輪（縦にくり返す） */
export function tunnelTexture(w = 64, h = 256) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#05020f';
  ctx.fillRect(0, 0, w, h);
  for (const [y, s] of [
    [0.12, 0.9],
    [0.45, 0.6],
    [0.78, 1],
  ]) {
    const g = ctx.createLinearGradient(0, h * (y - 0.1), 0, h * (y + 0.1));
    g.addColorStop(0, 'rgba(150,120,255,0)');
    g.addColorStop(0.5, `rgba(205,185,255,${0.8 * s})`);
    g.addColorStop(1, 'rgba(150,120,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, h * (y - 0.1), w, h * 0.2);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 穴へ向かう床の光の道（上が穴の側。縦にくり返す山形の矢印） */
export function laneTexture(w = 128, h = 256) {
  const [c, ctx] = canvas(w, h);
  ctx.lineWidth = w * 0.11;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffff';
  for (let i = 0; i < 2; i++) {
    const y = h * (0.25 + i * 0.5);
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(w * 0.2, y + h * 0.07);
    ctx.lineTo(w * 0.5, y - h * 0.07);
    ctx.lineTo(w * 0.8, y + h * 0.07);
    ctx.stroke();
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** レールの底の光：先へ流れる点線（縦にくり返す） */
export function railTexture(w = 32, h = 128) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = 'rgb(70,70,70)';
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.15)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 奥の壁の飾り（今はビンゴの盤を使う。予備） */
export function backPanelTexture(w = 1024, h = 512) {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1a0f45');
  g.addColorStop(1, '#090b24');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 放射状の光
  ctx.save();
  ctx.translate(w / 2, h * 0.95);
  for (let i = 0; i < 24; i++) {
    ctx.rotate(Math.PI / 24);
    ctx.fillStyle = i % 2 ? 'rgba(90,60,200,0.18)' : 'rgba(40,140,255,0.1)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-w * 0.06, -h * 1.4);
    ctx.lineTo(w * 0.06, -h * 1.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = 1 + Math.random() * 2.5;
    ctx.fillStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.6})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return tex(c);
}

/** 看板の文字の、横とたての比 */
export const LOGO_ASPECT = 6.4;

/** 看板の文字 */
export function logoTexture(w = 2048) {
  const h = Math.round(w / LOGO_ASPECT);
  const [c, ctx] = canvas(w, h);
  ctx.clearRect(0, 0, w, h);
  const title = 'STARDUST PUSHER';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fs = h * 0.56;
  const font = (s: number) => `900 ${s}px Orbitron, "Arial Black", sans-serif`;
  ctx.font = font(fs);
  const tw = ctx.measureText(title).width;
  if (tw > w * 0.84) fs *= (w * 0.84) / tw;
  ctx.font = font(fs);
  const y = h * 0.5;
  // 外側の光
  ctx.shadowColor = 'rgba(255,90,220,0.95)';
  ctx.shadowBlur = h * 0.12;
  ctx.lineWidth = h * 0.05;
  ctx.strokeStyle = '#ff6ad5';
  ctx.strokeText(title, w / 2, y);
  ctx.shadowBlur = h * 0.05;
  const g = ctx.createLinearGradient(0, y - fs * 0.5, 0, y + fs * 0.5);
  g.addColorStop(0, '#fff8d8');
  g.addColorStop(0.45, '#ffd36b');
  g.addColorStop(1, '#ff9a2e');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(255,200,80,0.9)';
  ctx.fillText(title, w / 2, y);
  return tex(c);
}

/** ぼんやり光る丸（粒子・ボケ用） */
export function glowTexture(size = 128) {
  const [c, ctx] = canvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return tex(c);
}

/** 十字に光るきらめき */
export function sparkleTexture(size = 128) {
  const [c, ctx] = canvas(size, size);
  const m = size / 2;
  const g = ctx.createRadialGradient(m, m, 0, m, m, m * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  for (const [w, h] of [
    [size, size * 0.05],
    [size * 0.05, size],
  ]) {
    const gg = ctx.createRadialGradient(m, m, 0, m, m, m);
    gg.addColorStop(0, 'rgba(255,255,255,1)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(m - w / 2, m - h / 2, w, h);
  }
  return tex(c);
}

/** 文字だけの看板（START など） */
export function labelTexture(text: string, color: string, glow: string, w = 512, h = 128) {
  const [c, ctx] = canvas(w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = h * 0.62;
  ctx.font = `900 ${size}px Orbitron, "Arial Black", sans-serif`;
  const tw = ctx.measureText(text).width;
  if (tw > w * 0.9) {
    size *= (w * 0.9) / tw;
    ctx.font = `900 ${size}px Orbitron, "Arial Black", sans-serif`;
  }
  ctx.shadowColor = glow;
  ctx.shadowBlur = h * 0.18;
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h * 0.54);
  ctx.shadowBlur = h * 0.05;
  ctx.fillText(text, w / 2, h * 0.54);
  return tex(c);
}

/** うずまき（スターホールの底・ボールの出てくる穴） */
export function swirlTexture(size = 256, arms = 4) {
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const m = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - m) / m;
      const dy = (y - m) / m;
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.atan2(dy, dx);
      const i = (y * size + x) * 4;
      if (r > 1) {
        img.data[i + 3] = 0;
        continue;
      }
      // 腕のある渦。中心ほど明るい
      const arm = 0.5 + 0.5 * Math.cos(arms * a + r * 9);
      const core = Math.exp(-r * 3.2);
      const edge = Math.max(0, 1 - r) ** 0.6;
      const v = Math.min(1, (arm * 0.65 + 0.15) * edge + core * 0.9);
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(v * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(c);
}

/** 光の柱（下に行くほど消える縦のグラデーション） */
export function beamTexture(w = 64, h = 256) {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 横は中ほどが明るい
  const g2 = ctx.createLinearGradient(0, 0, w, 0);
  g2.addColorStop(0, 'rgba(0,0,0,0.9)');
  g2.addColorStop(0.5, 'rgba(0,0,0,0)');
  g2.addColorStop(1, 'rgba(0,0,0,0.9)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);
  return tex(c);
}

/** 輪（衝撃波） */
export function ringTexture(size = 256) {
  const [c, ctx] = canvas(size, size);
  const m = size / 2;
  const g = ctx.createRadialGradient(m, m, m * 0.55, m, m, m);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return tex(c);
}
