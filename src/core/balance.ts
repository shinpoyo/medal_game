// ゲームバランスの数字はすべてここ。変えたら `npm run sim` で確かめる。

export const START_CREDITS = 100;
export const FIRE_INTERVAL = 0.4; // 秒（押しっぱなしで 2.5 枚/秒。1枚ずつ目で追える速さ）
export const FIRE_INTERVAL_FEVER = 0.28;
export const MAX_HOLDS = 4;
/** 穴に入ってから、星が液晶まで飛んで保留がともるまで（秒） */
export const HOLD_FLIGHT = 0.55;
/** つづけて入ったとみなす間（秒）。見た目だけ */
export const COMBO_WINDOW = 2.4;

export const JP_BASE = 300;
export const JP_PER_LAUNCH = 0.12;
export const JP_MAX = 9999;
/** 保留がいっぱいのときに穴に入ると、ジャックポットに足す枚数 */
export const JP_PER_FULL_HOLE = 1;

export const DAILY_BONUS = 100;
export const RESCUE_AMOUNT = 30;
export const RESCUE_BELOW = 5;
export const RESCUE_COOLDOWN = 120; // 秒

/** 払い出しのうち、物理のメダルとして台に落とす上限（残りは直接クレジットへ） */
export const PHYSICAL_PAYOUT_CAP = 40;

export const FEVER = {
  duration: 30,
  extend: 10,
  rainCoins: 36, // フィーバー中に降らせるメダル
  rainExtend: 12,
  bonus: 10,
} as const;

/** 流星群：メダルが流れ星といっしょに降ってくる（スロットの「流れ星」・ビンゴ全部そろい） */
export const METEOR = {
  gold: 12,
  silver: 2,
  /** 演出が始まってから降り始めるまで（秒） */
  delay: 1.3,
  interval: 0.13,
} as const;

/**
 * 星なだれ：上段（プッシャーの上）から下段へ、続けてたくさん落ちるとボーナス。落ちた枚数に合わせて、星のメダルが下段に降る。
 * 上段をメダルでいっぱいにしておくと、払い出しが落ちてきたときに起きやすい。
 * ボーナスを上段に落とすと、それがまた次のなだれを起こして止まらなくなるので、下段に降らせる
 */
export const AVALANCHE = {
  /** この枚数から「星なだれ」 */
  min: 15,
  /** この枚数から、続けて落ちている数を画面に出す（「あと少し！」がわかるように） */
  show: 8,
  /** 次の1枚が落ちるまで、続いているとみなす秒数 */
  gap: 0.6,
  /** 落ちた枚数のうち、ボーナスで降ってくる割合（切り捨て） */
  rate: 0.5,
  /** ボーナスが降りはじめるまでと、1枚ごとの秒数 */
  delay: 0.25,
  interval: 0.1,
} as const;

/** スタービンゴ（スターホールに入ると、ときどき盤のルーレットが回って 3×3 のどこかが光る） */
export const BINGO = {
  /** 穴に入ったとき、ビンゴのルーレットが回る確率 */
  drawP: 0.2,
  /** 1列そろうごとの払い出し */
  linePay: 2,
  /** 全部そろうと流星群（それとは別のおまけ） */
  fullBonus: 0,
} as const;

/** スロットの役 */
export type Outcome = 'lose' | 'cherry' | 'bell' | 'gem' | 'ball' | 'meteor' | 'fever' | 'jpc';

export interface OddsRow {
  outcome: Outcome;
  /** 1回転あたりの確率 */
  p: number;
}

export const ODDS_NORMAL: readonly OddsRow[] = [
  { outcome: 'jpc', p: 1 / 350 },
  { outcome: 'fever', p: 1 / 250 },
  { outcome: 'meteor', p: 1 / 120 },
  { outcome: 'ball', p: 1 / 90 },
  { outcome: 'gem', p: 1 / 50 },
  { outcome: 'bell', p: 1 / 22 },
  { outcome: 'cherry', p: 1 / 12 },
];

export const ODDS_FEVER: readonly OddsRow[] = [
  { outcome: 'jpc', p: 1 / 100 },
  { outcome: 'fever', p: 1 / 35 },
  { outcome: 'meteor', p: 1 / 30 },
  { outcome: 'ball', p: 1 / 35 },
  { outcome: 'gem', p: 1 / 12 },
  { outcome: 'bell', p: 1 / 8 },
  { outcome: 'cherry', p: 1 / 5 },
];

