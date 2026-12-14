// スタービンゴ（3×3）の列のそろい方と、引き方を確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BINGO_FULL, BINGO_LINES, completedLines, drawBingo, litCount, reachCells } from '../src/core/bingo.ts';
import { makeRng } from '../src/core/rng.ts';

const mask = (...cells: number[]) => cells.reduce((m, c) => m | (1 << c), 0);

test('列は縦・横・ななめの8本', () => {
  assert.equal(BINGO_LINES.length, 8);
  assert.deepEqual(completedLines(0), []);
  assert.deepEqual(completedLines(BINGO_FULL), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(completedLines(mask(0, 1, 2)), [0]);
  assert.deepEqual(completedLines(mask(2, 4, 6)), [7]);
});

test('リーチ（あと1つ）のマスがわかる', () => {
  assert.deepEqual(reachCells(mask(0, 1)), [2]);
  assert.deepEqual(reachCells(mask(0, 4)), [8]);
  // 0 と 8 → まん中の 4 でななめがそろう
  assert.deepEqual(reachCells(mask(0, 8)), [4]);
  assert.deepEqual(reachCells(0), []);
});

test('光っているマスを引いても何も変わらない', () => {
  const m = mask(3);
  const d = drawBingo(m, makeRng(1), 3);
  assert.equal(d.hit, false);
  assert.equal(d.after, m);
  assert.deepEqual(d.lines, []);
  assert.equal(d.full, false);
});

test('新しくそろった列だけを返す（前からそろっていた列は数えない）', () => {
  const before = mask(0, 1, 2, 3, 4);
  const d = drawBingo(before, makeRng(1), 5);
  assert.deepEqual(d.lines, [1]);
  const d2 = drawBingo(mask(0, 1, 2, 3, 5, 6, 7, 8), makeRng(1), 4);
  assert.deepEqual(d2.lines, [1, 4, 6, 7]);
  assert.ok(d2.full);
});

test('全部そろうまでの回数は、平均で約25回', () => {
  const rng = makeRng(9);
  let total = 0;
  const boards = 3000;
  for (let b = 0; b < boards; b++) {
    let m = 0;
    let n = 0;
    while (m !== BINGO_FULL) {
      const d = drawBingo(m, rng);
      assert.ok(d.cell >= 0 && d.cell < 9);
      m = d.after;
      n++;
    }
    total += n;
  }
  const avg = total / boards;
  // 9 × (1 + 1/2 + … + 1/9) ≒ 25.5
  assert.ok(avg > 24 && avg < 27, String(avg));
  assert.equal(litCount(BINGO_FULL), 9);
  assert.equal(litCount(mask(1, 5)), 2);
});
