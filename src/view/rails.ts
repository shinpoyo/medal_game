// 左右のレール：メダルを立てたまま転がす、光る腕。ねらいに合わせて向きが変わる。
// 形の計算は物理と同じもの（core/arm.ts）を使うので、メダルはいつもレールの上にのって見える。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { armPoint, armTarget, type Side } from '../core/arm.ts';
import { ARM, COIN, FIELD, PUSHER_TOP } from '../core/config.ts';
import { glowTexture, railTexture, ringTexture } from './textures.ts';

interface Arm {
  side: Side;
  group: THREE.Group;
  stripMat: THREE.MeshBasicMaterial;
  stripTex: THREE.Texture;
  tipMat: THREE.MeshBasicMaterial;
  bandMat: THREE.MeshBasicMaterial;
  line: THREE.Mesh;
  lineMat: THREE.MeshBasicMaterial;
  /** 撃った直後の光 */
  heat: number;
}

export class Rails {
  readonly root = new THREE.Group();
  private arms: Arm[] = [];
  private marker: THREE.Mesh;
  private markerMat: THREE.MeshBasicMaterial;
  private aimX = 0;
  /** ねらいの印が、上段の上にあるか（0〜1） */
  private deck = 0;
  private tmp = new THREE.Color();
  private p = { x: 0, y: 0, z: 0 };

