// 液晶スロットの抽選とリールの止め方。
// 先に「役」を抽選し、そのあと役に合うようにリールの止まる位置を決める（実機と同じ考え方）。
import {
  FAKE_REACH,
  JP_WEIGHTS,
  JP_WEIGHTS_SUPER,
  JP_WHEEL,
  REACH_WEIGHTS,
  type JpPocket,
  type OddsRow,
  type Outcome,
} from './balance.ts';
import { pick, randInt, type Rng } from './rng.ts';

/** 図柄 */
export const SYM = {
  SEVEN: 0,
  STAR: 1,
  CROWN: 2,
  BELL: 3,
  GEM: 4,
  CHERRY: 5,
  COMET: 6,
} as const;
export const SYMBOL_COUNT = 7;

export const OUTCOME_SYMBOL: Record<Exclude<Outcome, 'lose'>, number> = {
  cherry: SYM.CHERRY,
  bell: SYM.BELL,
  gem: SYM.GEM,
  ball: SYM.STAR,
  meteor: SYM.COMET,
  fever: SYM.SEVEN,
  jpc: SYM.CROWN,
};

/** リールの並び（左・中・右） */
export const STRIPS: readonly (readonly number[])[] = [
  [0, 5, 3, 6, 4, 1, 5, 3, 2, 6, 4, 5, 3, 0, 6, 1, 4, 5],
  [5, 3, 0, 6, 4, 5, 1, 3, 6, 2, 5, 4, 3, 6, 0, 5, 1, 4],
  [3, 6, 5, 4, 0, 3, 6, 1, 5, 4, 2, 6, 3, 5, 0, 4, 1, 6],
];

/** リーチの種類：ノーマル ＜ コメット（流れ星） ＜ スーパーノヴァ（超新星） */
export type ReachKind = 'none' | 'normal' | 'comet' | 'nova';

export interface SpinResult {
  outcome: Outcome;
  /** 各リールの中央に止まる位置（STRIPS の添字）。[左, 中, 右] */
  stops: [number, number, number];
  reach: ReachKind;
  /** そろった（リーチになった）図柄。なければ -1 */
  symbol: number;
}

export interface SpinTiming {
  /** 各リールが止まる時刻（秒）。止まる順は 左 → 右 → 中 */
  stopAt: [number, number, number];
  /** 結果表示を含めた全体の長さ */
  end: number;
}

export function isBigOutcome(o: Outcome): boolean {
  return o === 'ball' || o === 'meteor' || o === 'fever' || o === 'jpc';
}

/** 役の強さ：0 ハズレ, 1 チェリー・ベル, 2 ダイヤ, 3 ボール・流れ星, 4 フィーバー・王冠 */
export function outcomeTier(o: Outcome): number {
  switch (o) {
    case 'lose':
      return 0;
    case 'cherry':
    case 'bell':
      return 1;
    case 'gem':
      return 2;
    case 'ball':
    case 'meteor':
      return 3;
    default:
      return 4;
  }
}

/** 重みの表から1つ選ぶ（添字を返す） */
export function pickWeighted(rng: Rng, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) total += w;
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    if (r < weights[i]) return i;
    r -= weights[i];
  }
  return weights.length - 1;
}

const REACH_KINDS: readonly ReachKind[] = ['normal', 'comet', 'nova'];
function drawReach(rng: Rng, tier: number): ReachKind {
  return REACH_KINDS[pickWeighted(rng, REACH_WEIGHTS[tier])];
}

export function drawOutcome(rng: Rng, table: readonly OddsRow[]): Outcome {
  let r = rng();
  for (const row of table) {
    if (r < row.p) return row.outcome;
    r -= row.p;
  }
  return 'lose';
}

function indicesOf(reel: number, sym: number): number[] {
  const out: number[] = [];
  STRIPS[reel].forEach((s, i) => {
    if (s === sym) out.push(i);
  });
  return out;
}

export function symbolAt(reel: number, index: number): number {
  const strip = STRIPS[reel];
  const n = strip.length;
  return strip[((index % n) + n) % n];
}