/** 役ごとの払い出し（メダル枚数） */
export const PAYOUT: Record<Outcome, number> = {
  lose: 0,
  cherry: 2,
  bell: 5,
  gem: 10,
  ball: 5,
  meteor: 0, // 流星群で降ってくる分が払い出し
  fever: FEVER.bonus,
  jpc: 0,
};
/** ボールが台に満杯のときにボールの代わりに払う枚数 */
export const BALL_FULL_PAYOUT = 20;
/** ボールがポケット以外から落ちたときのおまけ */
export const BALL_SIDE_BONUS = 3;
/** いつものボールが落ちてから、次のボールの門が開くまで（秒） */
export const BALL_RETURN = 12;

/**
 * リーチの種類の出やすさ [ノーマル, コメット, スーパーノヴァ]。役の強さ（0〜4）ごと。
 * ハズレ（0）は、リーチになったときの内訳。
 */
export const REACH_WEIGHTS: readonly (readonly [number, number, number])[] = [
  [66, 22, 12], // ハズレ
  [85, 12, 3], // チェリー・ベル
  [60, 30, 10], // ダイヤ
  [20, 45, 35], // ボール・流れ星
  [5, 25, 70], // フィーバー・王冠
];
/** ハズレのときにリーチになる確率 */
export const FAKE_REACH = 0.24;

// ---------------------------------------------------------------------
// 予告（見た目だけ。払い出しには関係しない）。役の強さが高いほど派手なものが出やすい。
// 表の行： 0 ハズレ, 1 ハズレ+ノーマル, 2 ハズレ+コメット, 3 ハズレ+スーパーノヴァ, 4 チェリー・ベル, 5 ダイヤ, 6 ボール・流れ星, 7 フィーバー・王冠

/** 保留の色 [白, 青, 緑, 赤, 金, 虹]。虹は大当たり（フィーバー・王冠）だけ */
export const HOLD_COLOR_WEIGHTS: readonly (readonly number[])[] = [
  [92, 7, 1, 0, 0, 0],
  [76, 18, 5, 1, 0, 0],
  [58, 25, 12, 5, 0, 0],
  [45, 26, 17, 11, 1, 0],
  [80, 15, 4.5, 0.5, 0, 0],
  [56, 26, 13, 5, 0, 0],
  [36, 26, 20, 15, 3, 0],
  [16, 14, 20, 30, 13, 7],
];
/** 白以外の保留が「白（ひとつ下の色）で入って、回るときに変わる」確率 */
export const HOLD_CHANGE = 0.4;
/** 流れ星予告の数 [0, 1, 2, 3] */
export const STAR_WEIGHTS: readonly (readonly number[])[] = [
  [90, 9, 1, 0],
  [75, 18, 6, 1],
  [62, 24, 11, 3],
  [55, 26, 14, 5],
  [78, 17, 5, 0],
  [55, 28, 13, 4],
  [38, 28, 22, 12],
  [22, 24, 27, 27],
];
/** リーチ中のカットイン [なし, 青, 緑, 赤, 金, 虹] */
export const CUTIN_WEIGHTS: readonly (readonly number[])[] = [
  [100, 0, 0, 0, 0, 0],
  [62, 26, 10, 2, 0, 0],
  [48, 30, 16, 6, 0, 0],
  [40, 30, 19, 10, 1, 0],
  [55, 30, 12, 3, 0, 0],
  [42, 30, 19, 9, 0, 0],
  [28, 22, 24, 21, 5, 0],
  [14, 10, 18, 32, 18, 8],
];
/** ほしの役物（液晶の前に大きな星が落ちてくる）。コメット・スーパーノヴァリーチのときだけ */
export const GIMMICK_P: readonly number[] = [0, 0, 0.02, 0.05, 0.03, 0.08, 0.3, 0.55];
/** 台が虹色に光る（プレミア）。大当たりのときだけ */
export const FLASH_P: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0.06];

/** JPチャンスのルーレット（時計回りの並び） */
export type JpPocket = number | 'JP';
export const JP_WHEEL: readonly JpPocket[] = ['JP', 10, 20, 5, 30, 10, 50, 5, 20, 10, 100, 5];
/** 各ポケットの重み。ボールで入るチャンス（ふつう）と、スロットの王冠で入るチャンス（スーパー） */
export const JP_WEIGHTS: readonly number[] = [0.25, 1.4, 1, 3, 0.6, 1.4, 0.4, 3, 1, 1.4, 0.15, 3];
export const JP_WEIGHTS_SUPER: readonly number[] = [2.2, 1.2, 1, 1.4, 0.8, 1.2, 0.6, 1.4, 1, 1.2, 0.3, 1.4];

/** レベル */
export function expToNext(level: number): number {
  return 60 + level * 30;
}
export function levelReward(level: number): number {
  return 3 + level;
}
