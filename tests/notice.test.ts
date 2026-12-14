// 予告（保留の色・流れ星・カットイン・役物・フラッシュ）の抽選が、約束どおりになっているか。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ODDS_FEVER, ODDS_NORMAL, type Outcome } from '../src/core/balance.ts';
import { HOLD_COLORS, colorRank, noticeRow, planSpin } from '../src/core/notice.ts';
import { makeRng } from '../src/core/rng.ts';
import { makeSpin } from '../src/core/slot.ts';

const BIG: Outcome[] = ['fever', 'jpc'];

test('はじめの色は、回るときの色と同じか、それより下（白かひとつ下）', () => {
  const rng = makeRng(11);
  for (let i = 0; i < 20000; i++) {
    const r = makeSpin(rng, i % 2 ? ODDS_FEVER : ODDS_NORMAL);
    const p = planSpin(rng, r);
    const a = colorRank(p.firstColor);
    const b = colorRank(p.color);
    assert.ok(a <= b);
    if (a !== b) assert.ok(a === 0 || a === b - 1);
  }
});

test('虹（保留・カットイン）と台のフラッシュは、大当たり（フィーバー・JPチャンス）のときだけ', () => {
  const rng = makeRng(12);
  let rainbow = 0;
  for (let i = 0; i < 60000; i++) {
    const r = makeSpin(rng, ODDS_FEVER);
    const p = planSpin(rng, r);
    const big = BIG.includes(r.outcome);
    if (p.color === 'rainbow' || p.cutin === 'rainbow' || p.flash) {
      assert.ok(big, `${r.outcome} に確定演出が出た`);
      rainbow++;
    }
  }
  assert.ok(rainbow > 0, '大当たりで虹が一度も出ていない');
});

test('ハズレでリーチもないときは、カットインも役物もフラッシュも出ない', () => {
  const rng = makeRng(13);
  for (let i = 0; i < 20000; i++) {
    const r = makeSpin(rng, ODDS_NORMAL);
    if (r.outcome !== 'lose' || r.reach !== 'none') continue;
    const p = planSpin(rng, r);
    assert.equal(noticeRow(r), 0);
    assert.equal(p.cutin, 'none');
    assert.equal(p.gimmick, false);
    assert.equal(p.flash, false);
  }
});

test('大きな星の役物は、コメット・スーパーノヴァのリーチのときだけ', () => {
  const rng = makeRng(14);
  for (let i = 0; i < 40000; i++) {
    const r = makeSpin(rng, ODDS_FEVER);
    const p = planSpin(rng, r);
    if (p.gimmick) assert.ok(r.reach === 'comet' || r.reach === 'nova');
  }
});

test('当たりほど、保留の色が強く、流れ星が多い（平均で比べる）', () => {
  const rng = makeRng(15);
  const sum = { lose: [0, 0, 0], big: [0, 0, 0] };
  for (let i = 0; i < 40000; i++) {
    const big = i % 2 === 0;
    const r = makeSpin(rng, ODDS_NORMAL, big ? 'fever' : 'lose');
    const p = planSpin(rng, r);
    const s = big ? sum.big : sum.lose;
    s[0] += colorRank(p.color);
    s[1] += p.stars;
    s[2]++;
  }
  const lc = sum.lose[0] / sum.lose[2];
  const bc = sum.big[0] / sum.big[2];
  assert.ok(bc > lc + 1, `色 ${lc.toFixed(2)} → ${bc.toFixed(2)}`);
  assert.ok(sum.big[1] / sum.big[2] > (sum.lose[1] / sum.lose[2]) * 3);
});

test('色の強さの順番', () => {
  assert.deepEqual(
    HOLD_COLORS.map((c) => colorRank(c)),
    [0, 1, 2, 3, 4, 5],
  );
  assert.equal(colorRank('none'), -1);
});
