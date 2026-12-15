// 物理ワーカーとメインスレッドのやりとりの型。

/** 物理側で起きたこと（ゲームロジックへ渡す） */
export type SimEvent =
  | { t: 'win'; kind: number; x: number } // 手前に落ちた＝獲得
  | { t: 'lost'; kind: number; x: number } // 横穴に落ちた
  | { t: 'hole'; x: number; y: number; rolled: boolean } // スターホールに入った（rolled：レールから転がってきてそのまま入った）
  | { t: 'near'; x: number; y: number } // 転がってきて、穴のすぐそばまで行ったのに入らなかった
  | { t: 'fall'; x: number } // 上段（プッシャーの上）から下段へ落ちた
  | { t: 'ballWin'; x: number } // ボールが手前に落ちた
  | { t: 'escape'; kind: number; ball: boolean }; // 物理の破綻で台の外に出た（返却する）

/** ゲームロジックから物理への命令 */
export type SimCommand =
  /** レールから1枚転がす。x（ねらう場所）を省くと、いまのねらい。side は使うレール（-1 左・1 右。省くと x から決める） */
  | { c: 'launch'; x?: number; kind?: number; side?: -1 | 1 }
  /** レールの向きを変える（プッシャーの正面のどこをねらうか） */
  | { c: 'aim'; x: number }
  | { c: 'payout'; n: number; silver?: number; interval?: number }
  /** 上から降らせる。delay 秒後から interval ごとに1枚 */
  | { c: 'rain'; n: number; interval: number; silver?: number; delay?: number }
  /** ボールを出す。位置を省くとでたらめ */
  | { c: 'ball'; x?: number; z?: number; delay?: number }
  | { c: 'fever'; on: boolean }
  | { c: 'reset'; coins: number };

/** 保存用の台の状態 */
export interface FieldSave {
  /** 台の形の版（config.ts の FIELD_SHAPE） */
  shape: number;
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
  /** いま転がってきたメダルのうち、穴に一番近いものの、穴の中心からの距離（なければ 99） */
  holeNear: 2,
  /** レールの上のメダルの数（メダルの並びの先頭に入っている） */
  rolling: 3,
  guard: 4,
  nCoins: 5,
  nBalls: 6,
  stepMs: 7,
  queue: 8,
  awake: 9,
  /** 左右のレールの向き */
  yawL: 10,
  yawR: 11,
  size: 12,
} as const;
/** 1個あたりの値の数：kind(id), x,y,z, qx,qy,qz,qw */
export const STRIDE = 8;
/** メダルの kind にこれが足してあれば「いま転がっているメダル」（光の尾をつける） */
export const COIN_ROLLING = 8;
/** レールの上に同時にのるメダルの上限 */
export const MAX_ROLLERS = 24;
