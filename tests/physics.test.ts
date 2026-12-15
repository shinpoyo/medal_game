// 物理（Rapier）を Node で動かして、こわれないか・保存して戻せるかを確かめる。
//
// 物理には乱数が入るので、結果は毎回すこしちがう。基準は、ふだんの値のばらつきから十分はなして決める。
// 公開のときにも同じテストを通るので、たまに落ちるテストがあると公開が止まる。
// 新しく足したり基準を変えたりしたら、何十回か続けて回して、1回も落ちないことを確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARM_TIME, SHOT, inTurn, rollingQuat, rollingSpin } from '../src/core/arm.ts';
import { FIRE_INTERVAL } from '../src/core/balance.ts';
import { COIN, FIELD, HOLE, PUSHER, PUSHER_TOP } from '../src/core/config.ts';
import { makeRng } from '../src/core/rng.ts';
import { COIN_ROLLING, H, STRIDE, type SimEvent } from '../src/physics/protocol.ts';
import { MedalSim, mixKinds, pusherFrontAt, type RapierModule } from '../src/physics/sim.ts';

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
  let sim = new MedalSim(R);
  sim.prewarm(120);
  // ボールは、準備の8秒の間に手前へ転がり落ちてしまうことがある（ゲームは、そのとき出しなおす）。ここでは残るまでやり直す
  for (let i = 0; i < 8 && sim.ballCount === 0; i++) {
    sim = new MedalSim(R);
    sim.prewarm(120);
  }
  // メダルも、手前から落ちる分があるので、少し減る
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
  for (const t of types) assert.ok(['win', 'lost', 'hole', 'near', 'fall', 'ballWin', 'escape'].includes(t), t);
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

test('銀メダルは、種類で前後をつけずに、ばらばらに混ぜて落とす', () => {
  const silverOf = (kinds: number[]) => kinds.reduce((a, b) => a + b, 0);
  const rng = makeRng(7);
  // 枚数はかならず合う
  for (const [n, silver] of [[0, 0], [5, 0], [3, 3], [14, 2], [28, 18], [40, 10]]) {
    const kinds = mixKinds(n, silver, rng);
    assert.equal(kinds.length, n);
    assert.equal(silverOf(kinds), silver);
  }
  // 何番目に落ちるメダルも、同じくらいの割合で銀になる（先にも後にもかたよらない）
  const count = new Array<number>(20).fill(0);
  for (let t = 0; t < 4000; t++) mixKinds(20, 5, rng).forEach((k, i) => (count[i] += k));
  count.forEach((c, i) => assert.ok(Math.abs(c / 4000 - 0.25) < 0.04, `${i + 1}番目 ${c / 4000}`));
  // 払い出しと雨が、それを使っている（100枚の払い出し＝銀18枚＋金10枚。たまたま「銀が全部先」になるのは1300万回に1回。「金が全部先」も同じ）
  for (const cmd of [
    { c: 'payout', n: 28, silver: 18 },
    { c: 'rain', n: 28, silver: 18, interval: 0.1 },
  ] as const) {
    const sim = new MedalSim(R);
    sim.apply(cmd);
    const kinds = sim['queue'].map((s) => s.kind);
    assert.equal(silverOf(kinds), 18);
    assert.ok(kinds.slice(0, 18).includes(0), `${cmd.c}：銀が先にまとまっている`);
    assert.ok(kinds.slice(0, 10).includes(1), `${cmd.c}：金が先にまとまっている`);
  }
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
  bodies: ({ setLinvel(v: { x: number; y: number; z: number }, wake: boolean): void } | null)[];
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
  // 見た目では何も入っていないのに「入った」と言うと、わけがわからなくなる。
  // 100分に1回くらい、口に引っかかって寝ていたメダルが押されて入ることはある（本当に入っているので、それはよい）
  const others = count(evs, 'hole') - rolled;
  assert.ok(others <= 1, `転がってきたのではないメダルが入った ${others} 回`);
  // これも100分に1枚くらいはある（台の奥へ戻るので、減らない）
  assert.ok(sim.strays <= 1, `プッシャーの下や中に、もぐりこんだ ${sim.strays} 枚`);
  const buf = finiteSnapshot(sim);
  for (let i = 0; i < buf[H.nCoins]; i++) {
    const z = buf[H.size + i * STRIDE + 3];
    assert.ok(z > FIELD.backZ, `奥の壁の裏へぬけない z ${z}`);
  }
});

/** いまプッシャーが1往復のどこにいるか（0.25 = いちばん手前、0.75 = いちばん奥） */
const turnOf = (sim: MedalSim) => (sim.pusherPhase / (Math.PI * 2)) % 1;

test('撃つ時期：1往復の中の範囲は、0 をまたいでもよい', () => {
  assert.ok(inTurn(0.6, [0.5, 0.8]));
  assert.ok(!inTurn(0.8, [0.5, 0.8]));
  assert.ok(inTurn(0.95, [0.9, 0.3]) && inTurn(0.1, [0.9, 0.3]));
  assert.ok(!inTurn(0.5, [0.9, 0.3]));
  // 上段に乗る時期と、穴に入りやすい時期は重ならない
  for (let t = 0; t < 1; t += 0.01) assert.ok(!(inTurn(t, SHOT.deck) && inTurn(t, SHOT.hole)), `${t}`);
});

