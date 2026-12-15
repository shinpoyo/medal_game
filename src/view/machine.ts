// メダルゲームの筐体（台）を組み立てる。動く部分（プッシャー・スターホール・レール・ガード・LED・役物）の更新もここ。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SHOT } from '../core/arm.ts';
import { BACKWALL_BOTTOM, BALL_POCKET, FIELD, HOLE, PUSHER } from '../core/config.ts';
import { BINGO_PANEL_TOP, BingoBoard } from './bingoBoard.ts';
import { Gimmick } from './gimmick.ts';
import { BallPortal } from './portal.ts';
import { Rails } from './rails.ts';
import { StarHole } from './starHole.ts';
import { LOGO_ASPECT, fieldTexture, glowTexture, labelTexture, logoTexture, pusherFaceTexture, pusherTopTexture } from './textures.ts';

export const LCD_POSE = {
  w: 22,
  h: 11,
  tilt: -0.42,
  bottomY: 13.6,
  bottomZ: -16.3,
};

/** 液晶の上の端から、看板の中心までの高さ */
export const SIGN_UP = 3.0;

export function lcdCenter(): THREE.Vector3 {
  const { h, tilt, bottomY, bottomZ } = LCD_POSE;
  return new THREE.Vector3(0, bottomY + (h / 2) * Math.cos(tilt), bottomZ + (h / 2) * Math.sin(tilt));
}

export function lcdTop(): THREE.Vector3 {
  const { h, tilt, bottomY, bottomZ } = LCD_POSE;
  return new THREE.Vector3(0, bottomY + h * Math.cos(tilt), bottomZ + h * Math.sin(tilt));
}

/** 液晶の画面の中の場所（左上が 0,0、右下が 1,1）を、台の中の位置に直す */
export function lcdPoint(u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
  const { w, h, tilt } = LCD_POSE;
  const c = lcdCenter();
  const y = (0.5 - v) * h;
  return out.set((u - 0.5) * w, c.y + y * Math.cos(tilt) + 0.3 * Math.sin(-tilt), c.z + y * Math.sin(tilt) + 0.3 * Math.cos(tilt));
}

export type LightMode = 'idle' | 'fever' | 'reach' | 'nova' | 'jackpot' | 'title' | 'premium' | 'meteor';

interface Led {
  strip: number;
  t: number; // 帯の中の位置 0〜1
}

const CHANCE_GOLD = new THREE.Color(3, 2.1, 0.4);
/** 上段のふちの光：ふだん・いま撃つと上段に乗るとき・メダルが落ちたとき */
const EDGE_IDLE = new THREE.Color(0.3, 1.7, 2.4);
const EDGE_DECK = new THREE.Color(2.6, 1.3, 0.02);
const EDGE_FALL = new THREE.Color(3.2, 3.0, 2.4);

/** 1往復の中の t が、範囲の中にあれば 1。はしではなめらかに変わる */
function windowGlow(t: number, [from, to]: readonly [number, number]): number {
  const len = (to - from + 1) % 1;
  const u = THREE.MathUtils.euclideanModulo(t - from, 1);
  return THREE.MathUtils.smoothstep(u, 0, 0.04) * (1 - THREE.MathUtils.smoothstep(u, len - 0.04, len));
}

