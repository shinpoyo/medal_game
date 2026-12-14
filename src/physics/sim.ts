// メダルプッシャーの物理シミュレーション本体（Rapier）。
// DOM に依存しないので、Web Worker・メインスレッド・Node（テスト）のどこでも動く。

import type * as RAPIER from '@dimforge/rapier3d-compat';
import {
  BACKWALL_BOTTOM,
  BALL,
  BALL_DROP,
  COIN,
  FIELD,
  GRAVITY,
  HOLE,
  LAUNCHER,
  LIMITS,
  PAYOUT_DROP,
  PHYSICS_DT,
  PUSHER,
  PUSHER_TOP,
  REMOVE_Y,
  SCORE_Y,
} from '../core/config.ts';
import { H, STRIDE, type FieldSave, type SimCommand, type SimEvent } from './protocol.ts';

export type RapierModule = typeof RAPIER;

interface Spawn {
  at: number;
  ball: boolean;
  /** スターホールから戻ってくるメダル（出す瞬間のプッシャーの前に出す） */
  ret?: boolean;
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  tilt: number;
}

interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

const T = 7; // px,py,pz,qx,qy,qz,qw
const F_ACTIVE = 1;
const F_BALL = 2;
const F_SCORED = 8;
/** これより下に沈んだメダルは、スターホールの中（プッシャーの中はほかに入れる所がない） */
const HOLE_Y = PUSHER_TOP - 1.0;
const TAU = Math.PI * 2;
const IMPACT_THRESHOLD = 30;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function randomQuat(maxTilt: number): Quat {
  // ランダムな向き（傾き maxTilt 以内＋ランダムな回転）
  const yaw = Math.random() * TAU;
  const axisA = Math.random() * TAU;
  const tilt = Math.random() * maxTilt;
  const sy = Math.sin(yaw / 2);
  const cy = Math.cos(yaw / 2);
  const st = Math.sin(tilt / 2);
  const ct = Math.cos(tilt / 2);
  const ax = Math.cos(axisA) * st;
  const az = Math.sin(axisA) * st;
  // q = qTilt * qYaw   (qYaw = (0, sy, 0, cy), qTilt = (ax, 0, az, ct))
  return {
    x: ax * cy + az * sy,
    y: ct * sy,
    z: az * cy - ax * sy,
    w: ct * cy,
  };
}

export function pusherFrontAt(phase: number): number {
  return PUSHER.frontMid + PUSHER.stroke * Math.sin(phase);
}

/** スターホールのふちの高さ。th は穴の中心から見た向き（x = cos, z = sin。奥は z が負） */
export function rimHeight(th: number): number {
  return HOLE.rimH + HOLE.rimBack * Math.max(0, -Math.sin(th));
}

export type PusherPiece =
  | { kind: 'box'; hx: number; hy: number; hz: number; x: number; y: number; z: number; ry: number }
  | { kind: 'hull'; points: number[] };

/**
 * プッシャーを、スターホール（八角形の縦穴）のあいた形に分けた部品（プッシャーの中心からの位置）。
 * 穴のまわりの4つの箱と、八角形の角を埋める4つの三角柱。
 */
