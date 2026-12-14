// 物理だけを Node で動かして、速さとメダルの動きを確かめる。
//   node scripts/physbench.ts [秒数] [simd|plain]
import { MedalSim } from '../src/physics/sim.ts';

const seconds = Number(process.argv[2] ?? 60);
const variant = process.argv[3] ?? 'simd';
const R = variant === 'simd'
  ? (await import('@dimforge/rapier3d-simd-compat')).default
  : (await import('@dimforge/rapier3d-compat')).default;
await R.init();

const sim = new MedalSim(R as never);
const t0 = performance.now();
sim.prewarm(220);
const tPre = performance.now() - t0;
console.log(`prewarm: ${tPre.toFixed(0)}ms coins=${sim.coinCount} balls=${sim.ballCount}`);

let launched = 0;
let wins = 0;
let lost = 0;
let holes = 0;
let ballWins = 0;
let escapes = 0;
let fireT = 0;
let aimT = 0;
const steps = Math.round(seconds / sim.dt);
let totalMs = 0;
let maxMs = 0;
let maxCoins = 0;
const ts = performance.now();
for (let s = 0; s < steps; s++) {
  fireT -= sim.dt;
  aimT += sim.dt;
  if (fireT <= 0) {
    fireT = 0.25;
    // ゲートを追いかける人（半分）と、ばらばらに撃つ人
    const aim = s % 2 ? Math.sin(aimT * 0.7) * 9 : (Math.random() * 2 - 1) * 10;
    sim.apply({ c: 'launch', x: aim });
    launched++;
  }
  const a = performance.now();
  sim.stepOnce();
  const d = performance.now() - a;
  totalMs += d;
  if (d > maxMs) maxMs = d;
  maxCoins = Math.max(maxCoins, sim.coinCount);
  for (const e of sim.events) {
    if (e.t === 'win') wins++;
    else if (e.t === 'lost') lost++;
    else if (e.t === 'hole') holes++;
    else if (e.t === 'ballWin') {
      ballWins++;
      sim.apply({ c: 'ball' });
    } else if (e.t === 'escape') escapes++;
  }
  sim.events.length = 0;
  sim.takeImpacts();
  if (s % (60 * 10) === 0) {
    console.log(
      `t=${(s * sim.dt).toFixed(0)}s coins=${sim.coinCount} awake=${sim.awake} avg=${(totalMs / (s + 1)).toFixed(2)}ms`,
    );
  }
}
const wall = performance.now() - ts;
console.log(`--- ${variant} ${seconds}s sim in ${(wall / 1000).toFixed(1)}s wall`);
console.log(`step avg ${(totalMs / steps).toFixed(2)}ms max ${maxMs.toFixed(1)}ms`);
console.log(`launched=${launched} wins=${wins} lost=${lost} hole=${holes} ballWins=${ballWins} escapes=${escapes}`);
console.log(`return=${((wins / launched) * 100).toFixed(1)}% lost=${((lost / launched) * 100).toFixed(1)}% hole=${((holes / launched) * 100).toFixed(1)}%`);
console.log(`coins now=${sim.coinCount} max=${maxCoins}`);
