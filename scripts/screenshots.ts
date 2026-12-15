// 画面の確認用スクリーンショット。スマホ（390px）と PC（1280px）で撮り、コンソールのエラーも集める。
//   node scripts/screenshots.ts [出力フォルダ] [--prod] [--only=phone|pc] [--quick]
// --prod を付けると dist/ を vite preview で開く（先に npm run build）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer, preview } from 'vite';

const args = process.argv.slice(2);
const outDir = resolve(args.find((a) => !a.startsWith('--')) ?? 'shots');
const prod = args.includes('--prod');
const quick = args.includes('--quick');
const only = args.find((a) => a.startsWith('--only='))?.slice(7);
mkdirSync(outDir, { recursive: true });

const server = prod ? await preview({ preview: { port: 4174, host: '127.0.0.1' } }) : await createServer({ server: { port: 5199, host: '127.0.0.1' } });
if (!prod) await (server as Awaited<ReturnType<typeof createServer>>).listen();
const base = prod ? 'http://127.0.0.1:4174/' : 'http://127.0.0.1:5199/';
const url = `${base}?debug`;

const gpuArgs = ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
let browser: Browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: gpuArgs });
} catch {
  browser = await chromium.launch({ args: gpuArgs });
}

interface Device {
  name: string;
  width: number;
  height: number;
  dpr: number;
  mobile: boolean;
}
const devices: Device[] = [
  { name: 'phone', width: 390, height: 844, dpr: 2, mobile: true },
  { name: 'pc', width: 1280, height: 800, dpr: 1, mobile: false },
].filter((d) => !only || d.name === only);

/** ?debug で出てくる入口（必要なところだけ） */
interface Dbg {
  game: {
    spin: { t: number; stopped: boolean[] } | null;
    holdQueue: unknown[];
    incoming: unknown[];
    jpc: { t: number } | null;
    stats: { jackpots: number };
    debug: { bingoCell: number | null };
  };
  machine: { onDeck: number };
  hole: () => void;
  near: () => void;
  fall: (n?: number) => void;
  spin: (o: string, plan?: Record<string, unknown>) => void;
  jpc: (p: number, s: boolean) => void;
  bingo: (cell?: number) => void;
  bingoMask: (m: number) => void;
  ball: () => void;
  meteor: () => void;
}

const report: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function shot(page: Page, dev: Device, name: string) {
  const file = resolve(outDir, `${dev.name}-${name}.png`);
  await page.screenshot({ path: file });
  report.push(`  shot ${file}`);
}