export function pusherPieces(): PusherPiece[] {
  const W = PUSHER.halfW;
  const hy = PUSHER.h / 2;
  const D = PUSHER.depth / 2;
  const a = HOLE.a;
  const hz = D - HOLE.inset; // 穴の中心（前が +z）
  const out: PusherPiece[] = [];
  // 左右
  for (const s of [-1, 1]) out.push({ kind: 'box', hx: (W - a) / 2, hy, hz: D, x: s * (a + (W - a) / 2), y: 0, z: 0, ry: 0 });
  // 穴の奥と手前
  const back0 = -D;
  const back1 = hz - a;
  out.push({ kind: 'box', hx: a, hy, hz: (back1 - back0) / 2, x: 0, y: 0, z: (back0 + back1) / 2, ry: 0 });
  const front0 = hz + a;
  out.push({ kind: 'box', hx: a, hy, hz: (D - front0) / 2, x: 0, y: 0, z: (D + front0) / 2, ry: 0 });
  // 穴のふち（八角形に並べた低い壁）
  if (HOLE.rimH > 0) {
    const t = HOLE.rimT;
    const half = (a + t) * Math.tan(Math.PI / 8) + 0.03;
    for (let k = 0; k < 8; k++) {
      const th = (k * Math.PI) / 4;
      const rr = a + t / 2;
      const h = rimHeight(th);
      out.push({
        kind: 'box',
        hx: half,
        hy: h / 2,
        hz: t / 2,
        x: Math.cos(th) * rr,
        y: hy + h / 2,
        z: hz + Math.sin(th) * rr,
        ry: Math.PI / 2 - th,
      });
    }
  }
  // 八角形の角（正八角形：内接半径 a の正方形の角を、脚の長さ L の直角三角形で埋める）
  const L = a * (1 - Math.tan(Math.PI / 8));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * a;
      const cz = hz + sz * a;
      const tri = [
        [cx, cz],
        [cx - sx * L, cz],
        [cx, cz - sz * L],
      ];
      const pts: number[] = [];
      for (const y of [-hy, hy]) for (const [px, pz] of tri) pts.push(px, y, pz);
      out.push({ kind: 'hull', points: pts });
    }
  }
  return out;
}

export class MedalSim {
  readonly R: RapierModule;
  readonly world: RAPIER.World;
  readonly dt = PHYSICS_DT;
  readonly cap = LIMITS.maxCoins + LIMITS.maxBalls;
  time = 0;
  acc = 0;
  pusherPhase = 0;
  fever = false;
  guardLevel = 0;
  coinCount = 0;
  ballCount = 0;
  lastStepMs = 0;
  awake = 0;
  /** 予約中のイベント（ゲームロジックへ） */
  events: SimEvent[] = [];
  /** 衝突音用： x,y,z,強さ を並べたもの */
  impacts: number[] = [];
  silent = false;

  private pusher: RAPIER.RigidBody;
  private guards: RAPIER.Collider[] = [];
  private prevPusherPhase = 0;
  private prevGuardLevel = 0;
  /** スターホールのふちに一番近いメダルの距離（描画の「入るか入らないか」用） */
  private holeNear = 99;

  private bodies: (RAPIER.RigidBody | null)[];
  private kinds: Int16Array;
  private flags: Uint8Array;
  private cur: Float32Array;
  private prev: Float32Array;
  private vel: Float32Array;
  private free: number[] = [];
  private queue: Spawn[] = [];
  private tv = { x: 0, y: 0, z: 0 };
  private tq = { x: 0, y: 0, z: 0, w: 1 };
  private tl = { x: 0, y: 0, z: 0 };

  constructor(R: RapierModule) {
    this.R = R;
    const world = new R.World({ x: 0, y: GRAVITY, z: 0 });
    world.timestep = this.dt;
    world.numSolverIterations = 4;
    this.world = world;

    const cap = this.cap;
    this.bodies = new Array(cap).fill(null);
    this.kinds = new Int16Array(cap);
    this.flags = new Uint8Array(cap);
    this.cur = new Float32Array(cap * T);
    this.prev = new Float32Array(cap * T);
    this.vel = new Float32Array(cap * 3);
    for (let i = cap - 1; i >= 0; i--) this.free.push(i);

    // ---- 動かない部分 ----
    const fixed = world.createRigidBody(R.RigidBodyDesc.fixed());
    const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number, friction: number) =>
      world.createCollider(
        R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(friction).setRestitution(0.05),
        fixed,
      );
    const W = FIELD.halfW;
    // 床（奥〜横穴の手前まで全幅）
    const z0 = -26;
    box(W, 0.5, (FIELD.slotZ0 - z0) / 2, 0, -0.5, (FIELD.slotZ0 + z0) / 2, 0.3);
    // 床（横穴の間）
    const fz = (FIELD.frontZ - FIELD.slotZ0) / 2;
    box(FIELD.slotInner, 0.5, fz, 0, -0.5, FIELD.slotZ0 + fz, 0.3);
    // 側壁
    const wz0 = -26;
    const wz1 = FIELD.frontZ + 0.6;
    for (const s of [-1, 1]) {
      box(0.5, 14, (wz1 - wz0) / 2, s * (W + 0.5), 10, (wz1 + wz0) / 2, 0.1);
    }
    // 奥の壁（プッシャーの上面すれすれまで）
    const top = 32;
    box(W, (top - BACKWALL_BOTTOM) / 2, 0.5, 0, (top + BACKWALL_BOTTOM) / 2, FIELD.backZ - 0.5, 0.12);
    // フィーバー中だけ横穴をふさぐガード
    const gw = (W - FIELD.slotInner) / 2;
    for (const s of [-1, 1]) {
      const g = box(gw, 0.5, fz, s * (FIELD.slotInner + gw), -0.5, FIELD.slotZ0 + fz, 0.3);
      g.setEnabled(false);
      this.guards.push(g);
    }