test('上段：プッシャーが手前に出ているときに撃つと上段に乗り、奥へ引いているときに撃つと下段へ落ちる', () => {
  // 何もない台では、穴に入るのは4発に1発くらい。少ない発数だと、たまたま1回も入らないことがある
  const SHOTS = 48;
  /** range の間だけ、まん中をねらって1枚ずつ撃つ。上段に乗った割合と、穴に入った割合 */
  const shoot = (range: readonly [number, number]) => {
    const sim = new MedalSim(R);
    let shots = 0;
    let deck = 0;
    let holes = 0;
    while (shots < SHOTS) {
      // 1枚ずつ、何もない台で見る
      sim.clearAll();
      sim.events = [];
      const len = (range[1] - range[0] + 1) % 1;
      const want = (range[0] + len * ((shots + 0.5) / SHOTS)) % 1;
      while (Math.abs(turnOf(sim) - want) > 0.004) sim.advance(1 / 60);
      sim.apply({ c: 'launch', x: 0, side: shots % 2 ? 1 : -1 });
      const evs = run(sim, ARM_TIME + 0.75);
      const buf = finiteSnapshot(sim);
      const hole = count(evs, 'hole') > 0;
      if (hole) holes++;
      else if (buf[H.nCoins] > 0 && buf[H.size + 2] > PUSHER_TOP - 0.1 && buf[H.size + 3] < buf[H.pusherFront] + 0.3) deck++;
      shots++;
    }
    return { deck: deck / shots, holes: holes / shots };
  };
  const out = shoot(SHOT.deck);
  const back = shoot(SHOT.hole);
  assert.ok(out.deck >= 0.8, `出ているとき：上段に ${out.deck}`);
  assert.equal(out.holes, 0);
  assert.equal(back.deck, 0, `引いているとき：上段に ${back.deck}`);
  assert.ok(back.holes > 0, `引いているとき：穴に ${back.holes}`);
});

test('上段：乗っていたメダルが下段へ落ちたら1回だけ知らせる。ふちに当たってはねただけなら知らせない', () => {
  const sim = new MedalSim(R);
  const slot = inner(sim).spawnCoin(0, 3, PUSHER_TOP + COIN.hh + 0.01, pusherFrontAt(0) - 1.2, 0, 0, 0, FLAT, STILL);
  let evs = run(sim, 1);
  assert.equal(count(evs, 'fall'), 0, '上段に乗っている間は知らせない');
  // 手前へはじいて、ふちから落とす
  inner(sim).bodies[slot]!.setLinvel({ x: 0, y: 4, z: 45 }, true);
  evs = run(sim, 2);
  const falls = evs.filter((e) => e.t === 'fall');
  assert.equal(falls.length, 1, '落ちたら1回だけ');
  assert.ok(falls[0].t === 'fall' && Math.abs(falls[0].x - 3) < 3, '落ちたところがわかる');
  // ふちをかすめて落ちるだけのメダル
  const b = new MedalSim(R);
  inner(b).spawnCoin(0, 0, PUSHER_TOP + 3, pusherFrontAt(0) + 0.1, 0, 0, 12, FLAT, STILL);
  assert.equal(count(run(b, 2), 'fall'), 0);
});

test('立ったまま止まったメダルは、少しすると倒れる（壁ぎわでも、レールから転がってきたあとでも）', () => {
  const up = (sim: MedalSim) => {
    const b = finiteSnapshot(sim);
    const o = H.size + 4;
    return Math.abs(1 - 2 * (b[o] * b[o] + b[o + 2] * b[o + 2]));
  };
  const at = (x: number, z: number, hx: number, hz: number, fresh: number) => {
    const sim = new MedalSim(R);
    const slot = inner(sim).spawnCoin(0, x, PUSHER_TOP + COIN.r + 0.01, z, 0, 0, 0, rollingQuat(hx, hz, 0, 0, { x: 0, y: 0, z: 0, w: 1 }), STILL);
    inner(sim).fresh[slot] = fresh;
    return sim;
  };
  // 上段のまん中・転がってきたばかり・横の壁ぎわ・奥の壁ぎわ
  const z = pusherFrontAt(0) - 4;
  for (const sim of [
    at(0, z, 0, -1, 0),
    at(4, z, 0, -1, 2.6),
    at(FIELD.halfW - COIN.hh - 0.02, z, 0, -1, 0),
    at(-FIELD.halfW + COIN.hh + 0.02, z, 0, -1, 0),
    at(3, FIELD.backZ + COIN.hh + 0.02, 1, 0, 0),
  ]) {
    run(sim, 0.4);
    assert.ok(up(sim) < 0.3, `はじめは立っている ${up(sim)}`);
    run(sim, 6);
    assert.ok(up(sim) > 0.9, `倒れている ${up(sim)}`);
  }
});

test('上段：払い出しが奥に落ちてくると、押し出されて下段へ落ちる', () => {
  const sim = new MedalSim(R);
  sim.prewarm(160);
  run(sim, PUSHER.period * 2);
  const calm = count(run(sim, PUSHER.period * 4), 'fall');
  // ふだんは 30〜70 枚落ちる
  sim.apply({ c: 'payout', n: 80 });
  const busy = count(run(sim, PUSHER.period * 4), 'fall');
  assert.ok(busy >= 15, `${busy} 枚`);
  assert.ok(busy > calm, `払い出しなし ${calm} → あり ${busy}`);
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
