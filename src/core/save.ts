// セーブデータ（localStorage）。キーはゲームの id で始める。
import { JP_BASE, START_CREDITS } from './balance.ts';
import { BALL, COIN, FIELD_SHAPE, PUSHER_TOP, STORAGE_PREFIX } from './config.ts';
import type { FieldSave } from '../physics/protocol.ts';

export type Quality = 'auto' | 'high' | 'medium' | 'low';

/** 画質の自動調整の結果。次に遊ぶとき、はじめからこの画質にする */
export interface Tuned {
  quality: 'high' | 'medium';
  /** 解像度の倍率 */
  scale: number;
  /** 調べはじめた時刻。古くなったら調べなおす */
  at: number;
}

/** 自動調整の結果を使うのは7日まで。たまたま重かった日の画質が、ずっと残らないように */
export function freshTuned(t: Tuned | null, now: number): Tuned | null {
  return t && now >= t.at && now - t.at < 7 * 86400e3 ? t : null;
}

export interface Settings {
  bgm: number; // 0〜1
  sfx: number; // 0〜1
  vibrate: boolean;
  quality: Quality;
  showFps: boolean;
}

export interface Stats {
  launched: number;
  won: number; // 手前に落ちて獲得したメダルの枚数
  credited: number; // クレジットに入った合計
  bonus: number; // そのうち、ボーナス（毎日・無料メダル・レベルアップ）の分
  lost: number;
  /** スターホールに入った数 */
  holeIns: number;
  spins: number;
  slotWins: number;
  fevers: number;
  jpChances: number;
  jackpots: number;
  bestJackpot: number;
  ballsWon: number;
  bingoLines: number;
  bingoFull: number;
  meteors: number;
  /** 星なだれの回数と、1回でいちばん多く落とした枚数 */
  avalanches: number;
  bestAvalanche: number;
  maxCredits: number;
  playSec: number;
}

export interface SaveData {
  v: 1;
  credits: number;
  jpPool: number;
  level: number;
  exp: number;
  holds: number;
  /** スタービンゴの光っているマス（ビット） */
  bingo: number;
  feverLeft: number;
  jpcQueue: number;
  jpcSuper: number;
  daily: string;
  rescueAt: number;
  /** 見たヒントのビット */
  tips: number;
  stats: Stats;
  settings: Settings;
  tuned: Tuned | null;
  field: FieldSave | null;
  savedAt: number;
}

export const SAVE_KEY = `${STORAGE_PREFIX}save`;

export function defaultStats(): Stats {
  return {
    launched: 0,
    won: 0,
    credited: 0,
    bonus: 0,
    lost: 0,
    holeIns: 0,
    spins: 0,
    slotWins: 0,
    fevers: 0,
    jpChances: 0,
    jackpots: 0,
    bestJackpot: 0,
    ballsWon: 0,
    bingoLines: 0,
    bingoFull: 0,
    meteors: 0,
    avalanches: 0,
    bestAvalanche: 0,
    maxCredits: START_CREDITS,
    playSec: 0,
  };
}

export function defaultSettings(): Settings {
  return { bgm: 0.55, sfx: 0.85, vibrate: true, quality: 'auto', showFps: false };
}

