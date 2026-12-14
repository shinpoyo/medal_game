import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  // shinpoyo.com/medal_game/ のようなサブフォルダでも動くように相対パスにする
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    // 物理エンジン（wasm を JS に埋め込んだもの）が大きいので警告の上限を上げる
    chunkSizeWarningLimit: 5000,
  },
  server: {
    host: true,
  },
});
