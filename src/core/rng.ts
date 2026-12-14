// 小さくて速い乱数（sfc32）。テストでは種を固定して同じ結果を再現する。
export type Rng = () => number;

export function makeRng(seed?: number): Rng {
  let a: number;
  let b: number;
  let c: number;
  let d: number;
  if (seed === undefined) {
    const s = new Uint32Array(4);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(s);
    else for (let i = 0; i < 4; i++) s[i] = (Math.random() * 2 ** 32) >>> 0;
    [a, b, c, d] = [s[0], s[1], s[2], s[3]];
  } else {
    a = 0x9e3779b9;
    b = 0x243f6a88;
    c = 0xb7e15162;
    d = seed >>> 0;
  }
  const next = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

export function pick<T>(rng: Rng, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function randInt(rng: Rng, n: number): number {
  return Math.floor(rng() * n) % n;
}
