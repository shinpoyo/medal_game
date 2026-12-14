// ボールの登場：台の上の空中に光の輪が開き、光の柱で落ちる場所を照らしてから、ボールが落ちてくる。
// 落ちたところには衝撃波の輪が広がる。
import * as THREE from 'three';
import { BALL_DROP } from '../core/config.ts';
import { beamTexture, ringTexture, swirlTexture } from './textures.ts';

interface Shock {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
}

export class BallPortal {
  readonly root = new THREE.Group();
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private swirl: THREE.Mesh;
  private swirlMat: THREE.MeshBasicMaterial;
  private beam: THREE.Mesh;
  private beamMat: THREE.MeshBasicMaterial;
  private group = new THREE.Group();
  private shocks: Shock[] = [];
  private ringTex = ringTexture();
  private t = -1;
  private delay = 1.5;
  private strong = true;
  private landed = false;
  /** ボールが出てくる瞬間 / 床に落ちた瞬間 */
  onEmerge: (x: number, y: number, z: number) => void = () => {};
  onLand: (x: number, z: number) => void = () => {};

  constructor() {
    this.ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.2, 2.8), transparent: true, opacity: 1 });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.18, 10, 64), this.ringMat);
    this.ring.rotation.x = Math.PI / 2;
    this.swirlMat = new THREE.MeshBasicMaterial({
      map: swirlTexture(),
      color: new THREE.Color(1.4, 1.2, 2.6),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.swirl = new THREE.Mesh(new THREE.CircleGeometry(2.55, 48), this.swirlMat);
    this.swirl.rotation.x = -Math.PI / 2;
    const beamH = BALL_DROP.y + 0.2;
    this.beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(),
      color: new THREE.Color(0.9, 1.6, 2.4),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, beamH, 32, 1, true), this.beamMat);
    this.beam.position.y = -beamH / 2;
    this.group.add(this.ring, this.swirl, this.beam);
    this.group.visible = false;
    this.root.add(this.group);
  }

  get active(): boolean {
    return this.t >= 0;
  }

  /** 開く。delay 秒後にボールが出てくる。strong は新しいボール（派手に） */
  open(x: number, z: number, delay: number, strong: boolean) {
    this.t = 0;
    this.delay = Math.max(0.3, delay);
    this.strong = strong;
    this.landed = false;
    this.group.position.set(x, BALL_DROP.y + 0.4, z);
    this.group.visible = true;
    if (strong) this.swirlMat.color.setRGB(2.4, 1.3, 2.2);
    else this.swirlMat.color.setRGB(1.2, 1.5, 2.6);
  }

  /** 床に落ちたところに衝撃波 */
  shock(x: number, z: number, scale = 1) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.ringTex,
      color: new THREE.Color(2.2, 1.8, 1.0),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 1.2, z);
    mesh.userData.scale = scale;
    this.root.add(mesh);
    this.shocks.push({ mesh, mat, t: 0 });
  }

  update(dt: number, time: number) {
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const s = this.shocks[i];
      s.t += dt;
      const u = s.t / 0.8;
      const k = (1 + u * 7) * (s.mesh.userData.scale as number);
      s.mesh.scale.set(k, k, 1);
      s.mat.opacity = Math.max(0, 1 - u);
      if (u >= 1) {
        this.root.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        this.shocks.splice(i, 1);
      }
    }
    if (this.t < 0) return;
    this.t += dt;
    const t = this.t;
    const d = this.delay;
    // 輪：開く → 回る → ボールが出たら閉じる
    let open: number;
    if (t < 0.45) {
      const u = t / 0.45;
      open = 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2); // easeOutBack
    } else if (t < d + 0.15) {
      open = 1 + 0.05 * Math.sin(time * 9);
    } else {
      open = Math.max(0, 1 - (t - d - 0.15) / 0.4);
    }
    const s = Math.max(0.001, open);
    this.ring.scale.set(s, s, s);
    this.swirl.scale.set(s, s, s);
    const charge = Math.min(1, t / d);
    this.swirl.rotation.z -= dt * (2 + charge * 14);
    this.swirlMat.opacity = Math.min(1, t * 3) * (0.55 + 0.45 * charge) * (t > d ? open : 1);
    const flash = t > d && t < d + 0.25 ? 1 - (t - d) / 0.25 : 0;
    const base = this.strong ? 1 : 0.7;
    this.ringMat.opacity = Math.min(1, t * 4);
    this.ring.rotation.z += dt * 3;
    const glow = (0.8 + 0.4 * Math.sin(time * 20) * charge + flash * 2) * base;
    if (this.strong) this.ringMat.color.setRGB(2.6 * glow, 1.9 * glow, 0.7 * glow);
    else this.ringMat.color.setRGB(1.2 * glow, 2.2 * glow, 2.8 * glow);
    // 光の柱：落ちる場所を照らす
    const beamOn = t < d ? Math.min(1, t * 2) : Math.max(0, 1 - (t - d) / 0.6);
    this.beamMat.opacity = beamOn * (0.28 + 0.12 * Math.sin(time * 7)) * base;
    this.beam.scale.set(0.6 + 0.4 * beamOn, 1, 0.6 + 0.4 * beamOn);
    if (t >= d && t - dt < d) this.onEmerge(this.group.position.x, BALL_DROP.y, this.group.position.z);
    // 出てきてから床（メダルの上）に落ちるまで、およそ 0.17 秒
    if (!this.landed && t >= d + 0.17) {
      this.landed = true;
      this.onLand(this.group.position.x, this.group.position.z);
    }
    if (t > d + 1.6) {
      this.t = -1;
      this.group.visible = false;
    }
  }
}
