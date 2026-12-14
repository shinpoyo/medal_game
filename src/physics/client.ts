// メインスレッド側の窓口。ふだんは Web Worker で物理を動かし、使えないときは同じスレッドで動かす。
import type { FieldSave, FromWorker, InitOptions, SimCommand, SimEvent, ToWorker } from './protocol.ts';

export type FrameHandler = (events: SimEvent[], impacts: number[]) => void;

export class PhysicsClient {
  /** 最新のスナップショット（描画用） */
  latest: Float32Array | null = null;
  info = '';
  mode: 'worker' | 'local' = 'worker';
  onFrame: FrameHandler = () => {};
  onError: (msg: string) => void = (m) => console.error(m);

  private worker: Worker | null = null;
  private localHandle: ((m: ToWorker) => Promise<void>) | null = null;
  private cmds: SimCommand[] = [];
  private pendingDt = 0;
  private waiting = false;
  private recycle: ArrayBuffer | null = null;
  private readyResolve: ((v: { field: FieldSave; info: string }) => void) | null = null;
  private saveId = 0;
  private saveWaiters = new Map<number, (f: FieldSave) => void>();
  /** 最後にフレームが届いた時刻（ms） */
  lastFrameAt = 0;

  async init(opts: InitOptions): Promise<{ field: FieldSave; info: string }> {
    const { simdSupported } = await import('./host.ts');
    const simd = simdSupported();
    const ready = new Promise<{ field: FieldSave; info: string }>((res) => (this.readyResolve = res));
    let started = false;
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
      this.worker.onerror = (e) => {
        console.warn('physics worker error', e);
        if (!started) void this.fallback(opts, simd);
      };
      this.post({ type: 'init', opts, simd });
    } catch (e) {
      console.warn('Worker が使えないので同じスレッドで物理を動かします', e);
      await this.fallback(opts, simd);
    }
    // 一定時間たっても準備できなければ、同じスレッドに切り替える
    const timer = setTimeout(() => {
      if (!started) void this.fallback(opts, simd);
    }, 15000);
    const r = await ready;
    started = true;
    clearTimeout(timer);
    this.info = `${r.info} (${this.mode})`;
    return r;
  }

  private async fallback(opts: InitOptions, simd: boolean) {
    if (this.mode === 'local') return;
    this.mode = 'local';
    this.worker?.terminate();
    this.worker = null;
    const { createHost } = await import('./host.ts');
    this.localHandle = createHost((m) => {
      // ワーカーと同じく「あとで届く」ようにする
      queueMicrotask(() => this.receive(m));
    });
    this.post({ type: 'init', opts, simd });
  }

  private post(m: ToWorker, transfer: Transferable[] = []) {
    if (this.worker) this.worker.postMessage(m, transfer);
    else if (this.localHandle) void this.localHandle(m);
  }

  private receive(m: FromWorker) {
    switch (m.type) {
      case 'ready':
        this.readyResolve?.({ field: m.field, info: m.info });
        this.readyResolve = null;
        break;
      case 'frame': {
        // 前のバッファは次の step で返す
        if (this.latest) this.recycle = this.latest.buffer as ArrayBuffer;
        this.latest = new Float32Array(m.buf);
        this.waiting = false;
        this.lastFrameAt = performance.now();
        this.onFrame(m.events, m.impacts);
        break;
      }
      case 'saved': {
        const w = this.saveWaiters.get(m.id);
        this.saveWaiters.delete(m.id);
        w?.(m.field);
        break;
      }
      case 'error':
        this.onError(m.message);
        break;
    }
  }

  send(cmd: SimCommand) {
    this.cmds.push(cmd);
  }

  /** 毎フレーム呼ぶ。前の計算が終わっていなければ時間をためておく */
  step(dt: number) {
    this.pendingDt += dt;
    if (this.waiting) {
      // 長く返事がないとき（タブ切り替えなど）は待つのをやめる
      if (performance.now() - this.lastFrameAt < 1000) return;
    }
    const cmds = this.cmds;
    this.cmds = [];
    const recycle = this.recycle;
    this.recycle = null;
    const msg: ToWorker = { type: 'step', dt: Math.min(this.pendingDt, 0.1), cmds, recycle: recycle ?? undefined };
    this.pendingDt = 0;
    this.waiting = true;
    if (this.worker && recycle) this.post(msg, [recycle]);
    else this.post(msg);
  }

  requestSave(): Promise<FieldSave> {
    const id = ++this.saveId;
    return new Promise((res) => {
      this.saveWaiters.set(id, res);
      this.post({ type: 'save', id });
    });
  }
}
