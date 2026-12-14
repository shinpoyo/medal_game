// ゲームの進行（クレジット・スロット・フィーバー・JPチャンス）を、物理なしで確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BALL_SIDE_BONUS,
  BINGO,
  DAILY_BONUS,
  FEVER,
  JP_BASE,
  JP_PER_LAUNCH,
  MAX_HOLDS,
  METEOR,
  PAYOUT,
  RESCUE_AMOUNT,
  RESCUE_COOLDOWN,
  expToNext,
} from '../src/core/balance.ts';
import { BINGO_FULL } from '../src/core/bingo.ts';
import { BALL_INTRO, BALL_POCKET } from '../src/core/config.ts';
import { GameCore, type CoreEvent } from '../src/core/game.ts';
import { makeRng } from '../src/core/rng.ts';
import { defaultSave } from '../src/core/save.ts';
import type { SimCommand } from '../src/physics/protocol.ts';

function setup(credits = 100) {
  const cmds: SimCommand[] = [];
  const save = defaultSave();
  save.credits = credits;
  const g = new GameCore(save, makeRng(42), (c) => cmds.push(c), 10);
  g.balls = 1;
  return { g, cmds };
}

const has = (evs: CoreEvent[], e: CoreEvent['e']) => evs.some((x) => x.e === e);

/** スロットが止まるまで時間を進める */
function runSpin(g: GameCore) {
  for (let i = 0; i < 60 * 12 && (g.spin || g.holds > 0); i++) g.update(1 / 60);
}

test('発射するとクレジットが1減り、JPがたまり、物理に命令が出る', () => {
  const { g, cmds } = setup();
  g.aim = 0.5;
  g.tap();
  assert.equal(g.credits, 99);
  assert.ok(Math.abs(g.jpPool - (JP_BASE + JP_PER_LAUNCH)) < 1e-9);
  assert.deepEqual(cmds[0], { c: 'launch', x: 5 });
  assert.ok(has(g.events, 'launch'));
});

test('押しっぱなしで一定の間隔で発射する', () => {
  const { g } = setup();
  g.trigger = true;
  for (let i = 0; i < 60 * 3; i++) g.update(1 / 60);
  // 0.3 秒ごと → 3秒で 10 枚前後
  assert.ok(g.stats.launched >= 9 && g.stats.launched <= 11, String(g.stats.launched));
});

test('メダルがないと発射できず、知らせは間をあけて出す', () => {
  const { g, cmds } = setup(0);
  g.trigger = true;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  assert.equal(cmds.filter((c) => c.c === 'launch').length, 0);
  assert.equal(g.events.filter((e) => e.e === 'noCredit').length, 1);
});

test('AUTO はメダルがなくなると止まる', () => {
  const { g } = setup(2);
  g.auto = true;
  for (let i = 0; i < 60 * 3; i++) g.update(1 / 60);
  assert.equal(g.credits, 0);
  assert.equal(g.auto, false);
});

test('手前に落ちたメダルはクレジットに入る（銀は5枚分）', () => {
  const { g } = setup(0);
  g.onSim([
    { t: 'win', kind: 0, x: 0 },
    { t: 'win', kind: 1, x: 2 },
  ]);
  assert.equal(g.credits, 6);
  assert.equal(g.stats.won, 2);
});

test('STAR HOLE に入ると保留がたまり、4つで止まる。ビンゴは毎回進む', () => {
  const { g } = setup();
  for (let i = 0; i < MAX_HOLDS + 2; i++) g.onSim([{ t: 'hole', x: 0 }]);
  assert.equal(g.holds, MAX_HOLDS);
  assert.equal(g.stats.holeIns, MAX_HOLDS + 2);
  const holes = g.events.filter((e) => e.e === 'hole') as Extract<CoreEvent, { e: 'hole' }>[];
  assert.equal(holes.filter((e) => e.accepted).length, MAX_HOLDS);
  assert.equal(holes.filter((e) => !e.accepted).length, 2);
  assert.ok(holes.filter((e) => !e.accepted).every((e) => e.color === null));
  // 入った保留の色は、保留の「はじめの色」と同じ
  holes.filter((e) => e.accepted).forEach((e, i) => assert.equal(e.color, g.holdQueue[i].plan.firstColor));
  assert.ok(g.events.filter((e) => e.e === 'bingo').length <= MAX_HOLDS + 2);
});

