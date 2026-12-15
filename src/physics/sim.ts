// メダルプッシャーの物理シミュレーション本体（Rapier）。
// DOM に依存しないので、Web Worker・メインスレッド・Node（テスト）のどこでも動く。

import type * as RAPIER from '@dimforge/rapier3d-compat';
import { ARM_ACCEL, armHeading, armPoint, armTarget, armYaw, pickSide, rollingQuat, rollingSpin, type Side } from '../core/arm.ts';
import {
  ARM,
  BALL,
  BALL_DROP,
  COIN,
  FIELD,
  FIELD_SHAPE,
  GRAVITY,
  HOLE,
  LIMITS,
  PAYOUT_DROP,
  PHYSICS_DT,
  PUSHER,
  PUSHER_TOP,
  REMOVE_Y,
  SCORE_Y,
} from '../core/config.ts';
import { randInt, type Rng } from '../core/rng.ts';
import { COIN_ROLLING, H, MAX_ROLLERS, STRIDE, type FieldSave, type SimCommand, type SimEvent } from './protocol.ts';

export type RapierModule = typeof RAPIER;

interface Spawn {
  at: number;
  ball: boolean;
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

/** レールの上を転がっているメダル（先まで来たら物理のメダルになる） */
interface Roller {
  kind: number;
  side: Side;
  /** 付け根からの距離と速さ */
  s: number;
  v: number;
  /** 転がった角度と、横への傾き */
  roll: number;
  lean: number;
  leanA: number;
  leanP: number;
  prevS: number;
  prevRoll: number;
  prevLean: number;
}

const T = 7; // px,py,pz,qx,qy,qz,qw
const F_ACTIVE = 1;
const F_BALL = 2;
const F_SCORED = 8;
/** スターホールに入って、穴の奥へ転がっているところ */
const F_IN = 16;
/** 正面からこれだけ奥に入ったら「入った」（プッシャーの中で、メダルが入れるのは穴だけ） */
const HOLE_IN = 0.5;
/**
 * プッシャーの当たりは床の下まで、奥の壁の当たりはプッシャーの上面の下まで、この長さだけのばす（動かない物どうし・動く台とは当たらない）。
 * すき間やはしの高さがメダルの厚みくらいだと、強く押されたメダルが、下にもぐったり、壁の裏へぬけたりするため
 */
const SINK = 2;
/** 入ったあと、穴の中を転がって見えている秒数 */
const HOLE_SHOW = 0.3;
/** レールから飛び出したメダルを「いま転がってきたメダル」として追いかける秒数 */
const FRESH_TIME = 2.6;
/** 穴の口でこの秒数ゆれていたか、この深さ（正面からの距離）まで入りかけたのに、出てきてしまったら「おしい」 */
const NEAR_TIME = 0.2;
const NEAR_DEPTH = 0.35;
/** 上段（プッシャーの上）にこのステップ数いたメダルが落ちたら「上段から落ちた」（ふちに当たってはねただけのものは数えない） */
const DECK_STEPS = 15;
/**
 * 立ったまま止まったメダルは、この秒数（＋最大0.7秒のばらつき）で、そっと倒す。
 * メダルのふちは平らなので、上段に転がり込んだメダルなどが、ほうっておくと何分も立っていることがある
 */
const STAND_TIME = 0.8;
/** 面の向きの上下の成分がこれより小さければ「立っている」（75度より急）。速さ（cm/s）がこれより遅ければ「止まっている」 */
const STAND_UP = 0.26;
const STAND_SPEED = 14;
/** 倒すときの回転の速さ（rad/s） */
const TOPPLE = 5;
/** レールの上で、前のメダルとあける間（cm） */
const ROLL_GAP = 2.6;
const TAU = Math.PI * 2;
const IMPACT_THRESHOLD = 30;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** 平均 0・ばらつき 1 のでたらめな数（まん中が出やすい。±2.6 まで） */
const gauss = () => clamp(Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random()), -2.6, 2.6);
const NO_SPIN = { x: 0, y: 0, z: 0 };
const anySpin = (n: number) => ({ x: rnd(-n, n), y: rnd(-n, n), z: rnd(-n, n) });

