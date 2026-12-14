// メダルゲームの筐体（台）を組み立てる。動く部分（プッシャー・スターホール・発射機・ガード・LED・役物）の更新もここ。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BACKWALL_BOTTOM, BALL_POCKET, FIELD, HOLE, LAUNCHER, PUSHER, PUSHER_TOP } from '../core/config.ts';
import { rimHeight } from '../physics/sim.ts';
import { BingoBoard } from './bingoBoard.ts';
import { Gimmick } from './gimmick.ts';
import { BallPortal } from './portal.ts';
import { fieldTexture, glowTexture, labelTexture, logoTexture, pusherTopTexture, swirlTexture } from './textures.ts';

export const LCD_POSE = {
  w: 22,
  h: 11,
  tilt: -0.42,
  bottomY: 15.2,
  bottomZ: -16.3,
};

export function lcdCenter(): THREE.Vector3 {
  const { h, tilt, bottomY, bottomZ } = LCD_POSE;
  return new THREE.Vector3(0, bottomY + (h / 2) * Math.cos(tilt), bottomZ + (h / 2) * Math.sin(tilt));
}

export function lcdTop(): THREE.Vector3 {
  const { h, tilt, bottomY, bottomZ } = LCD_POSE;
  return new THREE.Vector3(0, bottomY + h * Math.cos(tilt), bottomZ + h * Math.sin(tilt));
}

export type LightMode = 'idle' | 'fever' | 'reach' | 'nova' | 'jackpot' | 'title' | 'premium' | 'meteor';

