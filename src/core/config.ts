// ゲーム全体で共有する定数。単位は「cm」相当（メダルの直径 = 2.4）。
// 物理（ワーカー）・ゲームロジック・描画のすべてがここを参照する。

export const GAME_ID = 'medal_game';
export const GAME_NAME = 'ほしくずプッシャー';
export const STORAGE_PREFIX = 'medal_game.';

/** 重力（cm/s²）。実物の 0.8 倍で、落下が少しだけ見やすい。 */
export const GRAVITY = -785;
/** 物理の固定ステップ（秒） */
export const PHYSICS_DT = 1 / 60;

export const COIN = {
  r: 1.2,
  hh: 0.15, // 厚みの半分
  density: 1.0,
  friction: 0.28,
  restitution: 0.08,
} as const;

export const BALL = {
  r: 1.9,
  density: 0.45,
  friction: 0.6,
  restitution: 0.2,
  linDamp: 0.3,
  angDamp: 3.0,
} as const;

/** フィールド（台）の寸法 */
export const FIELD = {
  halfW: 12, // 内側の半幅（側壁は ±12）
  backZ: -16, // 奥の壁の前面
  frontZ: 10, // 手前の落とし口
  slotZ0: 3, // 横の落とし穴が始まる z
  slotInner: 10.5, // 横穴の内側の端 |x|
  wallTop: 22,
} as const;

/** プッシャー（前後に動く台） */
export const PUSHER = {
  halfW: 11.96,
  h: 2.6,
  depth: 16,
  gapBelow: 0.02,
  frontMid: -5, // 前面の中心位置
  stroke: 3, // 振幅（前面は -8〜-2 を往復）
  period: 4.2,
  periodFever: 3.0,
} as const;

export const PUSHER_TOP = PUSHER.gapBelow + PUSHER.h;
/** 奥の壁の下端（プッシャー上面との隙間はメダルの厚みより狭い） */
export const BACKWALL_BOTTOM = PUSHER_TOP + 0.12;

/**
 * スターホール：プッシャーの上、手前のまん中にあいた穴。ここに落ちたメダルでスロットが回る。
 * 発射口からは遠いので、ねらっても直接は入らない。奥から押されてきたメダルが、
 * ふちで止まるか・落ちるか、で入る。物理の穴は八角形、見た目は丸。プッシャーといっしょに前後に動く。
 */
export const HOLE = {
  /** 八角形の内側の半径（ここより中にメダルの中心が来ると落ちる） */
  a: 1.4,
  /** 見た目の半径 */
  r: 1.45,
  /** プッシャーの前面から穴の中心まで */
  inset: 2.0,
  /** 穴のまわりの、少し盛り上がったふち（高さ・幅）。ここで止まるか、こえて落ちるか */
  rimH: 0.5,
  rimT: 0.32,
  /** ふちの奥側だけ高くする分（奥から押されてくるメダルを左右に流す。まっすぐ押されたメダルは入りにくい） */
  rimBack: 0.9,
  /** 入ったメダルが、プッシャーの前から出てくるまでの秒数 */
  returnDelay: 0.45,
} as const;

/** 発射機（奥の上を左右に動く） */
export const LAUNCHER = {
  y: 13.6,
  z: -14.0,
  range: 10.2,
} as const;

/** 払い出しメダルが落ちてくる位置（プッシャーの上の奥。スターホールには直接入らない） */
export const PAYOUT_DROP = { y: 10.5, z: -13.7, xRange: 9 } as const;

/** ボールが現れる場所（台の上の空中。ここから手前のフィールドに落ちる） */
export const BALL_DROP = { y: 13, z0: 0, z1: 2.5, xRange: 5 } as const;
/** ボールが現れる前の演出の時間（秒） */
export const BALL_INTRO = 1.5;

export const LIMITS = {
  maxCoins: 400,
  maxBalls: 2,
} as const;

/** 手前中央のボールポケット：ここから落ちたボールだけがJPチャンスになる */
export const BALL_POCKET = { halfW: 2.2 } as const;

/** 判定の高さ：これより下に落ちたら「獲得」or「ロスト」 */
export const SCORE_Y = -0.6;
/** これより下に落ちたら物理から取り除く */
export const REMOVE_Y = -9;

export const COIN_KIND = {
  gold: 0,
  silver: 1,
} as const;
/** メダルの種類ごとの価値（クレジット） */
export const COIN_VALUE = [1, 5] as const;
