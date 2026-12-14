// スロットの抽選と図柄の並びが、決めた確率・ルールどおりかを確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JP_WHEEL, ODDS_FEVER, ODDS_NORMAL, type Outcome } from '../src/core/balance.ts';
import { makeRng } from '../src/core/rng.ts';
import { OUTCOME_SYMBOL, STRIPS, centerSymbols, drawJpc, drawOutcome, makeSpin, spinTiming } from '../src/core/slot.ts';

test('当たりの役は、3つの図柄がその役の図柄でそろう', () => {
  const rng = makeRng(1);
  for (let i = 0; i < 20000; i++) {
    const s = makeSpin(rng, ODDS_FEVER);
    const [l, m, r] = centerSymbols(s);
    if (s.outcome === 'lose') {
      assert.ok(!(l === m && m === r), 'ハズレなのに3つそろっている');
      if (s.reach === 'none') assert.notEqual(l, r, 'リーチなしのハズレは左右がそろわない');
      else {
        assert.equal(l, r, 'リーチハズレは左右がそろう');
        assert.notEqual(m, l, 'リーチハズレの中はずれる');
      }
    } else {
      const sym = OUTCOME_SYMBOL[s.outcome];
      assert.deepEqual([l, m, r], [sym, sym, sym]);
      assert.notEqual(s.reach, 'none', '当たりは必ずリーチを通る');
    }
  }
});

test('止まる位置はリールの範囲の中', () => {
  const rng = makeRng(2);
  for (let i = 0; i < 5000; i++) {
    const s = makeSpin(rng, ODDS_NORMAL);
    s.stops.forEach((p, reel) => {
      assert.ok(Number.isInteger(p) && p >= 0 && p < STRIPS[reel].length);
    });
  }
});

test('役の出る確率が表どおり（モンテカルロ）', () => {
  const rng = makeRng(3);
  const n = 400000;
  const count: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const o = drawOutcome(rng, ODDS_NORMAL);
    count[o] = (count[o] ?? 0) + 1;
  }
  for (const row of ODDS_NORMAL) {
    const got = (count[row.outcome] ?? 0) / n;
    const sd = Math.sqrt((row.p * (1 - row.p)) / n);
    assert.ok(Math.abs(got - row.p) < 5 * sd + 1e-4, `${row.outcome}: ${got} vs ${row.p}`);
  }
});

test('リールは 左 → 右 → 中 の順に止まり、リーチの中リールは長く回る', () => {
  const rng = makeRng(4);
  for (let i = 0; i < 3000; i++) {
    const s = makeSpin(rng, ODDS_FEVER);
    for (const fast of [false, true]) {
      const t = spinTiming(s, fast);
      assert.ok(t.stopAt[0] < t.stopAt[2] && t.stopAt[2] < t.stopAt[1]);
      assert.ok(t.end > t.stopAt[1]);
      if (s.reach === 'nova') assert.ok(t.stopAt[1] - t.stopAt[2] > 4);
      if (s.reach === 'comet') assert.ok(t.stopAt[1] - t.stopAt[2] > 2.5);
    }
  }
});

test('forced を渡すとその役になる（デバッグ用）', () => {
  const rng = makeRng(5);
  for (const o of ['cherry', 'bell', 'gem', 'ball', 'meteor', 'fever', 'jpc'] as Outcome[]) {
    const s = makeSpin(rng, ODDS_NORMAL, o);
    assert.equal(s.outcome, o);
    const sym = OUTCOME_SYMBOL[o as Exclude<Outcome, 'lose'>];
    assert.deepEqual(centerSymbols(s), [sym, sym, sym]);
  }
});

test('JPチャンスの結果はルーレットの値と合う', () => {
  const rng = makeRng(6);
  let jp = 0;
  let jpSuper = 0;
  for (let i = 0; i < 20000; i++) {
    const a = drawJpc(rng, false);
    assert.equal(a.value, JP_WHEEL[a.pocket]);
    if (a.value === 'JP') jp++;
    const b = drawJpc(rng, true);
    if (b.value === 'JP') jpSuper++;
  }
  // スーパーのほうが JP に止まりやすい
  assert.ok(jpSuper > jp * 3, `${jpSuper} vs ${jp}`);
  assert.equal(drawJpc(rng, false, 0).value, 'JP');
  assert.equal(drawJpc(rng, false, 3).pocket, 3);
});
