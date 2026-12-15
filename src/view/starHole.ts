// スターホール：プッシャーの正面のまん中にあいた、光の輪つきの丸い穴。
// 「入るか入らないか」と「入ったこと」がひと目で分かるように、
// メダルが近づくと輪が明るくなり、入ると保留の色ではじけて、輪が広がる。
import * as THREE from 'three';
import { HOLE, PUSHER } from '../core/config.ts';
import { glowTexture, labelTexture, laneTexture, ringTexture, swirlTexture, tunnelTexture } from './textures.ts';

const N_LED = 28;
/** 片側の矢印の数 */
const N_ARROW = 5;
/** 穴の中心（プッシャーの中心からの位置） */
const CY = HOLE.cy - PUSHER.gapBelow - PUSHER.h / 2;
const FACE = PUSHER.depth / 2;
const FLOOR = -PUSHER.h / 2 - PUSHER.gapBelow;
const RING_R = HOLE.r + 0.15;

interface Shock {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  size: number;
}

const VIOLET = new THREE.Color(1.15, 0.5, 2.6);
const WHITE = new THREE.Color(1.8, 1.8, 2);
/** メダルが近づいたとき */
const HOT = new THREE.Color(0.35, 1.7, 2.3);

export class StarHole {
  readonly root = new THREE.Group();
  private leds: THREE.InstancedMesh;
  private arrows: THREE.InstancedMesh;
  private ringMat: THREE.MeshStandardMaterial;
  private tunnelMat: THREE.MeshBasicMaterial;
  private tunnelTex: THREE.Texture;
  private swirl: THREE.Mesh;
  private swirlMat: THREE.MeshBasicMaterial;
  private haloMat: THREE.MeshBasicMaterial;
  private laneMat: THREE.MeshBasicMaterial;
  private laneTex: THREE.Texture;
  private labelMats: THREE.MeshBasicMaterial[] = [];
  private light: THREE.PointLight;
  private shocks: Shock[] = [];
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();
  /** 入った直後の光の強さ（1.6 → 0） */
  private energy = 0;
  private color = VIOLET.clone();
  /** 近づいているメダルの、どきどき（0〜1） */
  private tension = 0;
  private nearT = 0;
  private arrowT = 0;

  constructor() {
    const add = (o: THREE.Object3D) => this.root.add(o);

    // 穴の中：奥へ流れる光の輪と、底のうずまき
    this.tunnelTex = tunnelTexture();
    this.tunnelMat = new THREE.MeshBasicMaterial({ map: this.tunnelTex, side: THREE.BackSide, color: new THREE.Color(0.9, 0.7, 1.6) });
    const tube = new THREE.CylinderGeometry(HOLE.r, HOLE.r * 0.94, HOLE.depth, 48, 1, true);
    tube.rotateX(Math.PI / 2);
    const tunnel = new THREE.Mesh(tube, this.tunnelMat);
    tunnel.position.set(0, CY, FACE - HOLE.depth / 2);
    add(tunnel);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(HOLE.r, 40), new THREE.MeshBasicMaterial({ color: 0x0c0424 }));
    bottom.position.set(0, CY, FACE - HOLE.depth + 0.02);
    add(bottom);
    this.swirlMat = new THREE.MeshBasicMaterial({
      map: swirlTexture(256, 5),
      color: new THREE.Color(1.6, 1.0, 3.0),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.swirl = new THREE.Mesh(new THREE.CircleGeometry(HOLE.r * 0.98, 40), this.swirlMat);
    this.swirl.position.set(0, CY, FACE - HOLE.depth + 0.06);
    add(this.swirl);

    // 輪
    this.ringMat = new THREE.MeshStandardMaterial({
      color: 0xb9a6ff,
      metalness: 0.9,
      roughness: 0.2,
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 1,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(RING_R, 0.19, 14, 72), this.ringMat);
    ring.position.set(0, CY, FACE + 0.05);
    ring.castShadow = true;
    add(ring);
    this.leds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), N_LED);
    const m = new THREE.Matrix4();
    for (let i = 0; i < N_LED; i++) {
      const a = (i / N_LED) * Math.PI * 2;
      m.makeTranslation(Math.sin(a) * RING_R, CY + Math.cos(a) * RING_R, FACE + 0.24);
      this.leds.setMatrixAt(i, m);
      this.leds.setColorAt(i, VIOLET);
    }
    this.leds.frustumCulled = false;
    add(this.leds);

    // 輪のまわりの光
    this.haloMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: VIOLET.clone(),
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(HOLE.r * 6, HOLE.r * 5), this.haloMat);
    halo.position.set(0, CY, FACE + 0.12);
    halo.renderOrder = 3;
    add(halo);

