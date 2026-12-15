// 穴に入ったメダルが「星」になって、液晶の保留ランプまで飛んでいく演出。
// 「入った → 星が飛ぶ → 保留がともる → スロットが回る」のつながりを、目で追えるようにする。
import * as THREE from 'three';
import { glowTexture } from './textures.ts';

const MAX = 8;
const TRAIL_DT = 1 / 90;
/** 光の尾を置く間かく。ゆっくり飛びはじめるところで、重なって白く飛ばないように */
const TRAIL_GAP = 0.6;

interface Flight {
  group: THREE.Group;
  star: THREE.Mesh;
  starMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  on: boolean;
  t: number;
  dur: number;
  acc: number;
  size: number;
  from: THREE.Vector3;
  /** 最後に尾を置いたところ */
  mark: THREE.Vector3;
  mid: THREE.Vector3;
  to: THREE.Vector3;
  /** 行き先（飛んでいる間に動くことがある） */
  target: (out: THREE.Vector3) => THREE.Vector3;
  color: THREE.Color;
  done: (() => void) | null;
}

export class StarFlights {
  readonly root = new THREE.Group();
  private list: Flight[] = [];
  private next = 0;
  private p = new THREE.Vector3();

  constructor() {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 0.95 : 0.42;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const geo = new THREE.ShapeGeometry(shape);
    const glowGeo = new THREE.PlaneGeometry(5, 5);
    const glow = glowTexture();
    for (let i = 0; i < MAX; i++) {
      const group = new THREE.Group();
      const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true });
      const star = new THREE.Mesh(geo, starMat);
      star.renderOrder = 12;
      const glowMat = new THREE.MeshBasicMaterial({
        map: glow,
        color: 0xffffff,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const g = new THREE.Mesh(glowGeo, glowMat);
      g.renderOrder = 11;
      group.add(g, star);
      group.visible = false;
      this.root.add(group);
      this.list.push({
        group,
        star,
        starMat,
        glowMat,
        on: false,
        t: 0,
        dur: 0.5,
        acc: 0,
        size: 1,
        from: new THREE.Vector3(),
        mark: new THREE.Vector3(),
        mid: new THREE.Vector3(),
        to: new THREE.Vector3(),
        target: (out) => out,
        color: new THREE.Color(),
        done: null,
      });
    }
  }

  /** 星が飛んでいるところか */
  get busy(): boolean {
    return this.list.some((f) => f.on);
  }

  launch(
    from: THREE.Vector3,
    target: (out: THREE.Vector3) => THREE.Vector3,
    color: THREE.Color,
    dur: number,
    size: number,
    done: (() => void) | null = null,
  ) {
    const f = this.list[this.next];
    this.next = (this.next + 1) % MAX;
    if (f.on) f.done?.(); // あふれたら、前のをすぐ着いたことにする
    f.on = true;
    f.t = 0;
    f.dur = dur;
    f.acc = 0;
    f.size = size;
    f.from.copy(from);
    f.mark.copy(from);
    f.target = target;
    target(f.to);
    // いちど手前の上にふくらんでから、液晶へ
    f.mid.lerpVectors(from, f.to, 0.42);
    f.mid.y += 5;
    f.mid.z += 11;
    f.mid.x += (Math.random() - 0.5) * 5;
    f.color.copy(color);
    f.starMat.color.copy(color).lerp(new THREE.Color(2.6, 2.6, 2.6), 0.45);
    f.glowMat.color.copy(color);
    f.done = done;
    f.group.visible = true;
  }

  /** trail は、通ったところに光の尾を置く */
  update(dt: number, camera: THREE.Camera, trail: (x: number, y: number, z: number, c: THREE.Color) => void) {
    for (const f of this.list) {
      if (!f.on) continue;
      f.target(f.to);
      const t0 = f.t;
      f.t += dt;
      f.acc += dt;
      while (f.acc >= TRAIL_DT) {
        f.acc -= TRAIL_DT;
        const p = this.at(f, Math.min(f.dur, Math.max(t0, f.t - f.acc)));
        if (p.distanceTo(f.mark) < TRAIL_GAP) continue;
        f.mark.copy(p);
        trail(p.x, p.y, p.z, f.color);
      }
      if (f.t >= f.dur) {
        f.on = false;
        f.group.visible = false;
        f.done?.();
        f.done = null;
        continue;
      }
      const u = f.t / f.dur;
      f.group.position.copy(this.at(f, f.t));
      f.group.quaternion.copy(camera.quaternion);
      const s = f.size * (u < 0.25 ? 0.5 + u * 3.2 : 1.3 - (u - 0.25) * 0.75);
      f.group.scale.setScalar(s);
      f.star.rotation.z = -u * 7;
    }
  }

  private at(f: Flight, t: number): THREE.Vector3 {
    const x = Math.min(1, Math.max(0, t / f.dur));
    // はじめはふわっと、あとは吸い込まれるように速く
    const u = x * x * (1.9 - 0.9 * x);
    const a = (1 - u) * (1 - u);
    const b = 2 * u * (1 - u);
    const c = u * u;
    return this.p.set(
      f.from.x * a + f.mid.x * b + f.to.x * c,
      f.from.y * a + f.mid.y * b + f.to.y * c,
      f.from.z * a + f.mid.z * b + f.to.z * c,
    );
  }
}
