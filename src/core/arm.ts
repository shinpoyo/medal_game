// 左右のレール（メダルを立てたまま転がす腕）の形と、その上を転がるメダルの位置。
// 物理（ワーカー）と描画の両方が同じ計算を使う。
import { ARM, COIN } from './config.ts';

/** -1 = 左のレール、1 = 右のレール */
export type Side = -1 | 1;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** ねらった x へ向かうレールの向き（まっすぐ奥が 0、まん中へ向くほど大きい） */
export function armYaw(side: Side, x: number): number {
  return Math.atan2(ARM.pivotX - side * x, ARM.pivotZ - ARM.aimZ);
}

/** そのレールが受け持つ x（まん中は左右の両方が受け持つ）。受け持ちの外なら、まん中を向いて待つ */
export function armTarget(side: Side, x: number): number {
  return side * x >= -ARM.both ? x : 0;
}

/** この x をねらうとき、どちらのレールから出すか。まん中は交互 */
export function pickSide(x: number, last: Side): Side {
  if (Math.abs(x) <= ARM.both) return last === 1 ? -1 : 1;
  return x < 0 ? -1 : 1;
}

/**
 * 撃つ時期のめやす。プッシャーの1往復を 0〜1 で表す（0.25 = いちばん手前、0.5 = まん中を奥へ、0.75 = いちばん奥）。
 * まん中をねらって deck の間に撃つと上段に乗り、hole の間に撃つと穴に入りやすい（scripts/holebench.ts で測った）。
 * その間の時期は、どちらにもならず下段に落ちる
 */
export const SHOT = {
  deck: [0.94, 0.27],
  hole: [0.56, 0.85],
} as const;

/** 1往復の中の t が、from から to までの間にあるか（0 をまたいでもよい） */
export function inTurn(t: number, [from, to]: readonly [number, number]): boolean {
  return from < to ? t >= from && t < to : t >= from || t < to;
}

/** 進む向き（水平の単位ベクトル） */
export function armHeading(side: Side, yaw: number): { x: number; z: number } {
  return { x: -side * Math.sin(yaw), z: -Math.cos(yaw) };
}

/** レールの上の点。s は付け根からの距離、up はレールから上への高さ */
export function armPoint(side: Side, yaw: number, s: number, up: number, out: Vec3): Vec3 {
  const c = Math.cos(ARM.slope);
  const n = Math.sin(ARM.slope);
  const h = s * c + up * n;
  const d = armHeading(side, yaw);
  out.x = side * ARM.pivotX + d.x * h;
  out.y = ARM.pivotY - s * n + up * c;
  out.z = ARM.pivotZ + d.z * h;
  return out;
}

/** レールの上の加速（付け根 v0 → 先 v1） */
export const ARM_ACCEL = (ARM.v1 * ARM.v1 - ARM.v0 * ARM.v0) / (2 * ARM.len);
/** 付け根に置かれてから、先を飛び出すまでの秒数 */
export const ARM_TIME = (ARM.v1 - ARM.v0) / ARM_ACCEL;

/**
 * 立って転がるメダルの向き（クォータニオン）。
 * メダルの軸（ローカルの y）を進む向きに直角な横向きにして、roll だけ回し、lean だけ横に倒す。
 */
export function rollingQuat(hx: number, hz: number, roll: number, lean: number, out: { x: number; y: number; z: number; w: number }) {
  // q0：-h のまわりに 90 度（ローカルの y 軸 → 横向き）。lean は h のまわり
  const a = (Math.PI / 2 - lean) / 2;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const qx = -hx * s;
  const qz = -hz * s;
  // q = q0 * Ry(roll)
  const sr = Math.sin(roll / 2);
  const cr = Math.cos(roll / 2);
  out.x = qx * cr - qz * sr;
  out.y = c * sr;
  out.z = qz * cr + qx * sr;
  out.w = c * cr;
  return out;
}

/** 転がるときの回転の速さのベクトル（v は進む速さ） */
export function rollingSpin(hx: number, hz: number, v: number): Vec3 {
  const w = v / COIN.r;
  return { x: hz * w, y: 0, z: -hx * w };
}
