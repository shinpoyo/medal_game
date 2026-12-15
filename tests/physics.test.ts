// 物理（Rapier）を Node で動かして、こわれないか・保存して戻せるかを確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARM_TIME, rollingQuat, rollingSpin } from '../src/core/arm.ts';
import { FIRE_INTERVAL } from '../src/core/balance.ts';
import { COIN, FIELD, HOLE, PUSHER, PUSHER_TOP } from '../src/core/config.ts';
import { COIN_ROLLING, H, STRIDE, type SimEvent } from '../src/physics/protocol.ts';
import { MedalSim, pusherFrontAt, type RapierModule } from '../src/physics/sim.ts';

const R = (await import('@dimforge/rapier3d-compat')).default as unknown as RapierModule;
await R.init();

function finiteSnapshot(sim: MedalSim) {
  const buf = new Float32Array(MedalSim.snapshotSize());
  sim.writeSnapshot(buf);
  const n = buf[H.nCoins] + buf[H.nBalls];
  for (let i = 0; i < H.size + n * STRIDE; i++) assert.ok(Number.isFinite(buf[i]), `NaN at ${i}`);
  return buf;
}

test('メダルを並べて動かしても、値がこわれない', () => {
  const sim = new MedalSim(R);
  sim.prewarm(120);
  // 準備の8秒の間に手前から落ちる分があるので、少し減る
  assert.ok(sim.coinCount > 80, `coins ${sim.coinCount}`);
  assert.equal(sim.ballCount, 1);
  const types = new Set<string>();
  for (let s = 0; s < 60 * 8; s++) {
    if (s % 18 === 0) sim.apply({ c: 'launch', x: Math.sin(s / 50) * 8 });
    sim.advance(1 / 60);
    for (const e of sim.events) types.add(e.t);
    sim.events = [];
  }
  const buf = finiteSnapshot(sim);
  // プッシャーは決めた範囲を往復する
  assert.ok(buf[H.pusherFront] > -9 && buf[H.pusherFront] < -1);
  // すべてのメダルが台の範囲の中
  const n = buf[H.nCoins];
  for (let i = 0; i < n; i++) {
    const o = H.size + i * STRIDE;
    assert.ok(Math.abs(buf[o + 1]) < FIELD.halfW + 3, `x ${buf[o + 1]}`);
    assert.ok(buf[o + 2] > -12, `y ${buf[o + 2]}`);
  }
  for (const t of types) assert.ok(['win', 'lost', 'hole', 'near', 'ballWin', 'escape'].includes(t), t);
});

test('払い出しとフィーバーの命令が効く', () => {
  const sim = new MedalSim(R);
  sim.prewarm(40, false);
  const before = sim.coinCount;
  sim.apply({ c: 'payout', n: 10, silver: 2 });
  sim.apply({ c: 'fever', on: true });
  for (let s = 0; s < 60 * 3; s++) sim.advance(1 / 60);
  assert.ok(sim.coinCount >= before + 8, `${before} -> ${sim.coinCount}`);
  const buf = finiteSnapshot(sim);
  assert.ok(buf[H.guard] > 0.5, 'フィーバー中は横の穴にふたをする');
  sim.apply({ c: 'fever', on: false });
  for (let s = 0; s < 60 * 2; s++) sim.advance(1 / 60);
  assert.ok(finiteSnapshot(sim)[H.guard] < 0.5);
});

test('保存して読み込むと、同じ数のメダルに戻る', () => {
  const a = new MedalSim(R);
  a.prewarm(80);
  for (let s = 0; s < 60; s++) a.advance(1 / 60);
  const field = a.serialize();
  const nCoins = field.coins.length / 8;
  const nBalls = field.balls.length / 7;
  const b = new MedalSim(R);
  b.load(field);
  assert.equal(b.coinCount, nCoins);
  assert.equal(b.ballCount, nBalls);
  // 読み込んだあとも落ち着いている（はじけ飛ばない）
  for (let s = 0; s < 60 * 2; s++) b.advance(1 / 60);
  const escaped = b.events.filter((e) => e.t === 'escape').length;
  assert.equal(escaped, 0);
  assert.ok(b.coinCount >= nCoins - 15, `${nCoins} -> ${b.coinCount}`);
});

/** 物理の中の、テストだけで使うところ */
interface Inner {
  spawnCoin: (
    k: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    q: { x: number; y: number; z: number; w: number },
    spin: { x: number; y: number; z: number },
    fresh?: boolean,
  ) => number;
  fresh: Float32Array;
}
const inner = (sim: MedalSim) => sim as unknown as Inner;
const FLAT = { x: 0, y: 0, z: 0, w: 1 };
const STILL = { x: 0, y: 0, z: 0 };