/** スターホールのふちの形（見た目）。物理の八角形と同じ高さの決め方で、丸くつなぐ */
function rimGeometry(segments = 72): THREE.BufferGeometry {
  const a = HOLE.a;
  const t = HOLE.rimT;
  const pos: number[] = [];
  const idx: number[] = [];
  const prof = (h: number): [number, number][] => [
    [a, -0.3],
    [a, h - 0.1],
    [a + 0.08, h],
    [a + t - 0.08, h],
    [a + t, h - 0.1],
    [a + t, 0],
  ];
  const P = 6;
  for (let i = 0; i <= segments; i++) {
    const th = (i / segments) * Math.PI * 2;
    const h = rimHeight(th);
    for (const [r, y] of prof(h)) pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < P - 1; j++) {
      const a0 = i * P + j;
      const a1 = (i + 1) * P + j;
      idx.push(a0, a0 + 1, a1, a1, a0 + 1, a1 + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Led {
  strip: number;
  t: number; // 帯の中の位置 0〜1
}

const CHANCE_GOLD = new THREE.Color(3, 2.1, 0.4);

export class Machine {
  readonly root = new THREE.Group();
  readonly pusher = new THREE.Group();
  readonly launcher = new THREE.Group();
  readonly bingo = new BingoBoard();
  readonly gimmick: Gimmick;
  readonly portal = new BallPortal();
  private holeLeds!: THREE.InstancedMesh;
  private holeGlowMat!: THREE.MeshBasicMaterial;
  private holeSwirl!: THREE.Mesh;
  private holeSwirlMat!: THREE.MeshBasicMaterial;
  private holeLabelMat!: THREE.MeshBasicMaterial;
  private aimLine!: THREE.Mesh;
  private aimMat!: THREE.MeshBasicMaterial;
  private guards: THREE.Mesh[] = [];
  private pusherLed!: THREE.MeshBasicMaterial;
  private fieldMat!: THREE.MeshStandardMaterial;
  private winGlowMat!: THREE.MeshBasicMaterial;
  private pocketMat!: THREE.MeshBasicMaterial;
  private slotGlowMats: THREE.MeshBasicMaterial[] = [];
  private logoMat!: THREE.MeshBasicMaterial;
  private leds!: THREE.InstancedMesh;
  private ledInfo: Led[] = [];
  private ledColor = new THREE.Color();
  private aimX = 0;
  private time = 0;
  private pulses: { color: THREE.Color; t: number; dur: number; kind: 'flash' | 'sweep' }[] = [];
  private winGlow = 0;
  private holeGlow = 0;
  private holeColor = new THREE.Color(2.4, 1.8, 0.6);
  private pocketGlow = 0;
  /** ボールが手前の縁に近いとき 0〜1 */
  ballChance = 0;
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
      const trim = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.25, 38), M.gold);
      trim.position.set(s * (W + 1.8), -0.6, -7.2);
      root.add(trim);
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
    const panelH = 14.6 - BACKWALL_BOTTOM;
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
    sill.position.set(0, 14.9, -16.7);
    root.add(sill);

    // 看板
    const top = lcdTop();
    const logo = logoTexture();
    this.logoMat = new THREE.MeshBasicMaterial({ map: logo, transparent: true, depthWrite: false });
    this.logoMat.color.setScalar(1.25);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(22, 5.5), this.logoMat);
    sign.position.set(0, top.y + 4.4, top.z - 1.6);
    sign.rotation.x = -0.25;
    const signBack = new THREE.Mesh(new RoundedBoxGeometry(23.4, 6.3, 1.2, 4, 0.5), M.cabinetDark);
    signBack.position.copy(sign.position).add(new THREE.Vector3(0, 0, -0.75));
    signBack.rotation.x = -0.25;
    const signRim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 64), M.gold);
    signRim.scale.set(11.9, 3.3, 1);
    signRim.position.copy(sign.position).add(new THREE.Vector3(0, 0, -0.1));
    signRim.rotation.x = -0.25;
    root.add(signBack, signRim, sign);

    // ---------------- プッシャー（スターホールつき） ----------------
    const D = PUSHER.depth / 2;
    const ph = PUSHER.h / 2;
    const holeZ = D - HOLE.inset;
    const pTop = new THREE.MeshStandardMaterial({
      map: pusherTopTexture(1024, 1024, HOLE.inset / PUSHER.depth),
      metalness: 0.95,
      roughness: 0.22,
    });
    const pFront = new THREE.MeshStandardMaterial({ color: 0x1b2256, metalness: 0.6, roughness: 0.35 });
    const pSide = new THREE.MeshStandardMaterial({ color: 0x2a3050, metalness: 0.8, roughness: 0.3 });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const body = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2, PUSHER.h, PUSHER.depth), [pSide, pSide, hidden, pSide, pFront, pSide]);
    body.castShadow = true;
    body.receiveShadow = true;
    this.pusher.add(body);
    // 上面（穴のあいた板）
    const topShape = new THREE.Shape();
    topShape.moveTo(-PUSHER.halfW, -D);
    topShape.lineTo(PUSHER.halfW, -D);
    topShape.lineTo(PUSHER.halfW, D);
    topShape.lineTo(-PUSHER.halfW, D);
    topShape.closePath();
    const holePath = new THREE.Path();
    holePath.absarc(0, -holeZ, HOLE.a, 0, Math.PI * 2, true);
    topShape.holes.push(holePath);
    const topGeo = new THREE.ShapeGeometry(topShape, 48);
    const tp = topGeo.attributes.position;
    const tuv = topGeo.attributes.uv;
    for (let i = 0; i < tp.count; i++) {
      tuv.setXY(i, (tp.getX(i) + PUSHER.halfW) / (2 * PUSHER.halfW), (tp.getY(i) + D) / (2 * D));
    }
    const topPlate = new THREE.Mesh(topGeo, pTop);
    topPlate.rotation.x = -Math.PI / 2;
    topPlate.position.y = ph + 0.002;
    topPlate.receiveShadow = true;
    this.pusher.add(topPlate);
    // 穴の中（暗い筒と、底のうずまき）
    const shaftH = PUSHER.h - 0.25;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(HOLE.a, HOLE.a, shaftH, 40, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x0c0f2c, metalness: 0.5, roughness: 0.6, side: THREE.BackSide, emissive: 0x1a0c40, emissiveIntensity: 0.6 }),
    );
    shaft.position.set(0, ph - shaftH / 2, holeZ);
    this.pusher.add(shaft);
    this.holeSwirlMat = new THREE.MeshBasicMaterial({
      map: swirlTexture(256, 5),
      color: new THREE.Color(1.2, 0.8, 2.4),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.holeSwirl = new THREE.Mesh(new THREE.CircleGeometry(HOLE.a * 0.98, 40), this.holeSwirlMat);
    this.holeSwirl.rotation.x = -Math.PI / 2;
    this.holeSwirl.position.set(0, ph - shaftH + 0.05, holeZ);
    this.pusher.add(this.holeSwirl);
    // 盛り上がったふち
    const rim = new THREE.Mesh(rimGeometry(), M.gold);
    rim.position.set(0, ph, holeZ);
    rim.castShadow = true;
    rim.receiveShadow = true;
    this.pusher.add(rim);
    // ふちの上の LED
    const nLed = 14;
    this.holeLeds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), nLed);
    const lm = new THREE.Matrix4();
    for (let i = 0; i < nLed; i++) {
      const th = (i / nLed) * Math.PI * 2;
      const r = HOLE.a + HOLE.rimT / 2;
      lm.makeTranslation(Math.cos(th) * r, ph + rimHeight(th) + 0.04, holeZ + Math.sin(th) * r);
      this.holeLeds.setMatrixAt(i, lm);
      this.holeLeds.setColorAt(i, new THREE.Color(2, 1.5, 0.5));
    }
    this.holeLeds.frustumCulled = false;
    this.pusher.add(this.holeLeds);
    // 入ったときに光る輪（上面にのせる）
    this.holeGlowMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color(2.4, 1.8, 0.6),
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const holeGlow = new THREE.Mesh(new THREE.PlaneGeometry(HOLE.a * 5.2, HOLE.a * 5.2), this.holeGlowMat);
    holeGlow.rotation.x = -Math.PI / 2;
    holeGlow.position.set(0, ph + 0.05, holeZ);
    this.pusher.add(holeGlow);
    // 前面の文字
    this.holeLabelMat = new THREE.MeshBasicMaterial({
      map: labelTexture('★ STAR HOLE ★', '#fff3c4', '#ffae00', 768, 128),
      transparent: true,
      depthWrite: false,
    });
    const holeLabel = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 1.1), this.holeLabelMat);
    holeLabel.position.set(0, 0.02, D + 0.04);
    this.pusher.add(holeLabel);
    this.pusherLed = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.8, 2.4) });
    for (const s of [-1, 1]) {
      // 文字をよけて左右に
      const led = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW - 3.6, 0.22, 0.1), this.pusherLed);
      led.position.set(s * (3.6 + (PUSHER.halfW - 3.6) / 2 - 0.2), 0.02, D + 0.03);
      this.pusher.add(led);
    }
    const ledTop = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2 - 0.4, 0.14, 0.1), this.pusherLed);
    ledTop.position.set(0, ph - 0.3, D + 0.03);
    this.pusher.add(ledTop);
    const led2 = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2 - 0.4, 0.12, 0.1), this.pusherLed);
    led2.position.set(0, -ph + 0.4, D + 0.03);
    this.pusher.add(led2);
    const pEdge = new THREE.Mesh(new THREE.BoxGeometry(PUSHER.halfW * 2, 0.12, 0.2), M.chrome);
    pEdge.position.set(0, ph - 0.06, D - 0.1);
    this.pusher.add(pEdge);
    this.pusher.position.set(0, PUSHER.gapBelow + PUSHER.h / 2, -5 - D);
    root.add(this.pusher);

    // ---------------- 発射機 ----------------
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, W * 2, 16), M.chrome);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, LAUNCHER.y + 1.25, LAUNCHER.z - 0.4);
    root.add(rail);
    const sled = new THREE.Mesh(new RoundedBoxGeometry(2.8, 1.5, 1.9, 3, 0.4), M.chrome);
    sled.castShadow = true;
    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.0, 0.5, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x2a3155, metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide }),
    );
    nozzle.position.y = -0.95;
    const tip = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.09, 8, 32),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.0, 2.6) }),
    );
    tip.rotation.x = Math.PI / 2;
    tip.position.y = -1.2;
    this.launcher.add(sled, nozzle, tip);
    this.aimMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color(0.5, 1.6, 2.2),
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lineH = LAUNCHER.y - 1.3 - (PUSHER_TOP + 0.4);
    this.aimLine = new THREE.Mesh(new THREE.PlaneGeometry(0.7, lineH), this.aimMat);
    this.aimLine.position.y = -1.3 - lineH / 2;
    this.launcher.add(this.aimLine);
    this.launcher.position.set(0, LAUNCHER.y, LAUNCHER.z);
    root.add(this.launcher);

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
      const p = new THREE.Vector3(Math.cos(a) * 12.6, Math.sin(a) * 3.75, 0.2);
      p.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.25);
      p.add(new THREE.Vector3(0, lcdTopPos.y + 4.4, lcdTopPos.z - 1.6));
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
  /** スターホールに入った（色は保留の色） */
  onHole(color: THREE.Color | null) {
    this.holeGlow = 1.6;
    this.holeColor.copy(color ?? new THREE.Color(0.6, 0.7, 1.2));
  }
  onPocket() {
    this.pocketGlow = 2;
  }
  onLost(x: number) {
    this.slotGlow[x < 0 ? 0 : 1] = 1.4;
  }

  // ------------------------------------------------------------------
  // 毎フレーム

  /** スターホールの中心（ワールド座標） */
  holePosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, PUSHER_TOP, this.pusher.position.z + PUSHER.depth / 2 - HOLE.inset);
  }

  updateKinematics(pusherFront: number, guard: number) {
    this.pusher.position.z = pusherFront - PUSHER.depth / 2;
    const pitW = FIELD.halfW - FIELD.slotInner;
    for (const g of this.guards) {
      const s = g.userData.side as number;
      g.position.x = s * (FIELD.halfW + pitW / 2 - pitW * guard);
      g.visible = guard > 0.01;
    }
  }

  updateLauncher(aim: number, dt: number, firing: boolean) {
    const target = aim * LAUNCHER.range;
    this.aimX += (target - this.aimX) * Math.min(1, dt * 22);
    this.launcher.position.x = this.aimX;
    this.aimMat.opacity += ((firing ? 0.55 : 0.22) - this.aimMat.opacity) * Math.min(1, dt * 8);
  }

  private updateHole(dt: number, holds: number) {
    const t = this.time;
    this.holeSwirl.rotation.z -= dt * (1.5 + this.holeGlow * 6);
    const g = this.holeGlow;
    this.holeSwirlMat.color.setRGB(1.2 + g * 1.5, 0.8 + g * 1.2, 2.4 + g);
    this.holeGlowMat.opacity = 0.18 + g * 0.5;
    if (g > 0.05) this.holeGlowMat.color.copy(this.holeColor);
    else this.holeGlowMat.color.setRGB(2.4, 1.8, 0.6);
    const full = holds >= 4;
    const n = this.holeLeds.count;
    const c = this.ledColor;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      if (g > 0.05) {
        // 入った：保留の色で一周まわる
        const k = Math.max(0, Math.sin(u * Math.PI * 2 * 2 - t * 26));
        c.copy(this.holeColor).multiplyScalar(0.6 + k * g * 1.4);
      } else if (full) {
        c.setRGB(0.5, 0.35, 0.15);
      } else {
        const k = Math.max(0, Math.sin(u * Math.PI * 2 - t * 4));
        c.setRGB(1.2 + k * 1.6, 0.9 + k * 1.1, 0.3 + k * 0.4);
      }
      this.holeLeds.setColorAt(i, c);
    }
    if (this.holeLeds.instanceColor) this.holeLeds.instanceColor.needsUpdate = true;
    this.holeLabelMat.color.setScalar(1 + g * 0.8 + (full ? -0.4 : 0.15 * Math.sin(t * 3)));
  }

  updateLights(dt: number, holds: number) {
    this.time += dt;
    const t = this.time;
    this.winGlow = Math.max(0, this.winGlow - dt * 1.6);
    this.holeGlow = Math.max(0, this.holeGlow - dt * 1.4);
    this.pocketGlow = Math.max(0, this.pocketGlow - dt * 1.5);
    this.bingo.update(dt);
    this.gimmick.update(dt, t);
    this.portal.update(dt, t);
    this.updateHole(dt, holds);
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
    if (mode === 'fever' || mode === 'jackpot') this.pusherLed.color.setHSL((t * 0.6) % 1, 1, 0.55).multiplyScalar(2.2);
    else this.pusherLed.color.setRGB(0.3, 1.6 + 0.4 * Math.sin(t * 2), 2.4);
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

export { PUSHER_TOP };