export function defaultSave(): SaveData {
  return {
    v: 1,
    credits: START_CREDITS,
    jpPool: JP_BASE,
    level: 1,
    exp: 0,
    holds: 0,
    bingo: 0,
    feverLeft: 0,
    jpcQueue: 0,
    jpcSuper: 0,
    daily: '',
    rescueAt: 0,
    tips: 0,
    stats: defaultStats(),
    settings: defaultSettings(),
    tuned: null,
    field: null,
    savedAt: 0,
  };
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;

/** 1つ目の形の台の、プッシャーの上面の高さと、正面の位置（まん中・前後に動く幅） */
const OLD_TOP = 2.62;
const OLD_MID = -5;
const OLD_STROKE = 3;

/** 前の形の台のセーブを、いまの形に合わせる：プッシャーの上にのっていたものを、高くなった分だけ持ち上げる */
function fitField(f: FieldSave): FieldSave {
  if (f.shape >= FIELD_SHAPE) return f;
  const front = OLD_MID + OLD_STROKE * Math.sin(f.pusherPhase);
  const lift = (list: number[], stride: number, r: number) =>
    list.map((v, i) => {
      if (i % stride !== 1) return v;
      const z = list[i + 1];
      return v > OLD_TOP && z < front + r ? v + PUSHER_TOP - OLD_TOP : v;
    });
  return { ...f, shape: FIELD_SHAPE, coins: lift(f.coins, 8, COIN.r), balls: lift(f.balls, 7, BALL.r) };
}

function sanitizeField(f: unknown): FieldSave | null {
  if (!f || typeof f !== 'object') return null;
  const o = f as Record<string, unknown>;
  const arr = (v: unknown, stride: number): number[] | null => {
    if (!Array.isArray(v) || v.length % stride !== 0) return null;
    for (const x of v) if (typeof x !== 'number' || !Number.isFinite(x)) return null;
    return v as number[];
  };
  const coins = arr(o.coins, 8);
  const balls = arr(o.balls, 7);
  if (!coins || !balls) return null;
  return fitField({
    shape: Math.floor(num(o.shape, 1, 1, 99)),
    coins,
    balls,
    pusherPhase: num(o.pusherPhase, 0),
    pending: Math.floor(num(o.pending, 0, 0, 500)),
  });
}

/** 壊れたデータや古いデータでも、遊べる形に直して返す */
export function parseSave(raw: string | null): SaveData {
  const d = defaultSave();
  if (!raw) return d;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw);
  } catch {
    return d;
  }
  if (!o || typeof o !== 'object') return d;
  d.credits = Math.floor(num(o.credits, d.credits, 0, 1e9));
  d.jpPool = num(o.jpPool, d.jpPool, JP_BASE, 1e6);
  d.level = Math.floor(num(o.level, 1, 1, 9999));
  d.exp = Math.floor(num(o.exp, 0, 0, 1e9));
  d.holds = Math.floor(num(o.holds, 0, 0, 4));
  d.bingo = Math.floor(num(o.bingo, 0, 0, 511));
  d.feverLeft = num(o.feverLeft, 0, 0, 600);
  d.jpcQueue = Math.floor(num(o.jpcQueue, 0, 0, 20));
  d.jpcSuper = Math.floor(num(o.jpcSuper, 0, 0, 20));
  d.daily = typeof o.daily === 'string' ? o.daily : '';
  d.rescueAt = num(o.rescueAt, 0, 0);
  d.tips = Math.floor(num(o.tips, 0, 0, 2 ** 30));
  d.savedAt = num(o.savedAt, 0, 0);
  const st = (o.stats ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(d.stats) as (keyof Stats)[]) d.stats[k] = num(st[k], d.stats[k], 0);
  const se = (o.settings ?? {}) as Record<string, unknown>;
  d.settings.bgm = num(se.bgm, d.settings.bgm, 0, 1);
  d.settings.sfx = num(se.sfx, d.settings.sfx, 0, 1);
  d.settings.vibrate = typeof se.vibrate === 'boolean' ? se.vibrate : d.settings.vibrate;
  d.settings.quality = (['auto', 'high', 'medium', 'low'] as const).includes(se.quality as Quality)
    ? (se.quality as Quality)
    : d.settings.quality;
  d.settings.showFps = se.showFps === true;
  const tu = (o.tuned ?? {}) as Record<string, unknown>;
  if (tu.quality === 'high' || tu.quality === 'medium') {
    d.tuned = { quality: tu.quality, scale: num(tu.scale, 1, 0.7, 1), at: num(tu.at, 0, 0) };
  }
  d.field = sanitizeField(o.field);
  return d;
}

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export function loadSave(storage: KV | null): SaveData {
  try {
    return parseSave(storage?.getItem(SAVE_KEY) ?? null);
  } catch {
    return defaultSave();
  }
}

export function writeSave(storage: KV | null, data: SaveData): boolean {
  if (!storage) return false;
  try {
    data.savedAt = Date.now();
    storage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    // 容量オーバーのときは台の状態をあきらめて保存する
    try {
      storage.setItem(SAVE_KEY, JSON.stringify({ ...data, field: null }));
      return true;
    } catch {
      return false;
    }
  }
}

export function todayString(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
