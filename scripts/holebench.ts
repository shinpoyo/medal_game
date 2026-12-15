// レールから転がしたメダルが、スターホールにどれくらい入るかを測る。
//   node scripts/holebench.ts [秒] [random|center|timed|side|sweep|left]
//   random：でたらめに左右 / center：まん中ばかり / timed：まん中で、穴に入りやすいときだけ撃つ
//   timed=0.6-0.75 のように、撃つところを1往復の中で決められる（0.5 = まん中を奥へ、0.75 = いちばん奥、0.25 = いちばん手前）
//   数字をその場で変える：SET='{"HOLE":{"a":1.8},"ARM":{"v1":36}}'
import * as config from '../src/core/config.ts';

if (process.env.SET) {
  for (const [k, v] of Object.entries(JSON.parse(process.env.SET) as Record<string, object>))
    Object.assign((config as unknown as Record<string, object>)[k], v);
}
const { MedalSim, pusherFrontAt } = await import('../src/physics/sim.ts');
const { FIRE_INTERVAL } = await import('../src/core/balance.ts');
const { SHOT, inTurn } = await import('../src/core/arm.ts');
const { ARM, HOLE } = config;

const secs = Number(process.argv[2] ?? 120);
const [strategy, window] = (process.argv[3] ?? 'random').split('=');
const range = window ? (window.split('-').map(Number) as [number, number]) : SHOT.hole;
const R = (await import('@dimforge/rapier3d-simd-compat')).default;
await R.init();
const sim = new MedalSim(R as never);
sim.prewarm(220);

let fire = 0;
let launched = 0;
let rolled = 0;
let piled = 0;
let near = 0;
let wins = 0;
let lost = 0;
let escapes = 0;
let balls = 0;
let aim = 0;
const gaps: number[] = [];
let lastHole = 0;
/** 入ったときのプッシャーの位置（引いているほど小さい） */
const fronts: number[] = [];
const steps = Math.round(secs / sim.dt);
const t0 = performance.now();
for (let s = 0; s < steps; s++) {
  fire -= sim.dt;
  const turn = (sim.pusherPhase / (Math.PI * 2)) % 1;
  const ready = strategy !== 'timed' || inTurn(turn, range);
  if (fire <= 0 && ready) {
    fire = FIRE_INTERVAL;
    if (strategy === 'random') aim = Math.random() * 2 - 1;
    else if (strategy === 'center' || strategy === 'timed') aim = (Math.random() - 0.5) * 0.1;
    else if (strategy === 'left') aim = -0.4 + (Math.random() - 0.5) * 0.1;
    else if (strategy === 'side') aim = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
    else aim = Math.sin(s * sim.dt * 1.3);
    sim.apply({ c: 'launch', x: aim * ARM.range });
    launched++;
  }
  sim.stepOnce();
  for (const e of sim.events) {
    if (e.t === 'hole') {
      if (e.rolled) rolled++;
      else piled++;
      gaps.push(sim.time - lastHole);
      lastHole = sim.time;
      fronts.push(pusherFrontAt(sim.pusherPhase));
    } else if (e.t === 'near') near++;
    else if (e.t === 'win') wins++;
    else if (e.t === 'lost') lost++;
    else if (e.t === 'escape') escapes++;
    else if (e.t === 'ballWin') {
      balls++;
      sim.apply({ c: 'ball' });
    }
  }
  sim.events.length = 0;
  sim.takeImpacts();
}
const wall = (performance.now() - t0) / 1000;
gaps.sort((a, b) => a - b);
fronts.sort((a, b) => a - b);
const med = (a: number[]) => (a.length ? a[Math.floor(a.length / 2)] : 0);
const pc = (n: number) => `${((n / launched) * 100).toFixed(1)}%`;
console.log(
  `${process.argv[3] ?? strategy} ${process.env.SET ?? ''} ${secs}s (wall ${wall.toFixed(0)}s, a=${HOLE.a} cy=${HOLE.cy}): launched ${launched} | hole ${pc(rolled + piled)} (転がってきたのではない ${piled} 枚、めりこみ ${sim.strays} 枚、${((rolled + piled) / (secs / 60)).toFixed(1)}/min, gap ${med(gaps).toFixed(1)}s, front ${med(fronts).toFixed(1)}) | near ${pc(near)} | win ${pc(wins)} lost ${pc(lost)} esc ${escapes} | balls ${balls} coins ${sim.coinCount}`,
);