test('穴に入ると、決めた確率でビンゴのルーレットが回る（保留がいっぱいでも）', () => {
  const { g } = setup();
  const n = 4000;
  for (let i = 0; i < n; i++) {
    g.onSim([{ t: 'hole', x: 0 }]);
    g.holdQueue.length = 0;
    g.bingo = 0;
  }
  const draws = g.events.filter((e) => e.e === 'bingo').length;
  assert.ok(Math.abs(draws / n - BINGO.drawP) < 0.03, `${draws / n}`);
});

test('保留があるとスロットが回り、3つ止まってから結果が出る', () => {
  const { g } = setup();
  g.addHold('bell');
  runSpin(g);
  const kinds = g.events.map((e) => e.e);
  assert.equal(kinds.filter((k) => k === 'reelStop').length, 3);
  const stopOrder = (g.events.filter((e) => e.e === 'reelStop') as Extract<CoreEvent, { e: 'reelStop' }>[]).map((e) => e.reel);
  assert.deepEqual(stopOrder, [0, 2, 1]);
  assert.ok(kinds.indexOf('spinResult') > kinds.lastIndexOf('reelStop'));
  const res = g.events.find((e) => e.e === 'spinResult') as Extract<CoreEvent, { e: 'spinResult' }>;
  assert.equal(res.payout, PAYOUT.bell);
  assert.equal(g.holds, 0);
  assert.equal(g.spin, null);
});

test('払い出しは台にメダルとして落とす（大きいときは銀を混ぜる）', () => {
  const { g, cmds } = setup();
  g.payout(6, 'bell');
  assert.deepEqual(cmds.at(-1), { c: 'payout', n: 6, silver: 0 });
  g.payout(100, 'jpc');
  const p = cmds.at(-1) as Extract<SimCommand, { c: 'payout' }>;
  const gold = p.n - (p.silver ?? 0);
  const value = gold + (p.silver ?? 0) * 5;
  assert.equal(value, 100, '落とすメダルの合計が払い出しと同じ');
  assert.ok(p.n <= 40);
});

test('7がそろうとフィーバー。時間がたつと終わる', () => {
  const { g, cmds } = setup();
  g.addHold('fever');
  runSpin(g);
  assert.ok(g.fever.active);
  assert.ok(cmds.some((c) => c.c === 'fever' && c.on));
  assert.ok(cmds.some((c) => c.c === 'rain'));
  assert.ok(has(g.events, 'feverStart'));
  for (let i = 0; i < 60 * (FEVER.duration + 1); i++) g.update(1 / 60);
  assert.equal(g.fever.active, false);
  assert.ok(cmds.some((c) => c.c === 'fever' && !c.on));
  assert.ok(has(g.events, 'feverEnd'));
});

test('フィーバー中にもう一度そろうと時間がのびる', () => {
  const { g } = setup();
  g.addHold('fever');
  runSpin(g);
  const left = g.fever.left;
  g.addHold('fever');
  runSpin(g);
  assert.ok(has(g.events, 'feverExtend'));
  assert.ok(g.fever.left > left - 12 + FEVER.extend - 1);
});

test('JPチャンスで JP に止まると、たまったJPをもらえてJPは元に戻る', () => {
  const { g, cmds } = setup();
  g.jpPool = 1234.5;
  g.debug.jpcPocket = 0;
  g.jpcQueue.push(true);
  const before = g.credits;
  for (let i = 0; i < 60 * 15; i++) g.update(1 / 60);
  const jp = g.events.find((e) => e.e === 'jackpot') as Extract<CoreEvent, { e: 'jackpot' }>;
  assert.ok(jp);
  assert.equal(jp.amount, 1234);
  assert.equal(g.jpPool, JP_BASE);
  // 降らせる分（30 + 銀10×5 = 80）以外はそのままクレジットへ
  assert.equal(g.credits - before, 1234 - 80);
  assert.ok(cmds.some((c) => c.c === 'rain' && c.n === 40));
  assert.equal(g.stats.jackpots, 1);
  assert.equal(g.jpc, null);
});

