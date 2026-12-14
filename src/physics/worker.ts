// 物理専用の Web Worker。描画（メインスレッド）と並行して計算する。
import { createHost } from './host.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

const scope = self as unknown as {
  postMessage(m: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

const handle = createHost((m, transfer) => scope.postMessage(m, transfer ?? []));
scope.onmessage = (e) => {
  void handle(e.data);
};
