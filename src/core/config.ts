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
  slotInner: 10, // 横穴の内側の端 |x|
  wallTop: 22,
} as const;

/** プッシャー（前後に動く台） */
export const PUSHER = {
  halfW: 11.96,
  h: 4.6, // 正面に丸い穴があくので、メダルの直径（2.4）より高い
  depth: 16,
  gapBelow: 0.02,
  frontMid: -5,
  stroke: 3.2, // 振幅（前面は -8.2〜-1.8 を往復）
  period: 4.2,
  periodFever: 3.0,
} as const;

export const PUSHER_TOP = PUSHER.gapBelow + PUSHER.h;
/**
 * 台の形の版。形を変えて、前のセーブのメダルの位置が合わなくなるときに上げる（直し方は save.ts の fitField）。
 * 1：プッシャーの高さ 2.6、穴は上面 ／ 2：プッシャーの高さ 4.6、穴は正面
 */
export const FIELD_SHAPE = 2;
/** 奥の壁の下端（プッシャー上面との隙間はメダルの厚みより狭い） */
export const BACKWALL_BOTTOM = PUSHER_TOP + 0.12;

/**
 * スターホール：プッシャーの正面のまん中にあいた、手前を向いた丸い穴。ここに入ったメダルでスロットが回る。
 * プッシャーが引いたとき、レールから転がってきたメダルが立ったまま飛びこむと入る。台に寝ているメダルは、口で止まって入らない。
 * 物理の穴は八角形、見た目は丸。プッシャーといっしょに前後に動く。
 */
export const HOLE = {
  /** 八角形の内側の半径 */
  a: 1.8,
  /** 見た目の半径 */
  r: 1.85,
  /** 床から穴の中心までの高さ（穴の下のふちは cy - a） */
  cy: 2.15,
  /** 穴の奥行き */
  depth: 3.6,
  /** ふちの手前の坂の長さと、幅の半分 */
  tongue: 0.7,
  tongueW: 1.2,
  /** 入ったメダルが、台の奥から戻ってくるまでの秒数 */
  returnDelay: 1.2,
} as const;

/**
 * 左右のレール：メダルを立てたまま転がす腕。付け根は左右の壁の上、先はまん中を向く。
 * ねらいに合わせて向きが変わり、先から飛び出したメダルは、あとは物理にまかせる。
 * 先は上段（プッシャーの上面）より高く、プッシャーが手前に出たときの正面の少し上にある。だから、同じねらいでも
 * 「出ているときに撃つと上段に乗る・引いているときに撃つと穴の前へ落ちる」と、撃つ時期で行き先が分かれる
 */
export const ARM = {
  pivotX: 12.4,
  pivotY: 8.6,
  pivotZ: 7.5,
  /** 付け根から先までの長さ */
  len: 12,
  /** 下りの傾き（ラジアン） */
  slope: 0.17,
  /** 付け根と先での速さ（cm/s）。先の速さは、メダルの星の模様が逆に回って見えない上限（約 43）より遅くする */
  v0: 8,
  v1: 40,
  /** ねらった x を合わせる奥行き（プッシャーが引いてくるときの、正面のあたり） */
  aimZ: -6.8,
  /** ねらえる範囲（|x|） */
  range: 9.2,
  /** まん中からこの範囲は、左右のレールを交互に使う */
  both: 2.6,
  /**
   * 飛び出すときのばらつき：向き（ラジアン）・速さ（割合）・横への傾き（ラジアン）・回転（rad/s）。
   * 同じねらいでも、まっすぐ行ったり、曲がったり、ふらついたりする。まん中を押しっぱなしで約1割が穴に入る強さ
   */
  noiseYaw: 0.12,
  noiseV: 0.1,
  noiseLean: 0.24,
  noiseSpin: 2,
  /** レールを振った勢いのうち、メダルに乗る分の上限（cm/s） */
  swing: 14,
} as const;

/** 払い出しメダルが落ちてくる位置（プッシャーの上の奥。スターホールには直接入らない） */
export const PAYOUT_DROP = { y: 10.5, z: -13.7, xRange: 9 } as const;

/** ボールが現れる場所（台の上の空中。ここから手前のフィールドに落ちる） */
export const BALL_DROP = { y: 13, z0: 2, z1: 4.5, xRange: 5 } as const;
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
