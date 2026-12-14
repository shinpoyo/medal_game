// ほしの役物：ふだんは看板の上にかくれている大きな星。アツいリーチのときに液晶の前へ落ちてきて、光りながら回る。
import * as THREE from 'three';
import { glowTexture } from './textures.ts';

type State = 'home' | 'drop' | 'show' | 'rise';

const DROP = 0.42;
const BOUNCE = 0.7;

export class Gimmick {
  readonly root = new THREE.Group();
  private star: THREE.Group;
  private glow: THREE.Mesh;
  private glowMat: THREE.MeshBasicMaterial;
  private coreMat: THREE.MeshBasicMaterial;
  private bodyMat: THREE.MeshStandardMaterial;
  private home: THREE.Vector3;
  private target: THREE.Vector3;
  private state: State = 'home';
  private t = 0;
  private showFor = 2;
  private spin = 0;
  /** 落ちてきて止まった瞬間に呼ぶ（揺れ・音・粒） */
  onLand: (pos: THREE.Vector3) => void = () => {};

  constructor(home: THREE.Vector3, target: THREE.Vector3, tilt: number) {
    this.home = home.clone();
    this.target = target.clone();
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 3.1 : 1.32;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.22, bevelSize: 0.2, bevelSegments: 3 });
    geo.center();
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffcf6a,
      metalness: 1,
      roughness: 0.2,
      emissive: new THREE.Color(0.6, 0.35, 0.05),
      emissiveIntensity: 0.4,
    });
    const body = new THREE.Mesh(geo, this.bodyMat);
    // まん中の宝石のような星
    const inner = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 1.45 : 0.62;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) inner.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else inner.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    this.coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.6, 2.2) });
    const core = new THREE.Mesh(new THREE.ShapeGeometry(inner), this.coreMat);
    core.position.z = 0.48;
    const coreBack = core.clone();
    coreBack.rotation.y = Math.PI;
    coreBack.position.z = -0.48;
    this.star = new THREE.Group();
    this.star.add(body, core, coreBack);
    this.glowMat = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: new THREE.Color(2, 1.4, 0.6),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), this.glowMat);
    this.glow.position.z = -0.8;
    this.root.add(this.glow, this.star);
    this.root.rotation.x = tilt;
    this.root.position.copy(this.home);
    this.root.visible = false;
  }

  get busy(): boolean {
    return this.state !== 'home';
  }

  /** 落とす。showFor 秒くらい液晶の前にいる */
  drop(showFor = 2.2) {
    this.state = 'drop';
    this.t = 0;
    this.showFor = showFor;
    this.root.visible = true;
  }

  /** 結果が出たら早めに戻す */
  lift() {
    if (this.state === 'show') {
      this.state = 'rise';
      this.t = 0;
    }
  }

  update(dt: number, time: number) {
    if (this.state === 'home') return;
    this.t += dt;
    const p = this.root.position;
    let glow = 0;
    if (this.state === 'drop') {
      const u = Math.min(1, this.t / DROP);
      p.lerpVectors(this.home, this.target, u * u);
      this.spin += dt * 10;
      glow = u * 0.6;
      if (u >= 1) {
        this.state = 'show';
        this.t = 0;
        this.onLand(this.target);
      }
    } else if (this.state === 'show') {
      // はずむ → 回る
      const b = this.t < BOUNCE ? Math.abs(Math.sin(this.t * 13)) * Math.exp(-this.t * 7) * 1.4 : 0;
      p.copy(this.target);
      p.y += b;
      this.spin += dt * (this.t < BOUNCE ? 3 : 7);
      glow = 1;
      if (this.t > this.showFor) {
        this.state = 'rise';
        this.t = 0;
      }
    } else {
      const u = Math.min(1, this.t / 0.75);
      const e = u * u * (3 - 2 * u);
      p.lerpVectors(this.target, this.home, e);
      this.spin += dt * 4;
      glow = 1 - u;
      if (u >= 1) {
        this.state = 'home';
        this.root.visible = false;
      }
    }
    this.star.rotation.y = this.spin;
    this.star.rotation.z = Math.sin(time * 2) * 0.08;
    const h = (time * 0.35) % 1;
    this.glowMat.color.setHSL(h, 1, 0.6).multiplyScalar(2.2);
    this.glowMat.opacity = glow * (0.75 + 0.25 * Math.sin(time * 12));
    this.coreMat.color.setHSL((h + 0.5) % 1, 1, 0.7).multiplyScalar(2.6);
    this.bodyMat.emissiveIntensity = 0.3 + glow * 0.9;
  }
}
