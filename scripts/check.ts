// ブラウザでの動作確認（書き出したもの = 本番と同じものを使う）。先に npm run build。
//   node scripts/check.ts [出力フォルダ]
// 1. スマホ（タッチ）：押しっぱなし＋左右になぞると発射され、ねらいが動く
// 2. 再読み込みしても、メダルの枚数と台の上のメダルが続きから
// 3. 横向きのスマホ・PC でも表示がくずれない
// 4. サービスワーカーとマニフェストが読める・コンソールにエラーがない
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { preview } from 'vite';

const outDir = resolve(process.argv[2] ?? 'shots');
mkdirSync(outDir, { recursive: true });
const server = await preview({ preview: { port: 4175, host: '127.0.0.1' } });
const base = 'http://127.0.0.1:4175/';

const gpuArgs = ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--enable-unsafe-swiftshader'];
let browser: Browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: gpuArgs });
} catch {
  browser = await chromium.launch({ args: gpuArgs });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? '✔' : '✖'} ${msg}`);
  if (!cond) failed++;
};

type Medal = {
  game: { credits: number; aim: number; stats: { launched: number }; trigger: boolean; bingo: number };
  physics: { latest: Float32Array | null; mode: string };
  bingoMask: (m: number) => void;
};

async function open(ctx: BrowserContext, logs: string[]): Promise<Page> {
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(`${base}?debug`);
  await page.waitForSelector('#btn-start:not(.hidden)', { timeout: 90000 });
  return page;
}

const read = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __medal: Medal }).__medal;
    const s = m.physics.latest;
    return {
      credits: m.game.credits,
      aim: m.game.aim,
      launched: m.game.stats.launched,
      coins: s ? s[5] : -1,
      mode: m.physics.mode,
    };
  });

// ---------------------------------------------------------------------------
// 1・2：スマホ
{
  const logs: string[] = [];
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await open(ctx, logs);
  await page.tap('#btn-start', { force: true });
  await sleep(2000);
  const before = await read(page);
  ok(before.mode === 'worker', `物理は Web Worker で動いている（${before.mode}）`);

  // タッチで押しっぱなし → 左右になぞる
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }],
    });
  await touch('touchStart', 60, 600);
  await sleep(300);
  const left = await read(page);
  for (let i = 0; i <= 20; i++) {
    await touch('touchMove', 60 + (270 * i) / 20, 600);
    await sleep(50);
  }
  await sleep(1200);
  const right = await read(page);
  await touch('touchEnd', 330, 600);
  await sleep(600);
  const after = await read(page);
  ok(left.aim < -0.6, `左を押すと左をねらう（aim ${left.aim.toFixed(2)}）`);
  ok(right.aim > 0.6, `右へなぞると右をねらう（aim ${right.aim.toFixed(2)}）`);
  ok(after.launched - before.launched >= 6, `押しっぱなしで発射された（${after.launched - before.launched} 枚）`);
  await sleep(1500);
  const settled = await read(page);
  ok(settled.launched === after.launched, '指を離すと発射が止まる');

  // 再読み込みして続きから（スタービンゴの盤も）
  await page.evaluate(() => (window as unknown as { __medal: Medal }).__medal.bingoMask(0b101000101));
  await sleep(3000); // 2.5秒ごとの保存を待つ
  const saved = await read(page);
  const page2 = await open(ctx, logs);
  await sleep(500);
  const loaded = await read(page2);
  await page.close();
  ok(Math.abs(loaded.credits - saved.credits) <= 3, `メダルの枚数が続きから（${saved.credits} → ${loaded.credits}）`);
  ok(Math.abs(loaded.coins - saved.coins) <= 12, `台の上のメダルも続きから（${saved.coins} → ${loaded.coins}）`);
  const bingo = await page2.evaluate(() => (window as unknown as { __medal: Medal }).__medal.game.bingo);
  ok(bingo === 0b101000101, `スタービンゴの盤も続きから（${bingo.toString(2)}）`);
  const welcome = await page2.textContent('#loading-text');
  ok(!!welcome && welcome.includes('おかえり'), `タイトルに「おかえりなさい」（${welcome}）`);
  const key = await page2.evaluate(() => Object.keys(localStorage));
  ok(key.length > 0 && key.every((k) => k.startsWith('medal_game.')), `localStorage のキーは medal_game. で始まる（${key.join(', ')}）`);
  await page2.screenshot({ path: resolve(outDir, 'check-phone-reload.png') });
  ok(logs.length === 0, `スマホ：コンソールにエラーなし${logs.length ? '\n    ' + logs.join('\n    ') : ''}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 3：横向きのスマホと PC
for (const v of [
  { name: 'phone-landscape', width: 844, height: 390, dpr: 2, mobile: true },
  { name: 'pc', width: 1280, height: 800, dpr: 1, mobile: false },
]) {
  const logs: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.dpr, isMobile: v.mobile, hasTouch: v.mobile });
  const page = await open(ctx, logs);
  await sleep(800);
  const startBox = await page.evaluate(() => {
    const r = document.querySelector('#btn-start')!.getBoundingClientRect();
    const l = document.querySelector('#title-links')!.getBoundingClientRect();
    return { top: r.top, bottom: Math.max(r.bottom, l.bottom) };
  });
  ok(startBox.top >= 0 && startBox.bottom <= v.height, `${v.name}：タイトルのボタンが画面に収まっている`);
  await page.screenshot({ path: resolve(outDir, `check-${v.name}-title.png`) });
  await page.click('#btn-start', { force: true });
  await sleep(2500);
  // HUD どうしが重ならない・画面からはみ出さない
  const boxes = await page.evaluate(() =>
    ['#hud-top', '#hud-bottom', '#btn-auto', '.credit', '#btn-menu'].map((s) => {
      const r = document.querySelector(s)!.getBoundingClientRect();
      return { s, l: r.left, t: r.top, r: r.right, b: r.bottom };
    }),
  );
  const inside = boxes.every((b) => b.l >= 0 && b.t >= 0 && b.r <= v.width + 0.5 && b.b <= v.height + 0.5);
  ok(inside, `${v.name}：HUD が画面に収まっている`);
  const top = boxes[0];
  const bottom = boxes[1];
  ok(top.b < bottom.t, `${v.name}：上と下の HUD が重ならない`);
  await page.screenshot({ path: resolve(outDir, `check-${v.name}.png`) });
  if (v.name === 'pc') {
    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      return !!reg;
    });
    ok(sw, 'サービスワーカーが登録された');
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel=manifest]')?.getAttribute('href');
      if (!href) return null;
      const r = await fetch(href);
      return r.ok ? ((await r.json()) as { name: string; icons: unknown[] }) : null;
    });
    ok(!!manifest && manifest.name === 'ほしくずプッシャー' && manifest.icons.length >= 3, 'マニフェストが読める');
  }
  ok(logs.length === 0, `${v.name}：コンソールにエラーなし${logs.length ? '\n    ' + logs.join('\n    ') : ''}`);
  await ctx.close();
}

await browser.close();
server.httpServer.close();
console.log(failed ? `\n✖ ${failed} 件うまくいかなかった` : '\n✔ すべてOK');
process.exit(failed ? 1 : 0);