test('JPチャンス中はスロットが止まって待つ', () => {
  const { g } = setup();
  g.jpcQueue.push(false);
  g.addHold();
  g.addHold();
  g.update(1 / 60);
  assert.ok(g.jpc);
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  assert.equal(g.spin, null);
  assert.equal(g.holds, 2);
});

test('ボールが BALL POCKET に落ちるとJPチャンス、外ならボーナス', () => {
  const { g, cmds } = setup();
  g.onSim([{ t: 'ballWin', x: 0 }]);
  assert.equal(g.jpcQueue.length, 1);
  g.onSim([{ t: 'ballWin', x: BALL_POCKET.halfW + 1 }]);
  assert.equal(g.jpcQueue.length, 1);
  const p = cmds.filter((c) => c.c === 'payout') as Extract<SimCommand, { c: 'payout' }>[];
  assert.equal(p.at(-1)?.n, BALL_SIDE_BONUS);
  // いつものボールは少しあとで戻ってくる
  for (let i = 0; i < 60 * 6; i++) g.update(1 / 60);
  assert.ok(cmds.filter((c) => c.c === 'ball').length >= 1);
});

test('経験値がたまるとレベルアップしてメダルがもらえる', () => {
  const { g } = setup(1000);
  const need = expToNext(1);
  for (let i = 0; i < need; i++) {
    g.tap();
    g.update(0.5);
  }
  assert.equal(g.level, 2);
  const lv = g.events.find((e) => e.e === 'levelUp') as Extract<CoreEvent, { e: 'levelUp' }>;
  assert.ok(lv && lv.reward > 0);
  assert.ok(g.stats.bonus >= lv.reward);
});

test('毎日ボーナスは1日1回', () => {
  const { g } = setup(0);
  assert.equal(g.claimDaily('2026-12-15', '2026-12-14'), DAILY_BONUS);
  assert.equal(g.claimDaily('2026-12-15', '2026-12-15'), 0);
  assert.equal(g.credits, DAILY_BONUS);
});

test('無料メダルは少ないときだけ、間をあけてもらえる', () => {
  const { g } = setup(3);
  const now = 1_000_000_000;
  assert.ok(g.canRescue(now, 0));
  assert.equal(g.claimRescue(), RESCUE_AMOUNT);
  assert.equal(g.canRescue(now, now), false, 'メダルが多いともらえない');
  g.credits = 0;
  assert.equal(g.canRescue(now + 10_000, now), false, 'すぐにはもらえない');
  assert.ok(g.canRescue(now + RESCUE_COOLDOWN * 1000 + 1, now));
});

test('セーブ：回っている途中のスロットは保留に戻す', () => {
  const { g } = setup();
  g.addHold();
  g.addHold();
  g.update(1 / 60);
  assert.ok(g.spin);
  assert.equal(g.holds, 1);
  const s = g.toSave();
  assert.equal(s.holds, 2);
});

test('セーブから再開するとフィーバーの続きから', () => {
  const save = defaultSave();
  save.feverLeft = 12;
  save.jpcQueue = 1;
  save.jpcSuper = 1;
  const cmds: SimCommand[] = [];
  const g = new GameCore(save, makeRng(1), (c) => cmds.push(c));
  assert.ok(g.fever.active);
  assert.equal(g.fever.left, 12);
  assert.ok(cmds.some((c) => c.c === 'fever' && c.on));
  assert.deepEqual(g.jpcQueue, [true, false]);
});

test('予告は決まった順に出る：虹フラッシュ → 保留変化 → 流れ星 → リーチ → 大きな星 → カットイン → 結果', () => {
  const { g } = setup();
  g.addHold('fever');
  const h = g.holdQueue[0];
  h.result.reach = 'nova';
  h.plan.flash = true;
  h.plan.firstColor = 'white';
  h.plan.color = 'red';
  h.plan.stars = 2;
  h.plan.gimmick = true;
  h.plan.cutin = 'gold';
  g.events = [];
  runSpin(g);
  const seq = g.events
    .filter((e) => ['notice', 'holdChange', 'reach', 'cutin', 'reelStop', 'spinResult'].includes(e.e))
    .map((e) => (e.e === 'notice' ? `${e.kind}` : e.e === 'reelStop' ? `stop${e.reel}` : e.e));
  assert.deepEqual(seq, ['flash', 'holdChange', 'star', 'star', 'stop0', 'stop2', 'reach', 'gimmick', 'cutin', 'stop1', 'spinResult']);
  const hc = g.events.find((e) => e.e === 'holdChange') as Extract<CoreEvent, { e: 'holdChange' }>;
  assert.deepEqual([hc.from, hc.to], ['white', 'red']);
});

