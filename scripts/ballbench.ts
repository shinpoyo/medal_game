// ボールの落ちやすさを比べる： node scripts/ballbench.ts 密度 回転の減衰 半径 秒
import { MedalSim } from '../src/physics/sim.ts';
import { BALL } from '../src/core/config.ts';
const [dens, adamp, rad, secs] = process.argv.slice(2).map(Number);
const B = BALL as unknown as Record<string, number>;
B.density = dens; B.angDamp = adamp; B.r = rad;
const R = (await import('@dimforge/rapier3d-simd-compat')).default;
await R.init();
let falls = 0, pocket = 0, zsum = 0, zn = 0;
for (let trial = 0; trial < 2; trial++) {
  const sim = new MedalSim(R as never);
  sim.prewarm(220);
  let fire = 0;
  const steps = Math.round(secs / sim.dt);
  for (let s = 0; s < steps; s++) {
    if ((fire -= sim.dt) <= 0) { fire = 0.3; sim.apply({ c: 'launch', x: (Math.random() * 2 - 1) * 10 }); }
    sim.stepOnce();
    for (const e of sim.events) if (e.t === 'ballWin') { falls++; if (Math.abs(e.x) < 3.6) pocket++; sim.apply({ c: 'ball' }); }
    sim.events.length = 0; sim.takeImpacts();
    if (s % 30 === 0) { const b = sim.serialize().balls; if (b.length) { zsum += b[2]; zn++; } }
  }
}
console.log(`dens=${dens} adamp=${adamp} r=${rad}: falls=${falls} pocket=${pocket} per-min=${(falls / (2 * secs / 60)).toFixed(2)} avgZ=${(zsum / zn).toFixed(1)}`);