/** 立てたメダルを、まっすぐ奥へ転がす（レールから飛び出したメダルと同じあつかい） */
function rollCoin(sim: MedalSim, x: number, z: number, v: number) {
  const q = rollingQuat(0, -1, 0, 0, { x: 0, y: 0, z: 0, w: 1 });
  const slot = inner(sim).spawnCoin(0, x, COIN.r + 0.02, z, 0, 0, -v, q, rollingSpin(0, -1, v), true);
  assert.ok(slot >= 0);
  inner(sim).fresh[slot] = 2.6;
}

/** t 秒すすめて、起きたことを集める */
function run(sim: MedalSim, sec: number, each: (t: number) => void = () => undefined): SimEvent[] {
  const out: SimEvent[] = [];
  for (let s = 0; s < Math.round(sec * 60); s++) {
    each(s / 60);
    sim.advance(1 / 60);
    out.push(...sim.events);
    sim.events = [];
  }
  return out;
}
const count = (evs: SimEvent[], t: SimEvent['t']) => evs.filter((e) => e.t === t).length;

test('STAR HOLE：立って転がってきたメダルは正面の穴に入り、少しあとで台の奥に戻ってくる', () => {
  const sim = new MedalSim(R);
  rollCoin(sim, 0, pusherFrontAt(0) + 5, 40);
  const before = sim.coinCount;
  const evs = run(sim, 0.8);
  const holes = evs.filter((e) => e.t === 'hole');
  assert.equal(holes.length, 1, '穴に1回入る');
  assert.ok(holes[0].t === 'hole' && holes[0].rolled);
  assert.equal(count(evs, 'near'), 0, '入ったときは「おしい」を出さない');
  run(sim, HOLE.returnDelay + 1);
  assert.equal(sim.coinCount, before, '入ったメダルはなくならない');
  const buf = finiteSnapshot(sim);
  assert.ok(buf[H.size + 2] > PUSHER_TOP, `プッシャーの上に戻る y ${buf[H.size + 2]}`);
  assert.equal(sim.coinCount, 1);
});

test('STAR HOLE：穴の口まで来て、勢いがたりずに出てきたメダルは「おしい」になる', () => {
  // 速さを少しずつ変える：おそいと坂をのぼれず、速いと入る。その間に「おしい」がある
  let near = 0;
  let holes = 0;
  for (let v = 16; v <= 30; v++) {
    const sim = new MedalSim(R);
    rollCoin(sim, 0, pusherFrontAt(0) + 4, v);
    const evs = run(sim, 2);
    near += count(evs, 'near');
    holes += count(evs, 'hole');
    assert.ok(count(evs, 'near') + count(evs, 'hole') <= 1, `速さ ${v}：「入った」と「おしい」が両方出た`);
  }
  assert.ok(near >= 1, '「おしい」が出る');
  assert.ok(holes >= 5, `速ければ入る ${holes}`);
});

test('STAR HOLE：穴を外れて正面に当たったメダルは入らない。何も言わない', () => {
  for (const x of [HOLE.a + 0.4, 4, 7]) {
    const sim = new MedalSim(R);
    rollCoin(sim, x, pusherFrontAt(0) + 5, 40);
    const evs = run(sim, 3);
    assert.equal(count(evs, 'hole') + count(evs, 'near'), 0, `x ${x}`);
  }
});

test('STAR HOLE：寝ているメダルは、プッシャーに押されても穴に入らない（見えない戸で止まる）', () => {
  const sim = new MedalSim(R);
  // 穴の口の高さまで、まん中に積んでおく
  for (let i = 0; i < 6; i++) inner(sim).spawnCoin(0, 0, COIN.hh + i * COIN.hh * 2.05, 0.5, 0, 0, 0, FLAT, STILL);
  const evs = run(sim, PUSHER.period * 2);
  assert.equal(count(evs, 'hole'), 0);
  assert.equal(count(evs, 'escape'), 0);
});

test('レール：発射したメダルは、レールの上を転がってから飛び出す', () => {
  const sim = new MedalSim(R);
  sim.apply({ c: 'launch', x: 0, side: -1 });
  run(sim, ARM_TIME * 0.6);
  const a = finiteSnapshot(sim);
  assert.equal(a[H.rolling], 1);
  assert.equal(a[H.nCoins], 1);
  assert.equal(sim.coinCount, 0, 'レールの上では、まだ物理のメダルではない');
  assert.ok(a[H.size] >= COIN_ROLLING, '転がっている印がつく');
  assert.ok(a[H.size + 1] < 0 && a[H.size + 2] > 4, '左のレールの上にいる');
  // セーブには枚数だけ残す（なくならない）
  assert.equal(sim.serialize().pending, 1);
  run(sim, ARM_TIME * 0.6);
  const b = finiteSnapshot(sim);
  assert.equal(b[H.rolling], 0);
  assert.equal(sim.coinCount, 1);
});