/** forced を渡すとその役にする（デバッグ・テスト用） */
export function makeSpin(rng: Rng, table: readonly OddsRow[], forced?: Outcome): SpinResult {
  const outcome = forced ?? drawOutcome(rng, table);
  if (outcome !== 'lose') {
    const s = OUTCOME_SYMBOL[outcome];
    const stops: [number, number, number] = [pick(rng, indicesOf(0, s)), pick(rng, indicesOf(1, s)), pick(rng, indicesOf(2, s))];
    return { outcome, stops, reach: drawReach(rng, outcomeTier(outcome)), symbol: s };
  }
  if (rng() < FAKE_REACH) {
    // リーチハズレ：左右はそろい、中は1コマずれる
    const reach = drawReach(rng, 0);
    const hot = reach !== 'normal' ? 0.75 : 0.45;
    const s = rng() < hot ? pick(rng, [SYM.SEVEN, SYM.CROWN, SYM.STAR, SYM.COMET]) : pick(rng, [SYM.BELL, SYM.GEM, SYM.CHERRY]);
    const L = pick(rng, indicesOf(0, s));
    const R = pick(rng, indicesOf(2, s));
    const strip = STRIPS[1];
    const near: number[] = [];
    for (let j = 0; j < strip.length; j++) {
      if (strip[j] !== s && (symbolAt(1, j - 1) === s || symbolAt(1, j + 1) === s)) near.push(j);
    }
    const M = near.length ? pick(rng, near) : pick(rng, strip.map((v, j) => (v !== s ? j : -1)).filter((j) => j >= 0));
    return { outcome: 'lose', stops: [L, M, R], reach, symbol: s };
  }
  // ふつうのハズレ：左右がそろわない
  let L = 0;
  let R = 0;
  do {
    L = randInt(rng, STRIPS[0].length);
    R = randInt(rng, STRIPS[2].length);
  } while (STRIPS[0][L] === STRIPS[2][R]);
  const M = randInt(rng, STRIPS[1].length);
  return { outcome: 'lose', stops: [L, M, R], reach: 'none', symbol: -1 };
}

/** リーチが始まってから中のリールが止まるまで（秒） */
export const REACH_TIME: Record<Exclude<ReachKind, 'none'>, number> = { normal: 1.6, comet: 2.9, nova: 4.6 };

export function spinTiming(result: SpinResult, fast: boolean): SpinTiming {
  const k = fast ? 0.6 : 1;
  const L = 0.8 * k;
  const R = 1.15 * k;
  let M: number;
  if (result.reach === 'none') M = 1.5 * k;
  else M = R + REACH_TIME[result.reach];
  const show = result.outcome === 'lose' ? 0.35 * k : isBigOutcome(result.outcome) ? 2.4 : 1.0;
  return { stopAt: [L, M, R], end: M + show };
}

/** 中央の図柄 [左, 中, 右] */
export function centerSymbols(r: SpinResult): [number, number, number] {
  return [STRIPS[0][r.stops[0]], STRIPS[1][r.stops[1]], STRIPS[2][r.stops[2]]];
}

// ---------------------------------------------------------------------
// JPチャンス（ルーレット）

export interface JpcResult {
  pocket: number;
  value: JpPocket;
  super: boolean;
}

export function drawJpc(rng: Rng, superChance: boolean, forcedPocket?: number): JpcResult {
  if (forcedPocket !== undefined && forcedPocket >= 0 && forcedPocket < JP_WHEEL.length) {
    return { pocket: forcedPocket, value: JP_WHEEL[forcedPocket], super: superChance };
  }
  const w = superChance ? JP_WEIGHTS_SUPER : JP_WEIGHTS;
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < JP_WHEEL.length; i++) {
    if (r < w[i]) return { pocket: i, value: JP_WHEEL[i], super: superChance };
    r -= w[i];
  }
  const last = JP_WHEEL.length - 1;
  return { pocket: last, value: JP_WHEEL[last], super: superChance };
}

export const JPC_SPIN = 6.2;
export const JPC_SHOW = 2.6;
export const JPC_SHOW_JP = 7;