export class Machine {
  readonly root = new THREE.Group();
  readonly pusher = new THREE.Group();
  readonly rails = new Rails();
  readonly hole = new StarHole();
  readonly bingo = new BingoBoard();
  readonly gimmick: Gimmick;
  readonly portal = new BallPortal();
  private guards: THREE.Mesh[] = [];
  private pusherLed!: THREE.MeshBasicMaterial;
  /** 上段のふち（正面の上の線） */
  private edgeLed!: THREE.MeshBasicMaterial;
  private edgeBar!: THREE.Mesh;
  private fieldMat!: THREE.MeshStandardMaterial;
  private winGlowMat!: THREE.MeshBasicMaterial;
  private pocketMat!: THREE.MeshBasicMaterial;
  private slotGlowMats: THREE.MeshBasicMaterial[] = [];
  private logoMat!: THREE.MeshBasicMaterial;
  private leds!: THREE.InstancedMesh;
  private ledInfo: Led[] = [];
  private ledColor = new THREE.Color();
  private time = 0;
  private pulses: { color: THREE.Color; t: number; dur: number; kind: 'flash' | 'sweep' }[] = [];
  private winGlow = 0;
  private pocketGlow = 0;
  /** ボールが手前の縁に近いとき 0〜1 */
  ballChance = 0;
  /** いま撃つと穴に入りやすいか（0〜1）。矢印の光で知らせる */
  private holeChance = 0;
  /** いま撃つと上段に乗るか（0〜1）。上段のふちの光と、ねらいの輪で知らせる */
  private deckChance = 0;
  /** 上段からメダルが落ちた直後の光と、星なだれの残り時間 */
  private edgeGlow = 0;
  private slideT = 0;
  private lastFront = 0;
  /** プッシャーが奥へ引いているところか */
  private goingBack = false;
  private slotGlow = [0, 0];
  lightMode: LightMode = 'idle';
  readonly lcdMesh: THREE.Mesh;

  constructor(lcdTexture: THREE.Texture, fieldTexSize = 1024) {
    const root = this.root;
    const M = {
      chrome: new THREE.MeshStandardMaterial({ color: 0xe3e9f4, metalness: 1, roughness: 0.17 }),
      darkMetal: new THREE.MeshStandardMaterial({ color: 0x3b4258, metalness: 0.9, roughness: 0.32 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xffc766, metalness: 1, roughness: 0.22 }),
      cabinet: new THREE.MeshStandardMaterial({ color: 0x161c4e, metalness: 0.35, roughness: 0.38 }),
      cabinetDark: new THREE.MeshStandardMaterial({ color: 0x0b0e2a, metalness: 0.3, roughness: 0.5 }),
      acrylic: new THREE.MeshStandardMaterial({
        color: 0xbfe6ff,
        metalness: 0.1,
        roughness: 0.04,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        side: THREE.DoubleSide,
        envMapIntensity: 2.2,
      }),
      pit: new THREE.MeshStandardMaterial({ color: 0x0a0410, metalness: 0.2, roughness: 0.8 }),
    };

    // ---------------- 床 ----------------
    const ft = fieldTexture(fieldTexSize);
    this.fieldMat = new THREE.MeshStandardMaterial({
      map: ft.map,
      emissiveMap: ft.emissive,
      emissive: new THREE.Color(0x77d8ff),
      emissiveIntensity: 0.55,
      metalness: 0.55,
      roughness: 0.26,
      envMapIntensity: 0.9,
    });
    const W = FIELD.halfW;
    const zBack = FIELD.backZ - 0.5;
    const floorPiece = (x0: number, x1: number, z0: number, z1: number) => {
      const g = new THREE.BufferGeometry();
      const p = [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1];
      const uv = (x: number, z: number) => [(x + W) / (2 * W), 1 - (z - zBack) / (FIELD.frontZ - zBack)];
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([...uv(x0, z0), ...uv(x1, z0), ...uv(x1, z1), ...uv(x0, z1)], 2));
      g.setIndex([0, 2, 1, 0, 3, 2]);
      const m = new THREE.Mesh(g, this.fieldMat);
      m.receiveShadow = true;
      return m;
    };
    root.add(floorPiece(-W, W, zBack, FIELD.slotZ0));
    root.add(floorPiece(-FIELD.slotInner, FIELD.slotInner, FIELD.slotZ0, FIELD.frontZ));

