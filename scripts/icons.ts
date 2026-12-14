// public/icon.svg から PNG のアイコン（180・192・512）を作る。
//   node scripts/icons.ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const svg = readFileSync(resolve('public/icon.svg'), 'utf8');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
} catch {
  browser = await chromium.launch();
}
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<html><body style="margin:0;background:#04050d">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: resolve(`public/icon-${size}.png`), clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
  console.log(`public/icon-${size}.png`);
}
await browser.close();