  constructor() {
    const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe8ff, metalness: 1, roughness: 0.16 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x232a5c, metalness: 0.85, roughness: 0.3 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc766, metalness: 1, roughness: 0.22 });
    const len = ARM.len;
    const gap = COIN.hh + 0.17; // まん中から棒までの幅

    // 動かない形は1つにまとめる（棒2本と、U の字の支え）
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const rod = new THREE.CylinderGeometry(0.075, 0.075, len + 0.3, 10);
      rod.rotateX(Math.PI / 2);
      rod.translate(s * gap, 0.62, -(len - 0.3) / 2);
      parts.push(rod);
      const low = new THREE.CylinderGeometry(0.055, 0.055, len + 0.3, 8);
      low.rotateX(Math.PI / 2);
      low.translate(s * (gap - 0.04), -0.02, -(len - 0.3) / 2);
      parts.push(low);
    }
    for (let s = 1.6; s < len; s += 2.05) {
      const base = new THREE.BoxGeometry(gap * 2 + 0.16, 0.07, 0.13);
      base.translate(0, -0.12, -s);
      parts.push(base);
      for (const k of [-1, 1]) {
        const post = new THREE.BoxGeometry(0.07, 0.78, 0.13);
        post.translate(k * (gap + 0.05), 0.24, -s);
        parts.push(post);
      }
    }
    const frame = mergeGeometries(parts)!;
    for (const g of parts) g.dispose();
    const tipGeo = new THREE.TorusGeometry(gap + 0.02, 0.085, 8, 20, Math.PI);
    tipGeo.rotateZ(Math.PI); // U の字
    tipGeo.translate(0, 0.32, -len);

    for (const side of [-1, 1] as const) {
      const group = new THREE.Group();
      group.position.set(side * ARM.pivotX, ARM.pivotY, ARM.pivotZ);
      group.rotation.order = 'YXZ';
      group.rotation.x = -ARM.slope;
      const body = new THREE.Mesh(frame, chrome);
      body.castShadow = true;
      group.add(body);
      // 底の光の帯
      const stripTex = railTexture();
      stripTex.repeat.set(1, 5);
      const stripMat = new THREE.MeshBasicMaterial({ map: stripTex, color: new THREE.Color(0.4, 1.8, 2.8) });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(gap * 2 - 0.1, 0.05, len), stripMat);
      strip.position.set(0, -0.06, -len / 2);
      group.add(strip);
      const tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 3) });
      group.add(new THREE.Mesh(tipGeo, tipMat));
      this.root.add(group);

      // 付け根：メダルを送り出す筒
      const base = new THREE.Group();
      base.position.set(side * (FIELD.halfW + 0.55), ARM.pivotY + 0.25, ARM.pivotZ + 0.35);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 2.5, 28), dark);
      drum.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1.3, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), chrome);
      cap.scale.y = 0.5;
      cap.position.y = 1.25;
      const trim = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.1, 10, 36), gold);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = 1.2;
      const bandMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.8, 2.8) });
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.43, 0.09, 8, 36), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = -0.3;
      base.add(drum, cap, trim, band);
      this.root.add(base);

      // 床の照準の線
      const lineMat = new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color: new THREE.Color(0.4, 1.6, 2.4),
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lineMat);
      line.rotation.order = 'YXZ';
      line.rotation.x = -Math.PI / 2;
      this.root.add(line);

      this.arms.push({ side, group, stripMat, stripTex, tipMat, bandMat, line, lineMat, heat: 0 });
    }

    // ねらいの印（プッシャーの正面の床の上。上段に乗るときは、上段の上）
    this.markerMat = new THREE.MeshBasicMaterial({
      map: ringTexture(),
      color: new THREE.Color(0.4, 1.8, 2.8),
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.marker = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), this.markerMat);
    this.marker.rotation.x = -Math.PI / 2;
    this.root.add(this.marker);
  }

  /** 1枚送り出した */
  fire(side: Side) {
    this.arms[side < 0 ? 0 : 1].heat = 1;
  }

  /**
   * yawL・yawR：レールの向き（物理の結果）／ aim：ねらう x（cm）／ front：プッシャーの正面の位置
   * deck：いま撃つと上段に乗るか（0〜1）
   */
  update(dt: number, t: number, yawL: number, yawR: number, aim: number, front: number, deck: number, firing: boolean, rainbow: boolean) {
    this.aimX += (aim - this.aimX) * Math.min(1, dt * 22);
    const onTarget = Math.max(0, 1 - Math.abs(this.aimX) / 1.4);
    this.deck += ((deck > 0.5 ? 1 : 0) - this.deck) * Math.min(1, dt * 12);
    for (const a of this.arms) {
      const yaw = a.side < 0 ? yawL : yawR;
      a.group.rotation.y = a.side * yaw;
      a.heat = Math.max(0, a.heat - dt * 3.2);
      a.stripTex.offset.y -= dt * (firing ? 2.6 : 0.9);
      const c = this.tmp;
      if (rainbow) c.setHSL((t * 0.5 + (a.side > 0 ? 0.5 : 0)) % 1, 1, 0.55).multiplyScalar(1.8);
      else c.setRGB(0.3, 1.1 + 0.2 * Math.sin(t * 3), 1.9);
      c.multiplyScalar((firing ? 1.15 : 0.8) + a.heat * 0.5);
      a.stripMat.color.copy(c);
      a.tipMat.color.copy(c).multiplyScalar(1.25 + a.heat * 0.9);
      a.bandMat.color.copy(c).multiplyScalar(1 + a.heat * 0.8);

      // 照準の線：先の真下から、正面のねらった場所まで
      const p = armPoint(a.side, yaw, ARM.len, 0, this.p);
      const x1 = armTarget(a.side, this.aimX);
      const z1 = front + 0.4;
      const dx = x1 - p.x;
      const dz = z1 - p.z;
      const L = Math.hypot(dx, dz);
      a.line.position.set(p.x + dx / 2, 0.05, p.z + dz / 2);
      a.line.rotation.y = Math.atan2(-dx, -dz);
      a.line.scale.set(0.75, Math.max(0.1, L * 1.25), 1);
      const active = a.side * this.aimX >= -ARM.both;
      const want = active ? (firing ? 0.4 : 0.22) * (1 - this.deck) : 0;
      a.lineMat.opacity += (want - a.lineMat.opacity) * Math.min(1, dt * 8);
      a.lineMat.color.copy(c);
    }
    const s = 1 + 0.08 * Math.sin(t * 6);
    const up = this.deck > 0.5;
    if (up) this.marker.position.set(this.aimX, PUSHER_TOP + 1.3, ARM.aimZ + 0.8);
    else this.marker.position.set(this.aimX, 0.06, front + 1.5);
    this.marker.scale.set(s, s, 1);
    // 上段に乗るときは金色、穴をねらっているときは紫
    if (up) this.markerMat.color.setRGB(2.8, 1.8, 0.4);
    else this.markerMat.color.setRGB(0.4 + onTarget * 1.6, 1.8 - onTarget * 0.6, 2.8);
    // 床と上段の間を移るときは、いったん消える
    this.markerMat.opacity = (firing ? 0.75 : 0.5) * Math.abs(this.deck * 2 - 1);
  }
}