    // 床の厚み（手前の縁）
    const lip = new THREE.Mesh(new THREE.BoxGeometry(FIELD.slotInner * 2, 0.9, 0.5), M.chrome);
    lip.position.set(0, -0.47, FIELD.frontZ - 0.24);
    root.add(lip);
    // 落とし口の光る線
    const edgeLine = new THREE.Mesh(
      new THREE.BoxGeometry(FIELD.slotInner * 2, 0.08, 0.08),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.6) }),
    );
    edgeLine.position.set(0, -0.06, FIELD.frontZ + 0.02);
    root.add(edgeLine);
    // ボールポケットの目印
    this.pocketMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.4, 0.3) });
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(BALL_POCKET.halfW * 2, 0.5, 0.12), this.pocketMat);
    pocket.position.set(0, -0.55, FIELD.frontZ + 0.04);
    root.add(pocket);
    const jpLabel = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 1.05),
      new THREE.MeshBasicMaterial({ map: labelTexture('BALL POCKET', '#fff3c4', '#ffae00'), transparent: true, depthWrite: false }),
    );
    jpLabel.position.set(0, -1.45, FIELD.frontZ + 0.12);
    root.add(jpLabel);

    // 払い出し口（手前の下）
    const chute = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 9), M.pit);
    chute.rotation.x = -Math.PI / 2 + 0.9;
    chute.position.set(0, -5.5, FIELD.frontZ + 1.3);
    root.add(chute);
    this.winGlowMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color(1.6, 1.1, 0.35),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.35,
    });
    const winGlow = new THREE.Mesh(new THREE.PlaneGeometry(W * 2.2, 5), this.winGlowMat);
    winGlow.rotation.x = -Math.PI / 2;
    winGlow.position.set(0, -2.4, FIELD.frontZ + 1.8);
    root.add(winGlow);

    // 横の落とし穴
    for (const s of [-1, 1]) {
      const pitW = W - FIELD.slotInner;
      const len = FIELD.frontZ - FIELD.slotZ0;
      const pit = new THREE.Mesh(new THREE.BoxGeometry(pitW, 0.2, len), M.pit);
      pit.position.set(s * (FIELD.slotInner + pitW / 2), -6, FIELD.slotZ0 + len / 2);
      root.add(pit);
      const gm = new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color: new THREE.Color(2.2, 0.25, 0.35),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.5,
      });
      this.slotGlowMats.push(gm);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(pitW * 2.2, len * 1.1), gm);
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(s * (FIELD.slotInner + pitW / 2), -2.5, FIELD.slotZ0 + len / 2);
      root.add(glow);
      // 床の切り口
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, len), M.chrome);
      edge.position.set(s * (FIELD.slotInner + 0.06), -0.47, FIELD.slotZ0 + len / 2);
      root.add(edge);
      const redLine = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.06, len),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.2, 0.3) }),
      );
      redLine.position.set(s * (FIELD.slotInner + 0.04), -0.04, FIELD.slotZ0 + len / 2);
      root.add(redLine);
      // フィーバーのガード
      const guard = new THREE.Mesh(
        new THREE.BoxGeometry(pitW, 0.14, len - 0.1),
        new THREE.MeshStandardMaterial({ color: 0x9dffd4, metalness: 0.9, roughness: 0.25, emissive: 0x19ff9a, emissiveIntensity: 0.6 }),
      );
      guard.position.set(s * (W + pitW / 2), -0.07, FIELD.slotZ0 + len / 2);
      guard.userData.side = s;
      guard.receiveShadow = true;
      this.guards.push(guard);
      root.add(guard);
    }

    // ---------------- 側面 ----------------
    const sideFront = -12;
    for (const s of [-1, 1]) {
      // アクリル板
      const len = FIELD.frontZ + 0.6 - sideFront;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(len, 8), M.acrylic);
      pane.rotation.y = (s * Math.PI) / 2;
      pane.position.set(s * W, 4, sideFront + len / 2);
      root.add(pane);
      // 上のレール
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, len, 16), M.chrome);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(s * (W + 0.2), 8, sideFront + len / 2);
      root.add(rail);
      // 手前の柱
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.9, 9.4, 0.9, 3, 0.25), M.chrome);
      post.position.set(s * (W + 0.35), 3.3, FIELD.frontZ + 0.5);
      root.add(post);
      // 台の外側（下）
      const base = new THREE.Mesh(new RoundedBoxGeometry(3.2, 9, 38, 3, 0.4), M.cabinet);
      base.position.set(s * (W + 1.8), -5.2, -7.2);
      base.receiveShadow = true;
      root.add(base);
      // 金の線は細く（上を向いた広い面を金色にすると、映り込みで大きく光ってしまう）
      for (const dx of [0.28, 3.3]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 38), M.gold);
        trim.position.set(s * (W + dx), -0.62, -7.2);
        root.add(trim);
      }
      // 奥の側面（高い壁）
      const tall = new THREE.Mesh(new RoundedBoxGeometry(2.4, 31, 13, 3, 0.4), M.cabinet);
      tall.position.set(s * (W + 1.25), 14.5, -18.6);
      root.add(tall);
      const tallTrim = new THREE.Mesh(new THREE.BoxGeometry(0.35, 30, 0.35), M.chrome);
      tallTrim.position.set(s * (W + 0.1), 14.5, -12.1);
      root.add(tallTrim);
    }
    // 手前の飾り板（エプロン）
    const apron = new THREE.Mesh(new RoundedBoxGeometry(W * 2 + 6.4, 9, 1.4, 3, 0.4), M.cabinet);
    apron.position.set(0, -6.4, FIELD.frontZ + 2.2);
    root.add(apron);
    const apronTrim = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 6.4, 0.3, 1.5), M.gold);
    apronTrim.position.set(0, -1.95, FIELD.frontZ + 2.2);
    root.add(apronTrim);

    // ---------------- 奥の壁 ----------------
    // 奥の壁はスタービンゴの盤
    const panelH = BINGO_PANEL_TOP - BACKWALL_BOTTOM;
    const backPanel = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, panelH), this.bingo.material);
    backPanel.position.set(0, BACKWALL_BOTTOM + panelH / 2, FIELD.backZ - 0.01);
    root.add(backPanel);
    const backBar = new THREE.Mesh(new THREE.BoxGeometry(W * 2, 0.5, 0.6), M.chrome);
    backBar.position.set(0, BACKWALL_BOTTOM + 0.25, FIELD.backZ - 0.2);
    root.add(backBar);

    // 液晶
    const { w: lw, h: lh, tilt } = LCD_POSE;
    const lcdMat = new THREE.MeshBasicMaterial({ map: lcdTexture, toneMapped: true });
    lcdMat.color.setScalar(1.08);
    this.lcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), lcdMat);
    const c = lcdCenter();
    this.lcdMesh.position.copy(c);
    this.lcdMesh.rotation.x = tilt;
    root.add(this.lcdMesh);
    const bezel = new THREE.Mesh(new RoundedBoxGeometry(lw + 1.6, lh + 1.6, 0.8, 4, 0.35), M.darkMetal);
    // 液晶の板より奥に置く（前に出ると液晶をふさぐ）
    bezel.position.copy(c).add(new THREE.Vector3(0, -0.5 * Math.sin(-tilt), -0.5 * Math.cos(tilt)));
    bezel.rotation.x = tilt;
    root.add(bezel);
    const bezelGold = new THREE.Mesh(new RoundedBoxGeometry(lw + 0.7, lh + 0.7, 0.5, 4, 0.2), M.gold);
    bezelGold.position.copy(c).add(new THREE.Vector3(0, -0.28 * Math.sin(-tilt), -0.28 * Math.cos(tilt)));
    bezelGold.rotation.x = tilt;
    root.add(bezelGold);
    // 液晶の後ろの箱（液晶と同じ角度で、液晶の板より奥に置く）
    const boxD = 4;
    const lcdNormal = new THREE.Vector3(0, Math.sin(-tilt), Math.cos(tilt));
    const lcdBox = new THREE.Mesh(new THREE.BoxGeometry(W * 2, lh + 3, boxD), M.cabinetDark);
    lcdBox.position.copy(c).addScaledVector(lcdNormal, -(0.95 + boxD / 2));
    lcdBox.rotation.x = tilt;
    root.add(lcdBox);
    // 液晶と下の壁の間
    const sill = new THREE.Mesh(new THREE.BoxGeometry(W * 2, 1.4, 1.6), M.cabinet);
    sill.position.set(0, LCD_POSE.bottomY - 0.3, -16.7);
    root.add(sill);

    // 看板
    const top = lcdTop();
    const logo = logoTexture();
    this.logoMat = new THREE.MeshBasicMaterial({ map: logo, transparent: true, depthWrite: false });
    this.logoMat.color.setScalar(1.25);
    // 看板は細長くして、そのぶん台を大きく見せる
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(20.5, 20.5 / LOGO_ASPECT), this.logoMat);
    sign.position.set(0, top.y + SIGN_UP, top.z - 1.6);
    sign.rotation.x = -0.25;
    const signBack = new THREE.Mesh(new RoundedBoxGeometry(23.4, 3.9, 1.2, 4, 0.5), M.cabinetDark);
    signBack.position.copy(sign.position).add(new THREE.Vector3(0, 0, -0.75));
    signBack.rotation.x = -0.25;
    const signRim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 64), M.gold);
    signRim.scale.set(11.9, 1.95, 1);
    signRim.position.copy(sign.position).add(new THREE.Vector3(0, 0, -0.1));
    signRim.rotation.x = -0.25;
    root.add(signBack, signRim, sign);

    // ---------------- プッシャー（正面のまん中にスターホール） ----------------
    const D = PUSHER.depth / 2;
    const ph = PUSHER.h / 2;
    const holeY = HOLE.cy - PUSHER.gapBelow - ph;
    const pTop = new THREE.MeshStandardMaterial({ map: pusherTopTexture(1024, 1024), metalness: 0.95, roughness: 0.22 });
    const faceMap = pusherFaceTexture();
    const pFront = new THREE.MeshStandardMaterial({
      map: faceMap,
      emissiveMap: faceMap,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 0.35,
      metalness: 0.5,
      roughness: 0.35,
    });
    const pSide = new THREE.MeshStandardMaterial({ color: 0x2a3050, metalness: 0.8, roughness: 0.3 });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const body = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2, PUSHER.h, PUSHER.depth), [pSide, pSide, pTop, pSide, hidden, pSide]);
    body.castShadow = true;
    body.receiveShadow = true;
    this.pusher.add(body);
    // 正面（丸い穴のあいた板）
    const face = new THREE.Shape();
    face.moveTo(-PUSHER.halfW, -ph);
    face.lineTo(PUSHER.halfW, -ph);
    face.lineTo(PUSHER.halfW, ph);
    face.lineTo(-PUSHER.halfW, ph);
    face.closePath();
    const holePath = new THREE.Path();
    holePath.absarc(0, holeY, HOLE.r, 0, Math.PI * 2, true);
    face.holes.push(holePath);
    const faceGeo = new THREE.ShapeGeometry(face, 48);
    const fp = faceGeo.attributes.position;
    const fuv = faceGeo.attributes.uv;
    for (let i = 0; i < fp.count; i++) {
      fuv.setXY(i, (fp.getX(i) + PUSHER.halfW) / (2 * PUSHER.halfW), (fp.getY(i) + ph) / (2 * ph));
    }
    const facePlate = new THREE.Mesh(faceGeo, pFront);
    facePlate.position.z = D + 0.002;
    facePlate.receiveShadow = true;
    this.pusher.add(facePlate);
    this.pusher.add(this.hole.root);
    this.pusherLed = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.8, 2.4) });
    this.edgeLed = new THREE.MeshBasicMaterial({ color: EDGE_IDLE.clone() });
    this.edgeBar = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2 - 0.4, 0.14, 0.1), this.edgeLed);
    this.edgeBar.position.set(0, ph - 0.2, D + 0.03);
    this.pusher.add(this.edgeBar);
    const led2 = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2 - 0.4, 0.12, 0.1), this.pusherLed);
    led2.position.set(0, -ph + 0.2, D + 0.03);
    this.pusher.add(led2);
    const pEdge = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2, 0.12, 0.2), M.chrome);
    pEdge.position.set(0, ph - 0.06, D - 0.1);
    this.pusher.add(pEdge);
    this.pusher.position.set(0, PUSHER.gapBelow + PUSHER.h / 2, -5 - D);
    root.add(this.pusher);

    // ---------------- 左右のレール ----------------
    root.add(this.rails.root);

    // ---------------- LED ----------------
    this.buildLeds(top);

    // ---------------- ほしの役物・ボールの出口 ----------------
    const lc = lcdCenter();
    const lcdUp = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
    const target = lc.clone().addScaledVector(lcdNormal, 2.6).addScaledVector(lcdUp, 2.2);
    const home = new THREE.Vector3(0, top.y + 13, top.z + 1);
    this.gimmick = new Gimmick(home, target, tilt * 0.6);
    root.add(this.gimmick.root);
    root.add(this.portal.root);
  }

  private buildLeds(lcdTopPos: THREE.Vector3) {
    const pts: THREE.Vector3[] = [];
    const add = (p: THREE.Vector3, strip: number, t: number) => {
      pts.push(p);
      this.ledInfo.push({ strip, t });
    };
    const W = FIELD.halfW;
    // 側面の上（左右）
    for (const s of [-1, 1]) {
      const n = 20;
      for (let i = 0; i < n; i++) {
        const z = -11.5 + (i / (n - 1)) * (FIELD.frontZ + 11.5);
        add(new THREE.Vector3(s * (W + 0.2), 8.42, z), s < 0 ? 0 : 1, i / (n - 1));
      }
    }
    // 液晶のまわり
    const { w, h, tilt } = LCD_POSE;
    const c = lcdCenter();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
    const per = 2 * (w + h + 2.4);
    const n = 46;
    for (let i = 0; i < n; i++) {
      let d = (i / n) * per;
      const hw = w / 2 + 1.1;
      const hh = h / 2 + 1.1;
      let x = 0;
      let y = 0;
      if (d < 2 * hw) {
        x = -hw + d;
        y = hh;
      } else if ((d -= 2 * hw) < 2 * hh) {
        x = hw;
        y = hh - d;
      } else if ((d -= 2 * hh) < 2 * hw) {
        x = hw - d;
        y = -hh;
      } else {
        d -= 2 * hw;
        x = -hw;
        y = -hh + d;
      }
      const p = new THREE.Vector3(x, y, 0.35).applyQuaternion(q).add(c);
      add(p, 2, i / n);
    }
    // 手前の縁の下
    for (let i = 0; i < 22; i++) {
      const x = -W - 1.5 + (i / 21) * (W * 2 + 3);
      add(new THREE.Vector3(x, -1.95, FIELD.frontZ + 2.95), 3, i / 21);
    }
    // 看板のまわり（楕円）
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const p = new THREE.Vector3(Math.cos(a) * 12.5, Math.sin(a) * 2.3, 0.2);
      p.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.25);
      p.add(new THREE.Vector3(0, lcdTopPos.y + SIGN_UP, lcdTopPos.z - 1.6));
      add(p, 4, i / 34);
    }
    const geo = new THREE.SphereGeometry(0.2, 10, 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.leds = new THREE.InstancedMesh(geo, mat, pts.length);
    const m = new THREE.Matrix4();
    pts.forEach((p, i) => {
      m.makeTranslation(p.x, p.y, p.z);
      this.leds.setMatrixAt(i, m);
      this.leds.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    this.leds.frustumCulled = false;
    this.root.add(this.leds);
  }

  // ------------------------------------------------------------------
  // 演出の合図

  pulse(color: THREE.ColorRepresentation, dur = 0.6, kind: 'flash' | 'sweep' = 'flash') {
    this.pulses.push({ color: new THREE.Color(color), t: 0, dur, kind });
    if (this.pulses.length > 6) this.pulses.shift();
  }

  onWin() {
    this.winGlow = Math.min(1.6, this.winGlow + 0.35);
  }
  onPocket() {
    this.pocketGlow = 2;
  }
  onLost(x: number) {
    this.slotGlow[x < 0 ? 0 : 1] = 1.4;
  }
  /** 上段から1枚落ちた（slide：星なだれの最中） */
  onFall(slide: boolean) {
    this.edgeGlow = Math.min(1.2, this.edgeGlow + 0.4);
    if (slide) this.slideT = 0.9;
  }

  // ------------------------------------------------------------------
  // 毎フレーム

  /** スターホールの中心（ワールド座標）。out 正面から手前へ前に出した位置 */
  holePosition(out = new THREE.Vector3(), forward = 0): THREE.Vector3 {
    return out.set(0, HOLE.cy, this.pusher.position.z + PUSHER.depth / 2 + forward);
  }

  updateKinematics(pusherFront: number, guard: number) {
    this.pusher.position.z = pusherFront - PUSHER.depth / 2;
    // いま1往復のどこか（0.25 = いちばん手前、0.5 = まん中を奥へ、0.75 = いちばん奥）。
    // 出ているときに撃つと上段に乗り、奥へ引くときに撃つと穴に入りやすい
    const q = Math.asin(THREE.MathUtils.clamp((PUSHER.frontMid - pusherFront) / PUSHER.stroke, -1, 1)) / (Math.PI * 2);
    // 物理の返事がおくれて同じ位置のままのコマでは、向きを変えない（矢印がちらつくため）
    if (pusherFront !== this.lastFront) this.goingBack = pusherFront < this.lastFront;
    this.lastFront = pusherFront;
    let turn = this.goingBack ? 0.5 + q : 1 - q;
    // フィーバー中（横の穴がふさがっている間）はプッシャーが速いので、転がって着くまでに進む分（約0.7秒）を足す
    if (guard > 0.5) turn += 0.7 * (1 / PUSHER.periodFever - 1 / PUSHER.period);
    // 見てから指が動くまでの約0.2秒だけ、早めに光らせて、早めに消す
    turn += 0.2 / PUSHER.period;
    this.holeChance = windowGlow(turn, SHOT.hole);
    this.deckChance = windowGlow(turn, SHOT.deck);
    const pitW = FIELD.halfW - FIELD.slotInner;
    for (const g of this.guards) {
      const s = g.userData.side as number;
      g.position.x = s * (FIELD.halfW + pitW / 2 - pitW * guard);
      g.visible = guard > 0.01;
    }
  }

  /** いま撃つと上段に乗るか（0〜1） */
  get onDeck(): number {
    return this.deckChance;
  }

  /** holeNear：穴に一番近い「転がってきたメダル」までの距離／ full：保留がいっぱい */
  updateLights(dt: number, holeNear: number, full: boolean) {
    this.time += dt;
    const t = this.time;
    this.winGlow = Math.max(0, this.winGlow - dt * 1.6);
    this.pocketGlow = Math.max(0, this.pocketGlow - dt * 1.5);
    this.bingo.update(dt);
    this.gimmick.update(dt, t);
    this.portal.update(dt, t);
    this.hole.update(dt, t, holeNear, full, this.holeChance);
    this.slotGlow[0] = Math.max(0, this.slotGlow[0] - dt * 2);
    this.slotGlow[1] = Math.max(0, this.slotGlow[1] - dt * 2);
    this.winGlowMat.opacity = 0.3 + this.winGlow * 0.45;
    this.slotGlowMats[0].opacity = 0.35 + this.slotGlow[0] * 0.5;
    this.slotGlowMats[1].opacity = 0.35 + this.slotGlow[1] * 0.5;
    const chance = this.ballChance;
    const pk = 1 + this.pocketGlow * 1.5 + (chance > 0 ? chance * (0.8 + 0.8 * Math.sin(t * 18)) : 0.3 * Math.sin(t * 3));
    this.pocketMat.color.setRGB(2.0 * pk, 1.3 * pk, 0.35 * pk);
    const mode = this.lightMode;
    // プッシャーの LED
    const party = mode === 'fever' || mode === 'jackpot';
    if (party) this.pusherLed.color.setHSL((t * 0.6) % 1, 1, 0.55).multiplyScalar(2.2);
    else this.pusherLed.color.setRGB(0.3, 1.6 + 0.4 * Math.sin(t * 2), 2.4);
    // 上段のふち：いま撃つと上段に乗るときは金色、メダルが落ちると白く光る。星なだれの間は虹色
    this.edgeGlow = Math.max(0, this.edgeGlow - dt * 3.2);
    this.slideT = Math.max(0, this.slideT - dt);
    if (this.slideT > 0) this.edgeLed.color.setHSL((t * 1.6) % 1, 1, 0.6).multiplyScalar(2.8);
    else {
      // 水色と金色をまぜると白っぽくなるので、金色になりきったら、明るさだけをゆらす
      this.edgeLed.color.copy(party ? this.pusherLed.color : EDGE_IDLE).lerp(EDGE_DECK, this.deckChance);
      this.edgeLed.color.multiplyScalar(1 + this.deckChance * 0.25 * Math.sin(t * 14));
      this.edgeLed.color.lerp(EDGE_FALL, Math.min(1, this.edgeGlow));
    }
    this.edgeBar.scale.y = 1 + this.deckChance * 1.2;
    this.fieldMat.emissiveIntensity = mode === 'fever' ? 0.75 + 0.25 * Math.sin(t * 6) : 0.5 + 0.06 * Math.sin(t * 1.3);
    this.logoMat.color.setScalar(1.15 + 0.12 * Math.sin(t * 2.2) + (mode === 'jackpot' ? 0.4 * Math.sin(t * 20) : 0));

    // パルスの寿命
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      this.pulses[i].t += dt;
      if (this.pulses[i].t > this.pulses[i].dur) this.pulses.splice(i, 1);
    }

    const c = this.ledColor;
    const n = this.ledInfo.length;
    for (let i = 0; i < n; i++) {
      const L = this.ledInfo[i];
      const ph = L.t;
      switch (mode) {
        case 'fever':
          c.setHSL((ph * 2 + t * 1.4) % 1, 1, 0.55);
          c.multiplyScalar(1.6 + 1.2 * (0.5 + 0.5 * Math.sin(ph * 40 - t * 18)));
          break;
        case 'jackpot': {
          const on = Math.floor(t * 12 + ph * 8) % 2 === 0;
          c.setHSL((t * 2 + ph) % 1, 1, 0.6).multiplyScalar(on ? 3 : 0.4);
          break;
        }
        case 'reach': {
          const on = 0.5 + 0.5 * Math.sin(t * 22 + ph * 12);
          c.setRGB(2.6 * on + 0.3, 0.15, 0.35 * on);
          break;
        }
        case 'nova': {
          // 白から虹へ、速く回る
          const on = 0.5 + 0.5 * Math.sin(t * 30 - ph * 20);
          c.setHSL((t * 0.8 + ph) % 1, 1, 0.5 + on * 0.3).multiplyScalar(1.2 + on * 1.8);
          break;
        }
        case 'premium': {
          const on = Math.floor(t * 20) % 2 === 0;
          c.setHSL((t * 3 + ph * 2) % 1, 1, 0.6).multiplyScalar(on ? 3.4 : 0.6);
          break;
        }
        case 'meteor': {
          // 青白い光が上から下へ流れる
          const wave = Math.max(0, Math.sin(ph * 18 + t * 16 + L.strip * 2));
          c.setRGB(0.4 + wave * 2.2, 0.8 + wave * 2.2, 1.6 + wave * 1.4);
          break;
        }
        case 'title':
          c.setHSL((ph + t * 0.15) % 1, 0.85, 0.6).multiplyScalar(1.2 + 0.8 * Math.max(0, Math.sin(ph * 25 - t * 4)));
          break;
        default: {
          // ゆっくり流れる星明かり
          const wave = 0.5 + 0.5 * Math.sin(ph * 14 - t * 2.4 + L.strip);
          c.setHSL(0.55 + 0.12 * Math.sin(t * 0.3 + L.strip), 0.85, 0.55).multiplyScalar(0.55 + wave * 1.1);
        }
      }
      // ボールが手前に近いとき：手前の LED を金色に
      if (chance > 0 && L.strip === 3) {
        const on = 0.5 + 0.5 * Math.sin(t * 18 + ph * 10);
        c.lerp(CHANCE_GOLD, chance * on);
      }
      for (const p of this.pulses) {
        const u = p.t / p.dur;
        let k: number;
        if (p.kind === 'sweep') {
          const d = Math.abs(ph - u);
          k = Math.max(0, 1 - d * 6);
        } else {
          k = 1 - u;
        }
        if (k > 0) c.lerp(p.color, Math.min(1, k)).multiplyScalar(1 + k * 0.8);
      }
      this.leds.setColorAt(i, c);
    }
    if (this.leds.instanceColor) this.leds.instanceColor.needsUpdate = true;
  }
}