    // ---- プッシャー（上面の手前まん中にスターホール） ----
    this.pusher = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, PUSHER.gapBelow + PUSHER.h / 2, this.pusherCenterZ(0)),
    );
    for (const d of pusherPieces()) {
      const desc =
        d.kind === 'box'
          ? R.ColliderDesc.cuboid(d.hx, d.hy, d.hz)
              .setTranslation(d.x, d.y, d.z)
              .setRotation({ x: 0, y: Math.sin(d.ry / 2), z: 0, w: Math.cos(d.ry / 2) })
          : R.ColliderDesc.convexHull(new Float32Array(d.points));
      if (!desc) continue;
      world.createCollider(desc.setFriction(0.32).setRestitution(0.02), this.pusher);
    }
  }

  // ------------------------------------------------------------------
  // 位置の計算

  private pusherCenterZ(phase: number): number {
    return pusherFrontAt(phase) - PUSHER.depth / 2;
  }

  // ------------------------------------------------------------------
  // 生成と削除

  private spawnCoin(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    q: Quat,
    spin: number,
  ): number {
    if (this.coinCount >= LIMITS.maxCoins) return -1;
    const slot = this.free.pop();
    if (slot === undefined) return -1;
    const R = this.R;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation(q)
        .setLinvel(vx, vy, vz)
        .setAngvel({ x: rnd(-spin, spin), y: rnd(-spin, spin), z: rnd(-spin, spin) })
        .setLinearDamping(0.05)
        .setAngularDamping(0.35)
        .setCcdEnabled(true),
    );
    this.world.createCollider(
      R.ColliderDesc.cylinder(COIN.hh, COIN.r)
        .setDensity(COIN.density)
        .setFriction(COIN.friction)
        .setRestitution(COIN.restitution),
      body,
    );
    this.bodies[slot] = body;
    this.kinds[slot] = kind;
    this.flags[slot] = F_ACTIVE;
    this.writeSlot(slot, x, y, z, q);
    this.vel[slot * 3] = vx;
    this.vel[slot * 3 + 1] = vy;
    this.vel[slot * 3 + 2] = vz;
    this.coinCount++;
    return slot;
  }

  private spawnBall(x: number, y: number, z: number, q: Quat = { x: 0, y: 0, z: 0, w: 1 }): number {
    if (this.ballCount >= LIMITS.maxBalls) return -1;
    const slot = this.free.pop();
    if (slot === undefined) return -1;
    const R = this.R;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation(q)
        .setLinvel(0, -5, 0)
        .setLinearDamping(BALL.linDamp)
        .setAngularDamping(BALL.angDamp)
        .setCcdEnabled(true),
    );
    this.world.createCollider(
      R.ColliderDesc.ball(BALL.r).setDensity(BALL.density).setFriction(BALL.friction).setRestitution(BALL.restitution),
      body,
    );
    this.bodies[slot] = body;
    // ボールの id はスロット番号から作る（描画側で個体を見分ける）
    this.kinds[slot] = slot;
    this.flags[slot] = F_ACTIVE | F_BALL;
    this.writeSlot(slot, x, y, z, q);
    this.vel.fill(0, slot * 3, slot * 3 + 3);
    this.ballCount++;
    return slot;
  }

  private writeSlot(slot: number, x: number, y: number, z: number, q: Quat) {
    const o = slot * T;
    const c = this.cur;
    const p = this.prev;
    c[o] = p[o] = x;
    c[o + 1] = p[o + 1] = y;
    c[o + 2] = p[o + 2] = z;
    c[o + 3] = p[o + 3] = q.x;
    c[o + 4] = p[o + 4] = q.y;
    c[o + 5] = p[o + 5] = q.z;
    c[o + 6] = p[o + 6] = q.w;
  }

  private removeSlot(i: number) {
    const b = this.bodies[i];
    if (b) this.world.removeRigidBody(b);
    if (this.flags[i] & F_BALL) this.ballCount--;
    else this.coinCount--;
    this.bodies[i] = null;
    this.flags[i] = 0;
    this.free.push(i);
  }

  private enqueue(s: Spawn) {
    const q = this.queue;
    let i = q.length;
    while (i > 0 && q[i - 1].at > s.at) i--;
    q.splice(i, 0, s);
  }

  private processQueue() {
    const q = this.queue;
    while (q.length && q[0].at <= this.time) {
      const s = q[0];
      const z = s.ret ? pusherFrontAt(this.pusherPhase) + 1.35 : s.z;
      const ok = s.ball
        ? this.spawnBall(s.x, s.y, z) >= 0 || this.ballCount >= LIMITS.maxBalls
        : this.spawnCoin(s.kind, s.x, s.y, z, s.vx, s.vy, s.vz, randomQuat(s.tilt), 4) >= 0;
      if (!ok) break; // 満杯：あとで
      q.shift();
    }
  }

  // ------------------------------------------------------------------
  // 命令

  apply(cmd: SimCommand) {
    switch (cmd.c) {
      case 'launch': {
        const x = clamp(cmd.x, -LAUNCHER.range, LAUNCHER.range) + rnd(-0.12, 0.12);
        const s = this.spawnCoin(
          cmd.kind ?? 0,
          x,
          LAUNCHER.y - 0.9,
          LAUNCHER.z + rnd(-0.25, 0.25),
          rnd(-1.2, 1.2),
          -24,
          rnd(-0.8, 1.2),
          randomQuat(0.5),
          5,
        );
        if (s < 0 && !this.silent) this.events.push({ t: 'escape', kind: cmd.kind ?? 0, ball: false });
        break;
      }
      case 'payout': {
        const interval = cmd.interval ?? 0.07;
        const silver = cmd.silver ?? 0;
        for (let i = 0; i < cmd.n; i++) {
          this.enqueue({
            at: this.time + i * interval,
            ball: false,
            kind: i < silver ? 1 : 0,
            x: rnd(-PAYOUT_DROP.xRange, PAYOUT_DROP.xRange),
            y: PAYOUT_DROP.y + rnd(0, 1.5),
            z: PAYOUT_DROP.z + rnd(-0.6, 0.6),
            vx: rnd(-2, 2),
            vy: -12,
            vz: rnd(-0.8, 0.8),
            tilt: 0.9,
          });
        }
        break;
      }
      case 'rain': {
        // プッシャーより手前のフィールドに降らせる（スターホールには入らない）
        const silver = Math.min(cmd.n, cmd.silver ?? 0);
        const delay = cmd.delay ?? 0;
        // 銀メダルは雨の中に散らばるように混ぜる
        let silverLeft = silver;
        for (let i = 0; i < cmd.n; i++) {
          const isSilver = silverLeft > 0 && Math.floor(((i + 1) * silver) / cmd.n) > silver - silverLeft;
          if (isSilver) silverLeft--;
          this.enqueue({
            at: this.time + delay + i * cmd.interval,
            ball: false,
            kind: isSilver ? 1 : 0,
            x: rnd(-FIELD.slotInner + 1, FIELD.slotInner - 1),
            y: 18 + rnd(0, 3),
            z: rnd(0, 7),
            vx: rnd(-2, 2),
            vy: -20,
            vz: rnd(-2, 2),
            tilt: 1.4,
          });
        }
        break;
      }
      case 'ball': {
        this.enqueue({
          at: this.time + (cmd.delay ?? 0.05),
          ball: true,
          kind: 0,
          x: cmd.x ?? rnd(-BALL_DROP.xRange, BALL_DROP.xRange),
          y: BALL_DROP.y,
          z: cmd.z ?? rnd(BALL_DROP.z0, BALL_DROP.z1),
          vx: 0,
          vy: 0,
          vz: 0,
          tilt: 0,
        });
        break;
      }
      case 'fever':
        this.setFever(cmd.on);
        break;
      case 'reset':
        this.clearAll();
        this.prewarm(cmd.coins);
        break;
    }
  }

  setFever(on: boolean) {
    this.fever = on;
    for (const g of this.guards) g.setEnabled(on);
  }

  clearAll() {
    for (let i = 0; i < this.cap; i++) if (this.flags[i] & F_ACTIVE) this.removeSlot(i);
    this.queue.length = 0;
    this.events.length = 0;
    this.impacts.length = 0;
  }

  // ------------------------------------------------------------------
  // 時間を進める

  /** 実時間 dt ぶん進める。戻り値は実行したステップ数 */
  advance(dt: number, maxSteps = 4): number {
    this.acc += Math.min(dt, 0.1);
    let n = 0;
    while (this.acc >= this.dt && n < maxSteps) {
      this.stepOnce();
      this.acc -= this.dt;
      n++;
    }
    if (this.acc > this.dt) this.acc = this.acc % this.dt; // 追いつけない分は捨てる
    return n;
  }

  stepOnce() {
    const t0 = performance.now();
    const dt = this.dt;
    this.processQueue();
    this.prev.set(this.cur);
    this.prevPusherPhase = this.pusherPhase;
    this.prevGuardLevel = this.guardLevel;

    this.pusherPhase += (TAU * dt) / (this.fever ? PUSHER.periodFever : PUSHER.period);
    const gTarget = this.fever ? 1 : 0;
    this.guardLevel += clamp(gTarget - this.guardLevel, -dt * 2.5, dt * 2.5);

    this.pusher.setNextKinematicTranslation({
      x: 0,
      y: PUSHER.gapBelow + PUSHER.h / 2,
      z: this.pusherCenterZ(this.pusherPhase),
    });

    this.world.step();
    this.time += dt;

    // ---- 結果を読む ----
    const cur = this.cur;
    const vel = this.vel;
    const flags = this.flags;
    const front = pusherFrontAt(this.pusherPhase);
    const holeZ = front - HOLE.inset;
    let near = 99;
    let awake = 0;
    for (let i = 0; i < this.cap; i++) {
      const f = flags[i];
      if (!(f & F_ACTIVE)) continue;
      const b = this.bodies[i]!;
      if (b.isSleeping()) {
        vel[i * 3] = vel[i * 3 + 1] = vel[i * 3 + 2] = 0;
        continue;
      }
      awake++;
      const o = i * T;
      const t = b.translation(this.tv as RAPIER.Vector);
      const r = b.rotation(this.tq as RAPIER.Rotation);
      const x = t.x;
      const y = t.y;
      const z = t.z;
      cur[o] = x;
      cur[o + 1] = y;
      cur[o + 2] = z;
      cur[o + 3] = r.x;
      cur[o + 4] = r.y;
      cur[o + 5] = r.z;
      cur[o + 6] = r.w;

      // 衝突音（速度の急な変化）
      const v = b.linvel(this.tl as RAPIER.Vector);
      const k = i * 3;
      const dvx = v.x - vel[k];
      const dvy = v.y - vel[k + 1];
      const dvz = v.z - vel[k + 2];
      vel[k] = v.x;
      vel[k + 1] = v.y;
      vel[k + 2] = v.z;
      const dv2 = dvx * dvx + dvy * dvy + dvz * dvz;
      if (dv2 > IMPACT_THRESHOLD * IMPACT_THRESHOLD && !this.silent) {
        this.impacts.push(x, y, z, Math.sqrt(dv2) * (f & F_BALL ? 2 : 1));
      }

      if (f & F_BALL) {
        if (y < SCORE_Y && !(f & F_SCORED)) {
          flags[i] |= F_SCORED;
          if (!this.silent) {
            if (z > FIELD.frontZ - 0.3) this.events.push({ t: 'ballWin', x });
            else this.events.push({ t: 'escape', kind: 0, ball: true });
          }
        }
        if (y < REMOVE_Y) this.removeSlot(i);
        else if (!this.inBounds(x, y, z)) {
          if (!this.silent && !(flags[i] & F_SCORED)) this.events.push({ t: 'escape', kind: 0, ball: true });
          this.removeSlot(i);
        }
        continue;
      }

      // スターホール：プッシャーの中に沈んだメダルは、穴に落ちたもの
      if (z < front - 0.3 && y < HOLE_Y && !(f & F_SCORED)) {
        const kind = this.kinds[i];
        this.removeSlot(i);
        if (this.silent) {
          this.coinReturn(kind, 0.05);
        } else {
          this.events.push({ t: 'hole', x });
          this.coinReturn(kind, HOLE.returnDelay);
        }
        continue;
      }
      // ふちの近くで揺れているメダル（入るか入らないか）
      if (z < front && y > PUSHER_TOP - 0.6 && y < PUSHER_TOP + 1.2) {
        const dx = x;
        const dz = z - holeZ;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < near) near = d;
      }
      if (y < SCORE_Y && !(f & F_SCORED)) {
        flags[i] |= F_SCORED;
        if (!this.silent) {
          const kind = this.kinds[i];
          if (z > FIELD.frontZ - 0.3) this.events.push({ t: 'win', kind, x });
          else this.events.push({ t: 'lost', kind, x });
        }
      }
      if (y < REMOVE_Y) {
        this.removeSlot(i);
      } else if (!this.inBounds(x, y, z)) {
        if (!this.silent && !(flags[i] & F_SCORED)) this.events.push({ t: 'escape', kind: this.kinds[i], ball: false });
        this.removeSlot(i);
      }
    }
    this.awake = awake;
    this.holeNear = near;
    this.lastStepMs = this.lastStepMs * 0.9 + (performance.now() - t0) * 0.1;
  }

  private inBounds(x: number, y: number, z: number): boolean {
    return (
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(z) &&
      Math.abs(x) < FIELD.halfW + 1.2 &&
      z > -30 &&
      z < FIELD.frontZ + 25 &&
      y < 60
    );
  }

  /** スターホールに入ったメダルを、少しあとでプッシャーの前から出す */
  private coinReturn(kind: number, delay: number) {
    this.enqueue({
      at: this.time + delay,
      ball: false,
      ret: true,
      kind,
      x: rnd(-0.6, 0.6),
      y: PUSHER_TOP + 1.3,
      z: 0,
      vx: rnd(-1.5, 1.5),
      vy: 3,
      vz: 9,
      tilt: 0.35,
    });
  }

  // ------------------------------------------------------------------
  // 初期配置

  /** 台にメダルを敷き詰めてなじませる（イベントは出さない） */
  prewarm(nCoins: number, withBall = true) {
    this.silent = true;
    const steps = Math.ceil(8 / this.dt);
    let spawned = 0;
    for (let s = 0; s < steps; s++) {
      if (spawned < nCoins && s % 2 === 0) {
        for (let k = 0; k < 3 && spawned < nCoins; k++, spawned++) {
          const onPusher = Math.random() < 0.3;
          this.spawnCoin(
            0,
            rnd(-FIELD.halfW + 1.4, FIELD.halfW - 1.4),
            rnd(3.5, 9),
            onPusher ? rnd(-15, -9) : rnd(-7, 8.5),
            0,
            -10,
            0,
            randomQuat(0.6),
            2,
          );
        }
      }
      if (withBall && s === Math.floor(steps * 0.6)) this.spawnBall(rnd(-4, 4), 8, 0);
      this.stepOnce();
    }
    this.events.length = 0;
    this.impacts.length = 0;
    this.silent = false;
  }

  load(field: FieldSave) {
    const c = field.coins;
    for (let i = 0; i + 7 < c.length; i += 8) {
      this.spawnCoin(c[i + 7] | 0, c[i], c[i + 1], c[i + 2], 0, 0, 0, { x: c[i + 3], y: c[i + 4], z: c[i + 5], w: c[i + 6] }, 0);
    }
    const b = field.balls;
    for (let i = 0; i + 6 < b.length; i += 7) {
      this.spawnBall(b[i], b[i + 1], b[i + 2], { x: b[i + 3], y: b[i + 4], z: b[i + 5], w: b[i + 6] });
    }
    this.pusherPhase = this.prevPusherPhase = field.pusherPhase || 0;
    if (field.pending > 0) this.apply({ c: 'payout', n: Math.min(field.pending, 200) });
  }

  serialize(): FieldSave {
    const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
    const coins: number[] = [];
    const balls: number[] = [];
    for (let i = 0; i < this.cap; i++) {
      const f = this.flags[i];
      if (!(f & F_ACTIVE) || f & F_SCORED) continue;
      const o = i * T;
      const c = this.cur;
      const vals = [r4(c[o]), r4(c[o + 1]), r4(c[o + 2]), r4(c[o + 3]), r4(c[o + 4]), r4(c[o + 5]), r4(c[o + 6])];
      if (f & F_BALL) balls.push(...vals);
      else coins.push(...vals, this.kinds[i]);
    }
    let pending = 0;
    for (const s of this.queue) if (!s.ball) pending++;
    return {
      coins,
      balls,
      pusherPhase: this.pusherPhase % TAU,
      pending,
    };
  }

  /** 物理の状態の数（ボールは予約中も含む） */
  ballsIncludingQueued(): number {
    let n = this.ballCount;
    for (const s of this.queue) if (s.ball) n++;
    return n;
  }

  // ------------------------------------------------------------------
  // 描画用のスナップショット（前のステップとの間を補間して書く）

  writeSnapshot(buf: Float32Array): Float32Array {
    const alpha = clamp(this.acc / this.dt, 0, 1);
    const a1 = 1 - alpha;
    const pPh = this.prevPusherPhase * a1 + this.pusherPhase * alpha;
    buf[H.time] = this.time - this.dt * a1;
    buf[H.pusherFront] = pusherFrontAt(pPh);
    buf[H.holeNear] = this.holeNear;
    buf[H.spare] = 0;
    buf[H.guard] = this.prevGuardLevel * a1 + this.guardLevel * alpha;
    buf[H.nCoins] = this.coinCount;
    buf[H.nBalls] = this.ballCount;
    buf[H.stepMs] = this.lastStepMs;
    buf[H.queue] = this.queue.length;
    buf[H.awake] = this.awake;

    let k = H.size;
    const cur = this.cur;
    const prev = this.prev;
    for (let pass = 0; pass < 2; pass++) {
      const wantBall = pass === 1;
      for (let i = 0; i < this.cap; i++) {
        const f = this.flags[i];
        if (!(f & F_ACTIVE) || (f & F_BALL ? !wantBall : wantBall)) continue;
        const o = i * T;
        buf[k] = this.kinds[i];
        buf[k + 1] = prev[o] * a1 + cur[o] * alpha;
        buf[k + 2] = prev[o + 1] * a1 + cur[o + 1] * alpha;
        buf[k + 3] = prev[o + 2] * a1 + cur[o + 2] * alpha;
        // クォータニオンの nlerp（短い方へ）
        let px = prev[o + 3];
        let py = prev[o + 4];
        let pz = prev[o + 5];
        let pw = prev[o + 6];
        const cx = cur[o + 3];
        const cy = cur[o + 4];
        const cz = cur[o + 5];
        const cw = cur[o + 6];
        if (px * cx + py * cy + pz * cz + pw * cw < 0) {
          px = -px;
          py = -py;
          pz = -pz;
          pw = -pw;
        }
        let qx = px * a1 + cx * alpha;
        let qy = py * a1 + cy * alpha;
        let qz = pz * a1 + cz * alpha;
        let qw = pw * a1 + cw * alpha;
        const l = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw || 1);
        qx *= l;
        qy *= l;
        qz *= l;
        qw *= l;
        buf[k + 4] = qx;
        buf[k + 5] = qy;
        buf[k + 6] = qz;
        buf[k + 7] = qw;
        k += STRIDE;
      }
    }
    return buf;
  }

  static snapshotSize(): number {
    return H.size + (LIMITS.maxCoins + LIMITS.maxBalls) * STRIDE;
  }

  /** 衝突音のうち強いものだけ残す */
  takeImpacts(max = 6): number[] {
    const src = this.impacts;
    this.impacts = [];
    const n = src.length / 4;
    if (n <= max) return src;
    const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => src[b * 4 + 3] - src[a * 4 + 3]);
    const out: number[] = [];
    for (let j = 0; j < max; j++) {
      const i = idx[j] * 4;
      out.push(src[i], src[i + 1], src[i + 2], src[i + 3]);
    }
    return out;
  }
}
