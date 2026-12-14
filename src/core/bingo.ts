// スタービンゴ：3×3 の星。スターホールに入るたびに、どこか1つが光る。
// 縦・横・ななめの1列がそろうと払い出し、9つ全部そろうと流星群。
//   0 1 2
//   3 4 5
//   6 7 8
import { randInt, type Rng } from './rng.ts';

export const BINGO_CELLS = 9;
export const BINGO_FULL = (1 << BINGO_CELLS) - 1;
export const BINGO_LINES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export interface BingoDraw {
  /** 選ばれたマス */
  cell: number;
  /** 新しく光った（もう光っていたマスなら false） */
  hit: boolean;
  /** 新しくそろった列（BINGO_LINES の添字） */
  lines: number[];
  /** 9つ全部そろった */
  full: boolean;
  /** 引く前と、引いたあとの光り方 */
  before: number;
  after: number;
}

const lit = (mask: number, c: number) => (mask & (1 << c)) !== 0;

/** そろっている列 */
export function completedLines(mask: number): number[] {
  const out: number[] = [];
  BINGO_LINES.forEach((l, i) => {
    if (l.every((c) => lit(mask, c))) out.push(i);
  });
  return out;
}

/** あと1つでそろう列の、足りないマス（重なりなし） */
export function reachCells(mask: number): number[] {
  const out = new Set<number>();
  for (const l of BINGO_LINES) {
    const off = l.filter((c) => !lit(mask, c));
    if (off.length === 1) out.add(off[0]);
  }
  return [...out].sort((a, b) => a - b);
}

/** 1回引く。forced を渡すとそのマス（デバッグ・テスト用） */
export function drawBingo(mask: number, rng: Rng, forced?: number): BingoDraw {
  const before = mask & BINGO_FULL;
  const cell = forced !== undefined && forced >= 0 && forced < BINGO_CELLS ? forced : randInt(rng, BINGO_CELLS);
  const hit = !lit(before, cell);
  const after = before | (1 << cell);
  const had = new Set(completedLines(before));
  const lines = completedLines(after).filter((i) => !had.has(i));
  return { cell, hit, lines, full: after === BINGO_FULL, before, after };
}

/** 光っている数 */
export function litCount(mask: number): number {
  let n = 0;
  for (let c = 0; c < BINGO_CELLS; c++) if (lit(mask, c)) n++;
  return n;
}
