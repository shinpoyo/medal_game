// 物理の「受け手」。Web Worker の中でも、メインスレッドでも同じコードで動く。
import type { FromWorker, ToWorker } from './protocol.ts';
import { MedalSim, type RapierModule } from './sim.ts';

type Post = (m: FromWorker, transfer?: Transferable[]) => void;

/** WebAssembly SIMD が使えるか（wasm-feature-detect と同じ小さなモジュールで確かめる） */
export function simdSupported(): boolean {
  try {
    return WebAssembly.validate(
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
    );
  } catch {
    return false;
  }
}

async function loadRapier(simd: boolean): Promise<{ R: RapierModule; info: string }> {
  if (simd) {
    try {
      const R = (await import('@dimforge/rapier3d-simd-compat')).default as unknown as RapierModule;
      await R.init();
      return { R, info: `rapier ${R.version()} simd` };
    } catch (e) {
      console.warn('SIMD 版の読み込みに失敗。通常版を使います', e);
    }
  }
  const R = (await import('@dimforge/rapier3d-compat')).default as unknown as RapierModule;
  await R.init();
  return { R, info: `rapier ${R.version()}` };
}

export function createHost(post: Post) {
  let sim: MedalSim | null = null;
  const pool: ArrayBuffer[] = [];
  const size = MedalSim.snapshotSize() * 4;

  return async function handle(m: ToWorker) {
    try {
      switch (m.type) {
        case 'init': {
          const { R, info } = await loadRapier(m.simd);
          sim = new MedalSim(R);
          const field = m.opts.field;
          if (field && field.coins.length > 0) sim.load(field);
          else sim.prewarm(m.opts.prewarmCoins);
          post({ type: 'ready', field: sim.serialize(), info });
          break;
        }
        case 'step': {
          if (!sim) return;
          if (m.recycle && m.recycle.byteLength === size) pool.push(m.recycle);
          for (const c of m.cmds) sim.apply(c);
          sim.advance(m.dt);
          const buf = pool.pop() ?? new ArrayBuffer(size);
          sim.writeSnapshot(new Float32Array(buf));
          const events = sim.events;
          sim.events = [];
          post({ type: 'frame', buf, events, impacts: sim.takeImpacts() }, [buf]);
          break;
        }
        case 'save': {
          if (!sim) return;
          post({ type: 'saved', id: m.id, field: sim.serialize() });
          break;
        }
        case 'pause':
          break;
      }
    } catch (err) {
      post({ type: 'error', message: err instanceof Error ? `${err.message}\n${err.stack}` : String(err) });
    }
  };
}