for (const dev of devices) {
  const ctx = await browser.newContext({
    viewport: { width: dev.width, height: dev.height },
    deviceScaleFactor: dev.dpr,
    isMobile: dev.mobile,
    hasTouch: dev.mobile,
    userAgent: dev.mobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      : undefined,
  });
  const page = await ctx.newPage();
  const logs: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForSelector('#btn-start:not(.hidden)', { timeout: 90000 });
  report.push(`${dev.name}: ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const gl = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2');
    const ext = c?.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(c!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  });
  report.push(`  gpu: ${gl}`);
  await sleep(1500);
  await shot(page, dev, '1-title');

  await page.click('#btn-start', { force: true });
  await sleep(2600);
  await shot(page, dev, '2-play');

  // 押しっぱなしで左右に動かす
  const cx = dev.width / 2;
  const cy = dev.height * 0.55;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 0; i < 40; i++) {
    await page.mouse.move(cx + Math.sin(i / 6) * dev.width * 0.35, cy);
    await sleep(100);
  }
  await page.mouse.up();
  await shot(page, dev, '3-firing');

  if (!quick) {
    // いま回っているスロットが終わるまで待ち、保留を空にしてから演出を出す
    const calm = async () => {
      await page.waitForFunction(() => !(window as unknown as { __medal: Dbg }).__medal.game.spin, null, { timeout: 30000 });
      await page.evaluate(() => {
        const g = (window as unknown as { __medal: Dbg }).__medal.game;
        g.holdQueue.length = 0;
        g.incoming.length = 0;
      });
    };
    // スロットが t 秒まで回ったら（もう終わっていたら、すぐ）
    const atSpin = (t: number) =>
      page.waitForFunction((tt) => ((window as unknown as { __medal: Dbg }).__medal.game.spin?.t ?? 99) >= tt, t, { timeout: 30000 });

    // 穴に入った瞬間 → 星が液晶へ飛ぶ → 保留がともる。それから「おしい！」
    await calm();
    await page.evaluate(() => (window as unknown as { __medal: Dbg }).__medal.hole());
    await sleep(80);
    await shot(page, dev, '3b-in');
    await sleep(130);
    await shot(page, dev, '3c-star');
    await sleep(900);
    await page.evaluate(() => (window as unknown as { __medal: Dbg }).__medal.near());
    await sleep(120);
    await shot(page, dev, '3d-near');

    // 上段：プッシャーが手前に出ているときに撃つと上段に乗る（ふちとねらいの輪が金色）
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.waitForFunction(() => (window as unknown as { __medal: Dbg }).__medal.machine.onDeck > 0.9, null, { timeout: 30000 });
    await sleep(300);
    await shot(page, dev, '3e-deck');
    await page.mouse.up();
    // 星なだれ：上段から続けて落ちる → 落ちた枚数の半分が下段に降る
    await page.evaluate(async () => {
      for (let i = 0; i < 18; i++) {
        (window as unknown as { __medal: Dbg }).__medal.fall(1);
        await new Promise((r) => setTimeout(r, 50));
      }
    });
    await shot(page, dev, '3f-avalanche');
    await sleep(1000);
    await shot(page, dev, '3g-star-rain');

    // 保留変化・流れ星 → スーパーノヴァリーチ＋大きな星 → 金のカットイン → フィーバー
    await calm();
    await page.evaluate(() =>
      (window as unknown as { __medal: Dbg }).__medal.spin('fever', {
        reach: 'nova',
        firstColor: 'white',
        color: 'red',
        stars: 2,
        gimmick: true,
        cutin: 'gold',
        flash: false,
      }),
    );
    await atSpin(0.62);
    await shot(page, dev, '4a-holdchange-star');
    await atSpin(2.5);
    await shot(page, dev, '4b-nova-gimmick');
    await atSpin(4.45);
    await shot(page, dev, '4c-cutin');
    await atSpin(6.1);
    await shot(page, dev, '4d-fever');
    await sleep(2500);
    await shot(page, dev, '5-fever');

    // コメットリーチ → 流星群
    await calm();
    await page.evaluate(() => (window as unknown as { __medal: Dbg }).__medal.spin('meteor', { reach: 'comet', cutin: 'blue', stars: 1 }));
    await atSpin(2.6);
    await shot(page, dev, '6a-comet');
    // 中のリールが止まって約2秒後（流れ星が降っているところ）
    await atSpin(5.9);
    await shot(page, dev, '6b-meteor');

    // スタービンゴ：1列そろう
    await page.evaluate(() => {
      const m = (window as unknown as { __medal: Dbg }).__medal;
      m.bingoMask(0b000011011);
      m.bingo(2);
    });
    await sleep(700);
    await shot(page, dev, '7-bingo');

    // ボールの門
    await page.evaluate(() => (window as unknown as { __medal: Dbg }).__medal.ball());
    await sleep(900);
    await shot(page, dev, '8a-portal');
    await sleep(800);
    await shot(page, dev, '8b-ball-land');

    // JPチャンス → ジャックポット（ほかのスロットが回っていると後回しになるので、空にしてから）
    await calm();
    const before = await page.evaluate(() => {
      const m = (window as unknown as { __medal: Dbg }).__medal;
      m.jpc(0, true);
      return m.game.stats.jackpots;
    });
    await page.waitForFunction(() => ((window as unknown as { __medal: Dbg }).__medal.game.jpc?.t ?? 0) >= 3, null, { timeout: 30000 });
    await shot(page, dev, '9a-jpc');
    await page.waitForFunction((n) => (window as unknown as { __medal: Dbg }).__medal.game.stats.jackpots > n, before, { timeout: 30000 });
    await sleep(900);
    await shot(page, dev, '9b-jackpot');
    await sleep(5000);
  }
  await page.click('#btn-menu');
  await sleep(400);
  await shot(page, dev, 'm1-menu');
  await page.click('.tab[data-tab="stats"]');
  await sleep(200);
  await shot(page, dev, 'm2-stats');
  await page.click('#btn-close');

  const fps = await page.evaluate(async () => {
    return await new Promise<number>((res) => {
      let n = 0;
      const t0 = performance.now();
      const f = () => {
        n++;
        if (performance.now() - t0 < 2000) requestAnimationFrame(f);
        else res((n * 1000) / (performance.now() - t0));
      };
      requestAnimationFrame(f);
    });
  });
  report.push(`  fps (headless): ${fps.toFixed(1)}`);
  report.push(`  console: ${logs.length ? '\n    ' + logs.join('\n    ') : 'エラーなし'}`);
  await ctx.close();
}

await browser.close();
await (server as { close: () => Promise<void> }).close?.();
if ('httpServer' in server && server.httpServer) (server.httpServer as { close: () => void }).close();
const text = report.join('\n');
writeFileSync(resolve(outDir, 'report.txt'), text);
console.log(text);
process.exit(0);
