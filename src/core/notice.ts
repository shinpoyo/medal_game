// 予告演出の抽選（保留の色・流れ星・カットイン・役物・台フラッシュ）。
// 先にスロットの結果を決め、その結果に合わせて「どれくらい派手に見せるか」を選ぶ。払い出しには関係しない。
import {
  CUTIN_WEIGHTS,
  FLASH_P,
  GIMMICK_P,
  HOLD_CHANGE,
  HOLD_COLOR_WEIGHTS,
  STAR_WEIGHTS,
} from './balance.ts';
import type { Rng } from './rng.ts';
import { outcomeTier, pickWeighted, type SpinResult } from './slot.ts';

export type HoldColor = 'white' | 'blue' | 'green' | 'red' | 'gold' | 'rainbow';
export const HOLD_COLORS: readonly HoldColor[] = ['white', 'blue', 'green', 'red', 'gold', 'rainbow'];

export type CutinColor = 'none' | Exclude<HoldColor, 'white'>;
const CUTIN_COLORS: readonly CutinColor[] = ['none', 'blue', 'green', 'red', 'gold', 'rainbow'];

export interface SpinPlan {
  /** 保留の色（回るときの色） */
  color: HoldColor;
  /** 保留に入ったときに見せる色。color とちがえば、回るときに変わる（保留変化） */
  firstColor: HoldColor;
  /** 流れ星予告の数（0〜3） */
  stars: number;
  /** リーチ中のカットイン */
  cutin: CutinColor;
  /** ほしの役物が液晶の前に落ちてくる */
  gimmick: boolean;
  /** 台が虹色に光る（大当たり確定） */
  flash: boolean;
}

/** 予告の表の行（balance.ts の表の説明と同じ順） */
export function noticeRow(r: SpinResult): number {
  const tier = outcomeTier(r.outcome);
  if (tier === 0) {
    if (r.reach === 'none') return 0;
    return r.reach === 'normal' ? 1 : r.reach === 'comet' ? 2 : 3;
  }
  return tier + 3;
}

export function planSpin(rng: Rng, r: SpinResult): SpinPlan {
  const row = noticeRow(r);
  const ci = pickWeighted(rng, HOLD_COLOR_WEIGHTS[row]);
  const color = HOLD_COLORS[ci];
  let firstColor = color;
  if (ci > 0 && rng() < HOLD_CHANGE) {
    // ひとつ下か、白で入る
    firstColor = HOLD_COLORS[rng() < 0.5 ? 0 : ci - 1];
  }
  const stars = pickWeighted(rng, STAR_WEIGHTS[row]);
  const cutin = r.reach === 'none' ? 'none' : CUTIN_COLORS[pickWeighted(rng, CUTIN_WEIGHTS[row])];
  const gimmick = (r.reach === 'comet' || r.reach === 'nova') && rng() < GIMMICK_P[row];
  const flash = rng() < FLASH_P[row];
  return { color, firstColor, stars, cutin, gimmick, flash };
}

/** 色の強さ（白 0 〜 虹 5） */
export function colorRank(c: HoldColor | CutinColor): number {
  if (c === 'none') return -1;
  return HOLD_COLORS.indexOf(c);
}
