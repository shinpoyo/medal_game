// 物理（Rapier）を Node で動かして、こわれないか・保存して戻せるかを確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIELD, HOLE, PUSHER_TOP } from '../src/core/config.ts';
import { H, STRIDE } from '../src/physics/protocol.ts';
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
  for (const t of types) assert.ok(['win', 'lost', 'hole', 'ballWin', 'escape'].includes(t), t);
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

/** テスト用：決めた場所に平らなメダルを1枚置く（ふだんは発射・払い出しの命令でしか出せない） */
function dropCoin(sim: MedalSim, x: number, y: number, z: number) {
  const inner = sim as unknown as {
    spawnCoin: (k: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, q: object, spin: number) => number;
  };
  return inner.spawnCoin(0, x, y, z, 0, 0, 0, { x: 0, y: 0, z: 0, w: 1 }, 0);
}

test('STAR HOLE：穴の真上に置いたメダルは穴に入り、少しあとでプッシャーの前から戻ってくる', () => {
  const sim = new MedalSim(R);
  sim.prewarm(0, false);
  const phase = sim.pusherPhase;
  const holeZ = pusherFrontAt(phase) - HOLE.inset;
  const before = sim.coinCount;
  assert.ok(dropCoin(sim, 0, PUSHER_TOP + 1.5, holeZ) >= 0);
  let holes = 0;
  let back = false;
  for (let s = 0; s < 60 * 3; s++) {
    sim.advance(1 / 60);
    holes += sim.events.filter((e) => e.t === 'hole').length;
    sim.events = [];
    if (holes > 0 && sim.coinCount === before + 1) back = true;
  }
  assert.equal(holes, 1, '穴に1回入る');
  assert.ok(back, '入ったメダルは台に戻る（なくならない）');
  // 戻ったメダルはプッシャーより手前にいる
  const buf = finiteSnapshot(sim);
  const front = buf[H.pusherFront];
  const o = H.size;
  assert.ok(buf[o + 3] > front - 0.5, `z ${buf[o + 3]} front ${front}`);
});

test('STAR HOLE：穴から離れたプッシャーの上のメダルは入らない', () => {
  const sim = new MedalSim(R);
  sim.prewarm(0, false);
  const phase = sim.pusherPhase;
  const holeZ = pusherFrontAt(phase) - HOLE.inset;
  dropCoin(sim, 7, PUSHER_TOP + 1.5, holeZ - 4);
  let holes = 0;
  for (let s = 0; s < 60; s++) {
    sim.advance(1 / 60);
    holes += sim.events.filter((e) => e.t === 'hole').length;
    sim.events = [];
  }
  assert.equal(holes, 0);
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