/**
 * 落とすメダルの種類（金 0・銀 1）を、落とす順に並べる。
 * 順番はくじ引きで決める。種類ごとに「先に銀、あとで金」のような前後はつけない
 */
export function mixKinds(n: number, silver: number, rng: Rng = Math.random): number[] {
  const kinds: number[] = Array.from({ length: n }, (_, i) => (i < silver ? 1 : 0));
  for (let i = n - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  return kinds;
}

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

export type PusherPiece =
  | { kind: 'box'; hx: number; hy: number; hz: number; x: number; y: number; z: number }
  | { kind: 'hull'; points: number[] };

/**
 * 衝突のグループ。穴の口には、落ち着いたメダルだけを止める「見えない戸」がある。
 * レールから転がってきたばかりのメダルは戸を通りぬけるので、穴に入るのは転がってきたメダルだけになる。
 */
const G_COIN = 0x0001;
const G_DOOR = 0x0002;
const G_SETTLED = 0x0004;
const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0;
const COIN_FRESH = groups(G_COIN, 0xffff);
const COIN_SETTLED = groups(G_COIN | G_SETTLED, 0xffff);
const DOOR = groups(G_DOOR, G_SETTLED);

/**
 * プッシャーを、正面にスターホール（八角形の横穴）のあいた形に分けた部品（プッシャーの中心からの位置）。
 * 天板は、上をすべるメダルが引っかからないように、つぎ目のない1枚の箱にする。
 */
export function pusherPieces(): PusherPiece[] {
  const W = PUSHER.halfW;
  const H2 = PUSHER.h / 2;
  const D = PUSHER.depth / 2;
  const a = HOLE.a;
  const cy = HOLE.cy - PUSHER.gapBelow - H2; // 穴の中心
  const top = cy + a;
  const bot = cy - a;
  const dh = HOLE.depth / 2;
  const out: PusherPiece[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    out.push({
      kind: 'box',
      hx: (x1 - x0) / 2,
      hy: (y1 - y0) / 2,
      hz: (z1 - z0) / 2,
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      z: (z0 + z1) / 2,
    });
  box(-W, W, top, H2, -D, D); // 天板
  const low = -H2 - SINK;
  box(-W, -a, low, top, -D, D); // 左
  box(a, W, low, top, -D, D); // 右
  box(-a, a, low, top, -D, D - HOLE.depth); // 穴の奥
  box(-a, a, low, -H2 + 0.08, D - HOLE.depth, D - 0.3); // 穴の中の床（ふちより低いので、こえたメダルは戻れない）
  box(-a, a, low, bot, D - 0.3, D); // 穴の下のふち
  // ふちの手前の小さな坂：立って転がってきたメダルは、勢いがあればのぼって入る
  const w = HOLE.tongueW;
  const ramp: number[] = [];
  for (const x of [-w, w]) ramp.push(x, -H2 + 0.02, D + HOLE.tongue, x, -H2 + 0.02, D, x, bot, D);
  out.push({ kind: 'hull', points: ramp });
  // 八角形の角（正八角形：内接円の半径 a の正方形の角を、脚の長さ L の直角三角形で埋める）
  const L = a * (1 - Math.tan(Math.PI / 8));
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * a;
      const py = cy + sy * a;
      const tri = [
        [px, py],
        [px - sx * L, py],
        [px, py - sy * L],
      ];
      const pts: number[] = [];
      for (const z of [D - 2 * dh, D]) for (const [x, y] of tri) pts.push(x, y, z);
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
  /** 遊んでいる間に、穴ではない所でプッシャーの体にめりこんで、戻したメダルの数（確認用。100分に1枚くらい） */
  strays = 0;
  /** 予約中のイベント（ゲームロジックへ） */
  events: SimEvent[] = [];
  /** 衝突音用： x,y,z,強さ を並べたもの */
  impacts: number[] = [];
  silent = false;

  private pusher: RAPIER.RigidBody;
  private guards: RAPIER.Collider[] = [];
  private prevPusherPhase = 0;
  private prevGuardLevel = 0;
  /** いま転がってきたメダルのうち、穴に一番近いものの距離（描画の「入るか入らないか」用） */
  private holeNear = 99;
  /** ねらい（プッシャーの正面のどこへ転がすか。cm） */
  private aimX = 0;
  /** 左右のレールの向き・速さ（0 = 左、1 = 右） */
  private yaw = [armYaw(-1, 0), armYaw(1, 0)];
  private prevYaw = [armYaw(-1, 0), armYaw(1, 0)];
  private yawV = [0, 0];
  private lastSide: Side = 1;
  private rollers: Roller[] = [];
  /** レールに置くのを待っているメダル（左・右） */
  private feed: number[][] = [[], []];

  private bodies: (RAPIER.RigidBody | null)[];
  private kinds: Int16Array;
  private flags: Uint8Array;
  private cur: Float32Array;
  private prev: Float32Array;
  private vel: Float32Array;
  /** 転がってきたばかりのメダルの残り時間（0 = もう落ち着いた） */
  private fresh: Float32Array;
  /** そのメダルが、穴の口でゆれていた秒数（「おしい」の判定用） */
  private lip: Float32Array;
  /** 穴に入ったメダルを消すまでの時間 */
  private inT: Float32Array;
  /** 上段にいたステップ数（255 まで） */
  private deckT: Uint8Array;
  /** 立ったまま止まっている秒数 */
  private standT: Float32Array;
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
    this.fresh = new Float32Array(cap);
    this.lip = new Float32Array(cap);
    this.inT = new Float32Array(cap);
    this.deckT = new Uint8Array(cap);
    this.standT = new Float32Array(cap);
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
    // 奥の壁（プッシャーの上面より下まで。プッシャーは、この壁をすりぬけて動く）
    const top = 32;
    const bottom = PUSHER_TOP - SINK;
    box(W, (top - bottom) / 2, 0.5, 0, (top + bottom) / 2, FIELD.backZ - 0.5, 0.12);
    // フィーバー中だけ横穴をふさぐガード
    const gw = (W - FIELD.slotInner) / 2;
    for (const s of [-1, 1]) {
      const g = box(gw, 0.5, fz, s * (FIELD.slotInner + gw), -0.5, FIELD.slotZ0 + fz, 0.3);
      g.setEnabled(false);
      this.guards.push(g);
    }

    // ---- プッシャー（正面のまん中にスターホール） ----
    this.pusher = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, PUSHER.gapBelow + PUSHER.h / 2, this.pusherCenterZ(0)),
    );
    for (const d of pusherPieces()) {
      const desc =
        d.kind === 'box'
          ? R.ColliderDesc.cuboid(d.hx, d.hy, d.hz).setTranslation(d.x, d.y, d.z)
          : R.ColliderDesc.convexHull(new Float32Array(d.points));
      if (!desc) continue;
      world.createCollider(desc.setFriction(0.32).setRestitution(0.02), this.pusher);
    }
    // 穴の口の、見えない戸
    world.createCollider(
      R.ColliderDesc.cuboid(HOLE.a, HOLE.a, 0.15)
        .setTranslation(0, HOLE.cy - PUSHER.gapBelow - PUSHER.h / 2, PUSHER.depth / 2 - 0.16)
        .setFriction(0.32)
        .setCollisionGroups(DOOR),
      this.pusher,
    );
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
    spin: { x: number; y: number; z: number },
    fresh = false,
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
        .setAngvel(spin)
        .setLinearDamping(0.05)
        .setAngularDamping(0.35)
        .setCcdEnabled(true),
    );
    this.world.createCollider(
      R.ColliderDesc.cylinder(COIN.hh, COIN.r)
        .setDensity(COIN.density)
        .setFriction(COIN.friction)
        .setRestitution(COIN.restitution)
        .setCollisionGroups(fresh ? COIN_FRESH : COIN_SETTLED),
      body,
    );
    this.bodies[slot] = body;
    this.kinds[slot] = kind;
    this.flags[slot] = F_ACTIVE;
    this.writeSlot(slot, x, y, z, q);
    this.vel[slot * 3] = vx;
    this.vel[slot * 3 + 1] = vy;
    this.vel[slot * 3 + 2] = vz;
    this.fresh[slot] = 0;
    this.lip[slot] = 0;
    this.inT[slot] = 0;
    this.deckT[slot] = 0;
    this.standT[slot] = 0;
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
      const ok = s.ball
        ? this.spawnBall(s.x, s.y, s.z) >= 0 || this.ballCount >= LIMITS.maxBalls
        : this.spawnCoin(s.kind, s.x, s.y, s.z, s.vx, s.vy, s.vz, randomQuat(s.tilt), anySpin(4)) >= 0;
      if (!ok) break; // 満杯：あとで
      q.shift();
    }
  }

  // ------------------------------------------------------------------
  // 命令

  apply(cmd: SimCommand) {
    switch (cmd.c) {
      case 'aim':
        this.aimX = clamp(cmd.x, -ARM.range, ARM.range);
        break;
      case 'launch': {
        if (cmd.x !== undefined) this.aimX = clamp(cmd.x, -ARM.range, ARM.range);
        const side = cmd.side ?? pickSide(this.aimX, this.lastSide);
        this.lastSide = side;
        this.feed[side < 0 ? 0 : 1].push(cmd.kind ?? 0);
        break;
      }
      case 'payout': {
        const interval = cmd.interval ?? 0.07;
        const kinds = mixKinds(cmd.n, cmd.silver ?? 0);
        for (let i = 0; i < cmd.n; i++) {
          this.enqueue({
            at: this.time + i * interval,
            ball: false,
            kind: kinds[i],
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
        // 下段（プッシャーより手前）に降らせる（スターホールには入らない）
        const delay = cmd.delay ?? 0;
        const kinds = mixKinds(cmd.n, cmd.silver ?? 0);
        for (let i = 0; i < cmd.n; i++) {
          this.enqueue({
            at: this.time + delay + i * cmd.interval,
            ball: false,
            kind: kinds[i],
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
    this.rollers.length = 0;
    this.feed = [[], []];
    this.events.length = 0;
    this.impacts.length = 0;
  }

  // ------------------------------------------------------------------
  // レール

  /** レールの向きをねらいに合わせる（少し遅れてついていく） */
  private moveArms(dt: number) {
    for (const side of [-1, 1] as const) {
      const k = side < 0 ? 0 : 1;
      this.prevYaw[k] = this.yaw[k];
      const want = armYaw(side, armTarget(side, this.aimX));
      const w = 20;
      this.yawV[k] += (w * w * (want - this.yaw[k]) - 2 * w * this.yawV[k]) * dt;
      this.yaw[k] += this.yawV[k] * dt;
    }
  }

  /** レールの上のメダルを進める。先まで来たら、転がった勢いのまま物理のメダルにする */
  private moveRollers(dt: number) {
    for (const side of [-1, 1] as const) {
      const f = this.feed[side < 0 ? 0 : 1];
      if (f.length === 0) continue;
      if (this.rollers.some((r) => r.side === side && r.s < ROLL_GAP)) continue;
      const roll = Math.random() * TAU;
      this.rollers.push({
        kind: f.shift()!,
        side,
        s: 0,
        v: ARM.v0,
        roll,
        lean: 0,
        leanA: rnd(0.04, 0.12),
        leanP: Math.random() * TAU,
        prevS: 0,
        prevRoll: roll,
        prevLean: 0,
      });
    }
    for (let i = this.rollers.length - 1; i >= 0; i--) {
      const r = this.rollers[i];
      r.prevS = r.s;
      r.prevRoll = r.roll;
      r.prevLean = r.lean;
      r.v += ARM_ACCEL * dt;
      r.s += r.v * dt;
      r.roll += (r.v * dt) / COIN.r;
      r.leanP += dt * 11;
      r.lean = r.leanA * Math.sin(r.leanP);
      if (r.s >= ARM.len) {
        this.rollers.splice(i, 1);
        this.release(r);
      }
    }
  }

  /** レールの先から飛び出す。速さ・向き・傾きが少しずつちがうので、同じねらいでも行き先が変わる */
  private release(r: Roller) {
    const k = r.side < 0 ? 0 : 1;
    const yaw = this.yaw[k] + gauss() * ARM.noiseYaw;
    const h = armHeading(r.side, yaw);
    const p = armPoint(r.side, this.yaw[k], ARM.len, COIN.r, { x: 0, y: 0, z: 0 });
    const v = r.v * (1 + gauss() * ARM.noiseV);
    const c = Math.cos(ARM.slope);
    // レールを振ると、その勢いが横向きの速さになる
    const swing = clamp(this.yawV[k] * ARM.len, -ARM.swing, ARM.swing);
    const w = rollingSpin(h.x, h.z, v);
    const n = ARM.noiseSpin;
    const slot = this.spawnCoin(
      r.kind,
      p.x,
      p.y,
      p.z,
      h.x * v * c - r.side * Math.cos(yaw) * swing,
      -v * Math.sin(ARM.slope),
      h.z * v * c + Math.sin(yaw) * swing,
      rollingQuat(h.x, h.z, r.roll, r.lean + gauss() * ARM.noiseLean, { x: 0, y: 0, z: 0, w: 1 }),
      { x: w.x + gauss() * n, y: gauss() * n, z: w.z + gauss() * n },
      true,
    );
    if (slot < 0) {
      if (!this.silent) this.events.push({ t: 'escape', kind: r.kind, ball: false });
      return;
    }
    this.fresh[slot] = FRESH_TIME;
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
    this.moveArms(dt);
    this.moveRollers(dt);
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

      // スターホール：穴の中を転がっているメダルは、少し見せてから消す
      if (f & F_IN) {
        this.inT[i] -= dt;
        if (this.inT[i] <= 0 || z < front - HOLE.depth + COIN.r + 0.1) this.removeSlot(i);
        continue;
      }
      // プッシャーの正面より奥で、天板より下にいるメダルは、穴に入ったもの
      if (z < front - HOLE_IN && y < PUSHER_TOP - 0.6 && !(f & F_SCORED)) {
        if (Math.abs(x) > HOLE.a || z < front - HOLE.depth) {
          // 穴ではない所で、プッシャーの体にめりこんだ（めったに起きない）：「入った」とは言わずに、台の奥へ戻す
          this.strays++;
          this.coinReturn(this.kinds[i], 0.05);
          this.removeSlot(i);
          continue;
        }
        flags[i] |= F_SCORED | F_IN;
        this.inT[i] = HOLE_SHOW;
        if (!this.silent) this.events.push({ t: 'hole', x, y, rolled: this.fresh[i] > 0 });
        this.fresh[i] = 0;
        this.coinReturn(this.kinds[i], this.silent ? 0.05 : HOLE.returnDelay);
        continue;
      }
      // 上段にのっていたメダルが、下段へ落ちた
      if (y > PUSHER_TOP - 0.1) {
        if (z < front + 0.2 && this.deckT[i] < 255) this.deckT[i]++;
      } else if (y < PUSHER_TOP - 0.6 && this.deckT[i] > 0) {
        if (this.deckT[i] >= DECK_STEPS && !this.silent) this.events.push({ t: 'fall', x });
        this.deckT[i] = 0;
      }
      // 立ったまま止まっているメダルは、少ししたら倒す
      const face = 1 - 2 * (r.x * r.x + r.z * r.z);
      if (this.fresh[i] <= 0 && face < STAND_UP && face > -STAND_UP && v.x * v.x + v.y * v.y + v.z * v.z < STAND_SPEED * STAND_SPEED) {
        this.standT[i] += dt;
        if (this.standT[i] > STAND_TIME + (i % 8) * 0.1) {
          this.standT[i] = 0;
          this.topple(b, r, v, x, z);
        }
      } else this.standT[i] = 0;
      // いま転がってきたメダル：穴に近づいて、入るか、おしくも外れるか
      if (this.fresh[i] > 0) {
        this.fresh[i] -= dt;
        const dz = z - front;
        const dy = y - HOLE.cy;
        const side = Math.sqrt(x * x + dy * dy);
        const d = Math.sqrt(side * side + dz * dz);
        if (d < near) near = d;
        // 寝て止まったら、もう「転がってきたメダル」ではない。ふちで揺れているあいだは、まだ決まらない
        const up = Math.abs(face);
        const sp2 = v.x * v.x + v.y * v.y + v.z * v.z;
        const onLip = side < HOLE.a && dz < 0.9;
        if (onLip) {
          this.lip[i] += dz < NEAR_DEPTH ? NEAR_TIME : dt;
        } else if (this.lip[i] > 0) {
          if (this.lip[i] >= NEAR_TIME && !this.silent) this.events.push({ t: 'near', x, y });
          this.lip[i] = 0;
        }
        if (!onLip && (this.fresh[i] <= 0 || (up > 0.9 && sp2 < 80))) this.settle(i);
        else if (this.fresh[i] <= 0) this.fresh[i] = 0.1;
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

  /** 転がり終わったメダルを、ふつうのメダルにする */
  private settle(i: number) {
    this.fresh[i] = 0;
    this.bodies[i]!.collider(0).setCollisionGroups(COIN_SETTLED);
  }

  /** 立っているメダルを、いま傾いているほうへそっと倒す。壁ぎわでは、壁と反対のほうへ */
  private topple(b: RAPIER.RigidBody, r: Quat, v: { x: number; y: number; z: number }, x: number, z: number) {
    // 面の向き（水平の成分）
    const nx = 2 * (r.x * r.y - r.w * r.z);
    const nz = 2 * (r.y * r.z + r.w * r.x);
    const len = Math.hypot(nx, nz) || 1;
    let s = 1 - 2 * (r.x * r.x + r.z * r.z) > 0 ? -1 : 1;
    if (Math.abs(x) > FIELD.halfW - COIN.r * 1.3 && Math.abs(nx) > len * 0.5) s = x * nx > 0 ? -1 : 1;
    else if (z < FIELD.backZ + COIN.r * 1.3 && Math.abs(nz) > len * 0.5) s = nz > 0 ? 1 : -1;
    const dx = (s * nx) / len;
    const dz = (s * nz) / len;
    // 下のふちを軸に、上がその向きへ倒れる回転
    const w = b.angvel();
    b.setAngvel({ x: w.x + TOPPLE * dz, y: w.y, z: w.z - TOPPLE * dx }, true);
    b.setLinvel({ x: v.x + TOPPLE * COIN.r * dx, y: v.y, z: v.z + TOPPLE * COIN.r * dz }, true);
  }

  /** スターホールに入ったメダルはなくならず、少しあとで台の奥（プッシャーの上）に戻る */
  private coinReturn(kind: number, delay: number) {
    this.enqueue({
      at: this.time + delay,
      ball: false,
      kind,
      x: rnd(-PAYOUT_DROP.xRange, PAYOUT_DROP.xRange),
      y: PAYOUT_DROP.y,
      z: PAYOUT_DROP.z + rnd(-0.6, 0.6),
      vx: rnd(-2, 2),
      vy: -12,
      vz: rnd(-0.8, 0.8),
      tilt: 0.9,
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
            rnd(5.5, 11),
            onPusher ? rnd(-15, -9) : rnd(-7, 8.5),
            0,
            -10,
            0,
            randomQuat(0.6),
            anySpin(2),
          );
        }
      }
      if (withBall && s === Math.floor(steps * 0.6)) this.spawnBall(rnd(-4, 4), 8, 4);
      this.stepOnce();
    }
    this.events.length = 0;
    this.impacts.length = 0;
    // 敷き詰めるときは、重なって出たメダルどうしがはじき合って、まれに1枚めりこむ（上の step で台の奥へ戻る）。
    // 見えない準備の間のことなので、遊んでいる間の数には入れない
    this.strays = 0;
    this.silent = false;
  }

  load(field: FieldSave) {
    const c = field.coins;
    let pending = Math.min(field.pending, 200);
    for (let i = 0; i + 7 < c.length; i += 8) {
      // 前の版で、奥の壁の裏に入りこんでいたメダルは、台の奥に落としなおす
      if (c[i + 2] < FIELD.backZ) {
        pending++;
        continue;
      }
      this.spawnCoin(c[i + 7] | 0, c[i], c[i + 1], c[i + 2], 0, 0, 0, { x: c[i + 3], y: c[i + 4], z: c[i + 5], w: c[i + 6] }, NO_SPIN);
    }
    const b = field.balls;
    for (let i = 0; i + 6 < b.length; i += 7) {
      this.spawnBall(b[i], b[i + 1], b[i + 2], { x: b[i + 3], y: b[i + 4], z: b[i + 5], w: b[i + 6] });
    }
    this.pusherPhase = this.prevPusherPhase = field.pusherPhase || 0;
    if (pending > 0) this.apply({ c: 'payout', n: pending });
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
    // レールの上のメダルと、これから落ちる払い出しは、枚数だけ残す
    let pending = this.rollers.length + this.feed[0].length + this.feed[1].length;
    for (const s of this.queue) if (!s.ball) pending++;
    return {
      shape: FIELD_SHAPE,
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
    buf[H.rolling] = this.rollers.length;
    buf[H.yawL] = this.prevYaw[0] * a1 + this.yaw[0] * alpha;
    buf[H.yawR] = this.prevYaw[1] * a1 + this.yaw[1] * alpha;
    buf[H.guard] = this.prevGuardLevel * a1 + this.guardLevel * alpha;
    buf[H.nCoins] = this.coinCount + this.rollers.length;
    buf[H.nBalls] = this.ballCount;
    buf[H.stepMs] = this.lastStepMs;
    buf[H.queue] = this.queue.length;
    buf[H.awake] = this.awake;

    let k = H.size;
    const cur = this.cur;
    const prev = this.prev;
    // レールの上を転がっているメダル（先に書く）
    for (const r of this.rollers) {
      const yaw = buf[r.side < 0 ? H.yawL : H.yawR];
      const h = armHeading(r.side, yaw);
      const p = armPoint(r.side, yaw, r.prevS * a1 + r.s * alpha, COIN.r, this.tv);
      const q = rollingQuat(h.x, h.z, r.prevRoll * a1 + r.roll * alpha, r.prevLean * a1 + r.lean * alpha, this.tq);
      buf[k] = r.kind + COIN_ROLLING;
      buf[k + 1] = p.x;
      buf[k + 2] = p.y;
      buf[k + 3] = p.z;
      buf[k + 4] = q.x;
      buf[k + 5] = q.y;
      buf[k + 6] = q.z;
      buf[k + 7] = q.w;
      k += STRIDE;
    }
    for (let pass = 0; pass < 2; pass++) {
      const wantBall = pass === 1;
      for (let i = 0; i < this.cap; i++) {
        const f = this.flags[i];
        if (!(f & F_ACTIVE) || (f & F_BALL ? !wantBall : wantBall)) continue;
        const o = i * T;
        buf[k] = this.kinds[i] + (!wantBall && (this.fresh[i] > 0 || f & F_IN) ? COIN_ROLLING : 0);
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
    return H.size + (LIMITS.maxCoins + LIMITS.maxBalls + MAX_ROLLERS) * STRIDE;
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