test('レール：ねらいに合わせて向きが変わる。受け持ちでないほうは、まん中を向いて待つ', () => {
  const sim = new MedalSim(R);
  const yaws = () => {
    const b = finiteSnapshot(sim);
    return [b[H.yawL], b[H.yawR]];
  };
  const mid = yaws();
  assert.ok(Math.abs(mid[0] - mid[1]) < 1e-6, 'まん中では左右が同じ角度');
  sim.apply({ c: 'aim', x: 8 });
  run(sim, 1);
  const right = yaws();
  assert.ok(right[1] < mid[1] - 0.1, '右のレールが右を向く');
  assert.ok(Math.abs(right[0] - mid[0]) < 1e-3, '左のレールはまん中のまま');
});

test('同じねらいで撃っても、飛び出す向きや速さが1枚ずつちがう', () => {
  const sim = new MedalSim(R);
  const vels = new Set<string>();
  for (let i = 0; i < 6; i++) {
    sim.apply({ c: 'launch', x: 0, side: 1 });
    run(sim, ARM_TIME + 0.05);
    const buf = finiteSnapshot(sim);
    const o = H.size + (buf[H.nCoins] - 1) * STRIDE;
    vels.add(`${buf[o + 1].toFixed(2)},${buf[o + 3].toFixed(2)}`);
    sim.clearAll();
  }
  assert.ok(vels.size >= 5, [...vels].join(' / '));
});

test('まん中をねらって撃ちつづけると、転がって穴に入るメダルが出てくる。それ以外を「入った」とは数えない', () => {
  const sim = new MedalSim(R);
  sim.prewarm(200);
  // 台の奥にも積んで、壁とプッシャーの正面に強く押しつける
  sim.apply({ c: 'payout', n: 40 });
  let fire = 0;
  const evs = run(sim, 60, () => {
    fire -= 1 / 60;
    if (fire <= 0) {
      fire = FIRE_INTERVAL;
      sim.apply({ c: 'launch', x: 0 });
    }
  });
  const rolled = evs.filter((e) => e.t === 'hole' && e.rolled).length;
  // ふだんは 60 秒で 15 回前後。かんたんすぎない（半分より多くは入らない）ことも見る
  assert.ok(rolled >= 3, `${rolled} 回`);
  assert.ok(rolled < 60 / FIRE_INTERVAL / 2, `${rolled} 回`);
  // 見た目では何も入っていないのに「入った」と言うと、わけがわからなくなる
  assert.equal(count(evs, 'hole') - rolled, 0, '転がってきたメダルだけが入る');
  assert.equal(sim.strays, 0, 'プッシャーの下や中に、もぐりこまない');
  const buf = finiteSnapshot(sim);
  for (let i = 0; i < buf[H.nCoins]; i++) {
    const z = buf[H.size + i * STRIDE + 3];
    assert.ok(z > FIELD.backZ, `奥の壁の裏へぬけない z ${z}`);
  }
});

test('前の版で奥の壁の裏に入りこんでいたメダルは、読み込むときに台の奥へ落としなおす', () => {
  const sim = new MedalSim(R);
  const on = PUSHER_TOP + COIN.hh;
  sim.load({ shape: 2, coins: [0, on, -20, 0, 0, 0, 1, 0, 2, on, -12, 0, 0, 0, 1, 0], balls: [], pusherPhase: 0, pending: 0 });
  assert.equal(sim.coinCount, 1);
  const evs = run(sim, 2);
  assert.equal(sim.coinCount, 2, 'なくならない');
  assert.equal(count(evs, 'hole'), 0);
  const buf = finiteSnapshot(sim);
  for (let i = 0; i < 2; i++) assert.ok(buf[H.size + i * STRIDE + 3] > FIELD.backZ);
});

test('ボールの命令：決めた場所に、決めた時間だけ待ってから落ちる', () => {
  const sim = new MedalSim(R);
  sim.prewarm(0, false);
  sim.apply({ c: 'ball', x: 3, z: 1, delay: 1 });
  for (let s = 0; s < 50; s++) sim.advance(1 / 60);
  assert.equal(sim.ballCount, 0, 'まだ出ていない');
  for (let s = 0; s < 30; s++) sim.advance(1 / 60);
  assert.equal(sim.ballCount, 1);
  const buf = finiteSnapshot(sim);
  const o = H.size + buf[H.nCoins] * STRIDE;
  assert.ok(Math.abs(buf[o + 1] - 3) < 1.5, `x ${buf[o + 1]}`);
});