    // 穴へ向かう矢印（左右から）
    const s = new THREE.Shape();
    const aw = 0.42;
    const ah = 0.78;
    const th = 0.36;
    s.moveTo(-aw, ah);
    s.lineTo(-aw + th, ah);
    s.lineTo(aw, 0);
    s.lineTo(-aw + th, -ah);
    s.lineTo(-aw, -ah);
    s.lineTo(aw - th, 0);
    s.closePath();
    this.arrows = new THREE.InstancedMesh(
      new THREE.ShapeGeometry(s),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
      N_ARROW * 2,
    );
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < N_ARROW; i++) {
        const x = 3.05 + i * 0.92;
        // 左側は右向き、右側は左向き
        q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), side === 0 ? 0 : Math.PI);
        m.compose(new THREE.Vector3(side === 0 ? -x : x, CY, FACE + 0.03), q, one);
        this.arrows.setMatrixAt(side * N_ARROW + i, m);
        this.arrows.setColorAt(side * N_ARROW + i, VIOLET);
      }
    }
    this.arrows.frustumCulled = false;
    add(this.arrows);

    // 左右の文字
    for (const [text, x] of [
      ['STAR', -9.55],
      ['HOLE', 9.55],
    ] as const) {
      const mat = new THREE.MeshBasicMaterial({
        map: labelTexture(text, '#ffffff', '#b48bff', 384, 128),
        transparent: true,
        depthWrite: false,
      });
      this.labelMats.push(mat);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 1.43), mat);
      label.position.set(x, CY, FACE + 0.04);
      add(label);
    }

    // ふちの手前の小さな坂
    const sill = HOLE.cy - HOLE.a;
    const w = HOLE.tongueW;
    const ramp = new THREE.BufferGeometry();
    const y0 = FLOOR + 0.02;
    const y1 = FLOOR + sill;
    const z0 = FACE + HOLE.tongue;
    ramp.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          ...[-w, y0, z0, w, y0, z0, w, y1, FACE, -w, y0, z0, w, y1, FACE, -w, y1, FACE], // 坂
          ...[-w, y0, z0, -w, y1, FACE, -w, y0, FACE, w, y0, z0, w, y0, FACE, w, y1, FACE], // 横
        ],
        3,
      ),
    );
    ramp.computeVertexNormals();
    const rampMesh = new THREE.Mesh(
      ramp,
      new THREE.MeshStandardMaterial({ color: 0xcbbcff, metalness: 0.95, roughness: 0.22, emissive: 0x4a22d0, emissiveIntensity: 0.7, side: THREE.DoubleSide }),
    );
    rampMesh.receiveShadow = true;
    add(rampMesh);

    // 床の光の道
    this.laneTex = laneTexture();
    this.laneTex.repeat.set(1, 1.5);
    this.laneMat = new THREE.MeshBasicMaterial({
      map: this.laneTex,
      color: VIOLET.clone(),
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const laneLen = 5.4;
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, laneLen), this.laneMat);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(0, FLOOR + 0.03, FACE + HOLE.tongue + 0.1 + laneLen / 2);
    add(lane);

    this.light = new THREE.PointLight(0xb08cff, 60, 16, 2);
    this.light.position.set(0, CY + 0.3, FACE + 1.6);
    add(this.light);

    const ringTex = ringTexture();
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: ringTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      mesh.position.set(0, CY, FACE + 0.35 + i * 0.03);
      mesh.visible = false;
      mesh.renderOrder = 5;
      add(mesh);
      this.shocks.push({ mesh, mat, t: 9, dur: 1, size: 1 });
    }
  }

  /** 低画質では、穴の明かり（点光源）を消して軽くする */
  setLight(on: boolean) {
    this.light.visible = on;
  }

  private shock(color: THREE.Color, size: number, dur: number, delay: number) {
    let s = this.shocks[0];
    for (const k of this.shocks) if (k.t - k.dur > s.t - s.dur) s = k;
    s.t = -delay;
    s.dur = dur;
    s.size = size;
    s.mat.color.copy(color);
  }

  /** 入った（color は保留の色。strong は赤より上の、アツい色） */
  enter(color: THREE.Color, strong: boolean) {
    this.energy = strong ? 2 : 1.6;
    this.color.copy(color);
    this.shock(color, strong ? 8.5 : 6.2, 0.5, 0);
    this.shock(this.tmp.copy(color).lerp(WHITE, 0.5), strong ? 6 : 4.4, 0.42, 0.09);
    if (strong) this.shock(color, 11, 0.7, 0.18);
  }

  /** おしかった */
  near() {
    this.nearT = 1;
  }

  /**
   * near は、いま転がってきたメダルのうち穴に一番近いものの距離（なければ 99）。
   * chance は、いま撃つと入りやすいか（0〜1）。そのときだけ矢印が穴へ向かって流れる
   */
  update(dt: number, t: number, near: number, full: boolean, chance: number) {
    this.energy = Math.max(0, this.energy - dt * 1.5);
    this.nearT = Math.max(0, this.nearT - dt * 2.4);
    const want = near > 7 ? 0 : 1 - Math.max(0, near - 1.2) / 5.8;
    this.tension += (want - this.tension) * Math.min(1, dt * (want > this.tension ? 22 : 5));
    const e = Math.min(1, this.energy);
    const k = this.tension;

    // 輪の色：ふだんは紫 → 近づくと白く → 入ったら保留の色
    const breathe = 0.5 + 0.5 * Math.sin(t * 2.6);
    const col = this.tmp.copy(VIOLET).multiplyScalar((full ? 0.35 : 0.55) + 0.12 * breathe);
    col.lerp(HOT, k * 0.85);
    if (this.nearT > 0) col.lerp(this.tmp2.setRGB(2.6, 0.9, 0.2), this.nearT * (0.5 + 0.5 * Math.sin(t * 50)));
    if (e > 0) col.lerp(this.tmp2.copy(this.color).multiplyScalar(1.1 + 0.5 * Math.sin(t * 34)), Math.min(1, e * 1.4));
    this.ringMat.emissive.copy(col);
    this.haloMat.color.copy(col);
    this.haloMat.opacity = 0.07 + 0.02 * breathe + k * 0.08 + e * 0.1;
    this.light.color.copy(col);
    // 入った瞬間だけ強く（まわりのメダルが白く飛ばないくらい）
    this.light.intensity = 7 + k * 10 + e * 13;

    this.tunnelTex.offset.y -= dt * (0.35 + k * 1.2 + e * 3.5);
    this.tunnelMat.color.setRGB(0.75, 0.55, 1.5).lerp(this.color, e * 0.75);
    this.swirl.rotation.z -= dt * (1.6 + k * 3 + e * 12);
    this.swirlMat.color.copy(col).multiplyScalar(0.8 + e * 0.3);

    this.laneTex.offset.y -= dt * (0.5 + k * 0.8);
    this.laneMat.color.copy(col);
    this.laneMat.opacity = (full ? 0.12 : 0.2) + 0.14 * chance + 0.25 * k + e * 0.3;

    for (let i = 0; i < N_LED; i++) {
      const u = i / N_LED;
      const c = this.tmp2;
      if (e > 0.05) {
        const w = Math.max(0, Math.sin(u * Math.PI * 4 - t * 30));
        c.copy(this.color).multiplyScalar(0.7 + w * 1.6);
      } else if (full) {
        c.setRGB(0.5, 0.35, 0.8);
      } else {
        const w = Math.max(0, Math.sin(u * Math.PI * 4 - t * (4 + k * 14)));
        c.setRGB((0.5 + w * 1.4) * (1 - k * 0.6), 0.35 + w * 1.4 + k * 0.5, 1.0 + w * 1.2);
      }
      this.leds.setColorAt(i, c);
    }
    this.leds.instanceColor!.needsUpdate = true;

    // 矢印：入りやすいときに、外から穴へ光が走る（「いまだ！」の合図）
    this.arrowT += dt * (2 + chance * 9);
    const dim = 0.3 + 0.9 * chance;
    for (let i = 0; i < N_ARROW; i++) {
      const w = Math.max(0, Math.sin((i / N_ARROW) * Math.PI * 2 + this.arrowT));
      const c = this.tmp2;
      if (e > 0.05) c.copy(this.color).multiplyScalar(0.5 + e);
      else c.setRGB(0.12 + w * 0.5, 0.22 + w * 1.1, 0.5 + w * 1.6).multiplyScalar((full ? 0.5 : 1) * dim);
      this.arrows.setColorAt(i, c);
      this.arrows.setColorAt(N_ARROW + i, c);
    }
    this.arrows.instanceColor!.needsUpdate = true;
    for (const l of this.labelMats) l.color.setScalar((full ? 0.7 : 1.05) + 0.12 * Math.sin(t * 3) + e * 0.9);

    for (const s of this.shocks) {
      if (s.t > s.dur) {
        s.mesh.visible = false;
        continue;
      }
      s.t += dt;
      const u = s.t / s.dur;
      if (u < 0) continue;
      s.mesh.visible = u < 1;
      const r = HOLE.r + (s.size - HOLE.r) * (1 - (1 - u) * (1 - u));
      s.mesh.scale.set(r, r, 1);
      s.mat.opacity = 0.75 * Math.max(0, 1 - u) ** 1.3;
    }
  }
}