test('ボールの役：すぐには落とさず、門の演出のあとで台の上から落とす', () => {
  const { g, cmds } = setup();
  g.addHold('ball');
  runSpin(g);
  const inc = g.events.find((e) => e.e === 'ballIncoming') as Extract<CoreEvent, { e: 'ballIncoming' }>;
  assert.ok(inc);
  assert.equal(inc.reason, 'slot');
  assert.equal(inc.delay, BALL_INTRO);
  const b = cmds.find((c) => c.c === 'ball') as Extract<SimCommand, { c: 'ball' }>;
  assert.deepEqual([b.x, b.z, b.delay], [inc.x, inc.z, inc.delay]);
  assert.equal(g.balls, 2);
});

test('流れ星の役：流星群（メダルの雨）を少し待ってから降らせる', () => {
  const { g, cmds } = setup();
  g.addHold('meteor');
  runSpin(g);
  const m = g.events.find((e) => e.e === 'meteorShower') as Extract<CoreEvent, { e: 'meteorShower' }>;
  assert.ok(m);
  assert.equal(m.source, 'slot');
  assert.equal(m.value, METEOR.gold + METEOR.silver * 5);
  const rain = cmds.find((c) => c.c === 'rain') as Extract<SimCommand, { c: 'rain' }>;
  assert.equal(rain.n, METEOR.gold + METEOR.silver);
  assert.equal(rain.silver, METEOR.silver);
  assert.equal(rain.delay, METEOR.delay);
  assert.equal(g.stats.meteors, 1);
});

test('ビンゴ：1列そろうと払い出し、ぜんぶ開くと流星群が来て盤が戻る', () => {
  const { g, cmds } = setup();
  // 0,1 が開いている → 2 を開けると上の列がそろう
  g.bingo = 0b11;
  g.debug.bingoCell = 2;
  g.onSim([{ t: 'hole', x: 0 }]);
  const b1 = g.events.find((e) => e.e === 'bingo') as Extract<CoreEvent, { e: 'bingo' }>;
  assert.deepEqual(b1.draw.lines, [0]);
  assert.equal(b1.pay, BINGO.linePay);
  assert.equal(g.stats.bingoLines, 1);
  // 残り1マスで全部開く
  g.events = [];
  g.bingo = BINGO_FULL & ~(1 << 4);
  g.debug.bingoCell = 4;
  g.onSim([{ t: 'hole', x: 0 }]);
  const b2 = g.events.find((e) => e.e === 'bingo') as Extract<CoreEvent, { e: 'bingo' }>;
  assert.ok(b2.draw.full);
  // まん中のマスは4列（縦・横・ななめ2本）にかかる
  assert.equal(b2.draw.lines.length, 4);
  assert.equal(b2.pay, 4 * BINGO.linePay + BINGO.fullBonus);
  assert.equal(g.bingo, 0);
  assert.equal(g.stats.bingoFull, 1);
  assert.ok(has(g.events, 'meteorShower'));
  assert.ok(cmds.some((c) => c.c === 'rain'));
});

test('ビンゴ：開いているマスに当たっても何も起きない（盤はそのまま）', () => {
  const { g } = setup();
  g.bingo = 0b1;
  g.debug.bingoCell = 0;
  g.onSim([{ t: 'hole', x: 0 }]);
  const b = g.events.find((e) => e.e === 'bingo') as Extract<CoreEvent, { e: 'bingo' }>;
  assert.equal(b.draw.hit, false);
  assert.equal(b.pay, 0);
  assert.equal(g.bingo, 0b1);
});

test('セーブ：ビンゴの盤と保留の数を覚える', () => {
  const { g } = setup();
  g.bingo = 0b101;
  g.addHold();
  const s = g.toSave();
  assert.equal(s.bingo, 0b101);
  assert.equal(s.holds, 1);
  const g2 = new GameCore({ ...defaultSave(), ...s }, makeRng(3), () => undefined);
  assert.equal(g2.bingo, 0b101);
  assert.equal(g2.holds, 1);
});
