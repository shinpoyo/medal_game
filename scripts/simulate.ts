// 物理とゲーム進行をまとめて早回しし、払い戻し率（RTP）などを測る。
//   node scripts/simulate.ts [分] [random|center|timed|both|deck|side|sweep] [seed]
//   random：でたらめに左右 / center：まん中をねらって押しっぱなし
//   timed：まん中で、穴に入りやすいときだけ撃つ / deck：上段に乗るときだけ撃つ / both：その両方で撃つ（どちらにもならないときは休む）
//   side：左右の端ばかり / sweep：ゆっくり左右に動かす
import { MedalSim } from '../src/physics/sim.ts';
import { GameCore } from '../src/core/game.ts';
import { defaultSave } from '../src/core/save.ts';
import { makeRng } from '../src/core/rng.ts';
import { ARM } from '../src/core/config.ts';
import { SHOT, inTurn } from '../src/core/arm.ts';
import type { SimCommand } from '../src/physics/protocol.ts';

import * as balance from '../src/core/balance.ts';

// バランスの数字をその場で変えて試す：SIM_SET='{"PAYOUT":{"cherry":2},"BINGO":{"drawP":0.2}}'
if (process.env.SIM_SET) {
  const set = JSON.parse(process.env.SIM_SET) as Record<string, Record<string, unknown>>;
  for (const [k, v] of Object.entries(set)) Object.assign((balance as unknown as Record<string, object>)[k], v);
  console.log('SIM_SET', process.env.SIM_SET);
}

const minutes = Number(process.argv[2] ?? 10);
const strategy = process.argv[3] ?? 'random';
const seed = Number(process.argv[4] ?? 1);

const R = (await import('@dimforge/rapier3d-simd-compat')).default;
await R.init();
const sim = new MedalSim(R as never);
sim.prewarm(220);

const cmds: SimCommand[] = [];
const save = defaultSave();
save.credits = 100000; // 測定のため実質無限
const core = new GameCore(save, makeRng(seed), (c) => cmds.push(c), ARM.range);
core.balls = sim.ballCount;
core.trigger = true;

const counts: Record<string, number> = {};
const credits: Record<string, number> = {};
let payoutTotal = 0;
let jackpotTotal = 0;
const startCredits = core.credits;
let wins = 0;
let lost = 0;
let holes = 0;
let holeOverflow = 0;
let bingoPay = 0;
let meteorValue = 0;
let falls = 0;
let avalanchePay = 0;

const dt = sim.dt;
const steps = Math.round((minutes * 60) / dt);
const t0 = performance.now();
let feverTime = 0;
for (let s = 0; s < steps; s++) {
  // ねらい
  if (s % 15 === 0) {
    if (strategy === 'random') core.aim = Math.random() * 2 - 1;
    else if (['center', 'timed', 'both', 'deck'].includes(strategy)) core.aim = (Math.random() - 0.5) * 0.2;
    else if (strategy === 'side') core.aim = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.4);
    else core.aim = Math.sin(s * dt * 0.7);
  }
  const turn = (sim.pusherPhase / (Math.PI * 2)) % 1;
  if (strategy === 'timed') core.trigger = inTurn(turn, SHOT.hole);
  else if (strategy === 'deck') core.trigger = inTurn(turn, SHOT.deck);
  else if (strategy === 'both') core.trigger = inTurn(turn, SHOT.hole) || inTurn(turn, SHOT.deck);
  core.update(dt);
  for (const c of cmds) sim.apply(c);
  cmds.length = 0;
  sim.stepOnce();
  core.onSim(sim.events);
  sim.events.length = 0;
  sim.takeImpacts();
  if (core.fever.active) feverTime += dt;
  for (const ev of core.events) {
    counts[ev.e] = (counts[ev.e] ?? 0) + 1;
    if (ev.e === 'credit') credits[ev.reason] = (credits[ev.reason] ?? 0) + ev.amount;
    if (ev.e === 'spinResult') counts[`out:${ev.spin.result.outcome}`] = (counts[`out:${ev.spin.result.outcome}`] ?? 0) + 1;
    if (ev.e === 'reach') counts[`reach:${ev.spin.result.reach}`] = (counts[`reach:${ev.spin.result.reach}`] ?? 0) + 1;
    if (ev.e === 'payout') payoutTotal += ev.amount;
    if (ev.e === 'jackpot') jackpotTotal += ev.amount;
    if (ev.e === 'win') wins += ev.value;
    if (ev.e === 'lost') lost++;
    if (ev.e === 'hole') {
      holes++;
      if (!ev.accepted) holeOverflow++;
    }
    if (ev.e === 'bingo') bingoPay += ev.pay;
    if (ev.e === 'meteorShower') meteorValue += ev.value;
    if (ev.e === 'fall') falls++;
    if (ev.e === 'avalanche') avalanchePay += ev.pay;
  }
  core.events.length = 0;
  if (s > 0 && s % (60 * 60 * 2) === 0) {
    const L = core.stats.launched;
    console.log(
      `${(s * dt / 60).toFixed(0)}min launched=${L} net=${core.credits - startCredits} coins=${sim.coinCount} rtp=${(((core.credits - startCredits + L) / L) * 100).toFixed(1)}%`,
    );
  }
}
const wall = (performance.now() - t0) / 1000;
const L = core.stats.launched;
const net = core.credits - startCredits;
console.log(`\n=== ${strategy} ${minutes}min (wall ${wall.toFixed(0)}s, seed ${seed})`);
console.log(`launched ${L}, net ${net} (${(net / minutes).toFixed(1)}/min), RTP ${(((net + L) / L) * 100).toFixed(1)}%, without jackpots ${(((net + L - jackpotTotal) / L) * 100).toFixed(1)}%`);
console.log(`coin wins ${wins} (${((wins / L) * 100).toFixed(1)}%), lost ${lost} (${((lost / L) * 100).toFixed(1)}%)`);
console.log(
  `hole ${holes} (${((holes / L) * 100).toFixed(1)}%, ${(holes / minutes).toFixed(1)}/min, overflow ${holeOverflow}), spins ${core.stats.spins}`,
);
console.log(
  `payout total ${payoutTotal} (${((payoutTotal / L) * 100).toFixed(1)}% of launched; bingo ${bingoPay}), meteor ${meteorValue} (${((meteorValue / L) * 100).toFixed(1)}%), jackpots ${jackpotTotal}`,
);
console.log(
  `falls ${falls} (${(falls / minutes).toFixed(1)}/min), avalanches ${core.stats.avalanches} (${(core.stats.avalanches / minutes).toFixed(2)}/min, best ${core.stats.bestAvalanche}), avalanche pay ${avalanchePay} (${((avalanchePay / L) * 100).toFixed(1)}%)`,
);
console.log(`bingo lines ${core.stats.bingoLines}, full ${core.stats.bingoFull}, meteors ${core.stats.meteors}`);
console.log(`fever time ${(feverTime / 60).toFixed(1)}min, jpc ${core.stats.jpChances}, jp ${core.stats.jackpots}, balls won ${core.stats.ballsWon}`);
console.log('direct credits', credits);
console.log('events', counts);
console.log(`field coins now ${sim.coinCount}, balls ${sim.ballCount}`);
