// 物理ワーカーとメインスレッドのやりとりの型。

/** 物理側で起きたこと（ゲームロジックへ渡す） */
export type SimEvent =
  | { t: 'win'; kind: number; x: number } // 手前に落ちた＝獲得
  | { t: 'lost'; kind: number; x: number } // 横穴に落ちた
  | { t: 'hole'; x: number } // スターホールに入った
  | { t: 'ballWin'; x: number } // ボールが手前に落ちた
  | { t: 'escape'; kind: number; ball: boolean }; // 物理の破綻で台の外に出た（返却する）

/** ゲームロジックから物理への命令 */
export type SimCommand =
  | { c: 'launch'; x: number; kind?: number }
  | { c: 'payout'; n: number; silver?: number; interval?: number }
  /** 上から降らせる。delay 秒後から interval ごとに1枚 */
  | { c: 'rain'; n: number; interval: number; silver?: number; delay?: number }
  /** ボールを出す。位置を省くとでたらめ */
  | { c: 'ball'; x?: number; z?: number; delay?: number }
  | { c: 'fever'; on: boolean }
  | { c: 'reset'; coins: number };

/** 保存用の台の状態 */
export interface FieldSave {
  /** x,y,z,qx,qy,qz,qw,kind を並べたもの */
  coins: number[];
  /** x,y,z,qx,qy,qz,qw を並べたもの */
  balls: number[];
  pusherPhase: number;
  /** まだ落としていない払い出しメダル */
  pending: number;
}

export interface InitOptions {
  field?: FieldSave | null;
  prewarmCoins: number;
}

export type ToWorker =
  | { type: 'init'; opts: InitOptions; simd: boolean }
  | { type: 'step'; dt: number; cmds: SimCommand[]; recycle?: ArrayBuffer }
  | { type: 'save'; id: number }
  | { type: 'pause'; paused: boolean };

export type FromWorker =
  | { type: 'ready'; field: FieldSave; info: string }
  | { type: 'frame'; buf: ArrayBuffer; events: SimEvent[]; impacts: number[] }
  | { type: 'saved'; id: number; field: FieldSave }
  | { type: 'error'; message: string };

/** スナップショットの先頭に入る値の位置 */
export const H = {
  time: 0,
  pusherFront: 1,
  /** スターホールのふちに一番近いメダルの、穴の中心からの距離（動いているものだけ。なければ 99） */
  holeNear: 2,
  /** あき */
  spare: 3,
  guard: 4,
  nCoins: 5,
  nBalls: 6,
  stepMs: 7,
  queue: 8,
  awake: 9,
  size: 12,
} as const;
/** 1個あたりの値の数：kind(id), x,y,z, qx,qy,qz,qw */
export const STRIDE = 8;
