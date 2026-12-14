// スターホールへの入りやすさを測る： node scripts/holebench.ts [秒] [random|center|left|sweep] [穴の半径a] [inset]
import { MedalSim } from '../src/physics/sim.ts';
import { HOLE, LAUNCHER } from '../src/core/config.ts';

const secs = Number(process.argv[2] ?? 120);
const strategy = process.argv[3] ?? 'random';
const H = HOLE as unknown as Record<string, number>;
if (process.argv[4]) H.a = Number(process.argv[4]);
if (process.argv[5]) H.inset = Number(process.argv[5]);
if (process.argv[6]) H.rimH = Number(process.argv[6]);
if (process.argv[7]) H.rimBack = Number(process.argv[7]);

const R = (await import('@dimforge/rapier3d-simd-compat')).default;
await R.init();
const sim = new MedalSim(R as never);
sim.prewarm(220);
let fire = 0;
let launched = 0;
let holes = 0;
let wins = 0;
let lost = 0;
let teeter = 0;
const steps = Math.round(secs / sim.dt);
const t0 = performance.now();
let aim = 0;
const gaps: number[] = [];
let lastHole = 0;
for (let s = 0; s < steps; s++) {
  if ((fire -= sim.dt) <= 0) {
    fire = 0.3;
    if (strategy === 'random') aim = Math.random() * 2 - 1;
    else if (strategy === 'center') aim = (Math.random() - 0.5) * 0.15;
    else if (strategy === 'left') aim = -0.5 + (Math.random() - 0.5) * 0.15;
    else if (strategy === 'side') aim = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.4);
    else if (strategy === 'off') aim = (Math.random() < 0.5 ? -1 : 1) * (0.18 + Math.random() * 0.17);
    else aim = Math.sin(s * sim.dt * 1.3);
    sim.apply({ c: 'launch', x: aim * LAUNCHER.range });
    launched++;
  }
  sim.stepOnce();
  for (const e of sim.events) {
    if (e.t === 'hole') {
      holes++;
      gaps.push(sim.time - lastHole);
      lastHole = sim.time;
    } else if (e.t === 'win') wins++;
    else if (e.t === 'lost') lost++;
    else if (e.t === 'ballWin') sim.apply({ c: 'ball' });
  }
  sim.events.length = 0;
  sim.takeImpacts();
  const buf = new Float32Array(16);
  if (s % 6 === 0) {
    sim.writeSnapshot(new Float32Array(MedalSim.snapshotSize()));
  }
  void buf;
  if ((sim as unknown as { holeNear: number }).holeNear < HOLE.a + 0.3) teeter++;
}
const wall = (performance.now() - t0) / 1000;
gaps.sort((a, b) => a - b);
const med = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
console.log(
  `${strategy} a=${H.a} inset=${H.inset} rim=${H.rimH}+${H.rimBack} ${secs}s (wall ${wall.toFixed(0)}s): launched ${launched} hole ${holes} (${((holes / launched) * 100).toFixed(1)}%, ${(holes / (secs / 60)).toFixed(1)}/min, median gap ${med.toFixed(1)}s) wins ${wins} (${((wins / launched) * 100).toFixed(0)}%) lost ${lost} (${((lost / launched) * 100).toFixed(0)}%) teeter ${((teeter / steps) * 100).toFixed(0)}% coins ${sim.coinCount}`,
);
