// 光の粒（獲得のきらめき、紙吹雪、星）。1回の描画でまとめて描く。
import * as THREE from 'three';
import { sparkleTexture } from './textures.ts';

const MAX = 1800;

export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private baseSize = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private spin = new Float32Array(MAX);
  private next = 0;
  private alive = 0;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  budget = 1;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, MAX);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: sparkleTexture() }, uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uScale;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          if (vAlpha <= 0.0) discard;
          gl_FragColor = vec4(vColor * t.rgb * vAlpha, t.a * vAlpha);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
  }

  setViewport(heightPx: number, fovDeg: number) {
    this.mat.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, size: number, life: number, grav: number) {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = c.r;
    this.col[i * 3 + 1] = c.g;
    this.col[i * 3 + 2] = c.b;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = grav;
    this.spin[i] = Math.random() * 6.28;
  }

  /** 手前に落ちたメダルのきらめき */
  winSparkle(x: number, silver: boolean) {
    const c = silver ? new THREE.Color(1.6, 1.8, 2.4) : new THREE.Color(2.4, 1.7, 0.6);
    const n = Math.round(7 * this.budget);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 6 + Math.random() * 10;
      this.spawn(x + (Math.random() - 0.5) * 1.5, 0.3, 10.2, Math.cos(a) * sp * 0.5, 8 + Math.random() * 14, Math.sin(a) * sp * 0.3 + 3, c, 1.1 + Math.random() * 1.2, 0.5 + Math.random() * 0.4, -40);
    }
  }

  /** 転がっているメダルの尾：通ったあとに、細かい光を残す */
  rollTrail(x: number, y: number, z: number, color: THREE.Color) {
    if (this.budget < 0.6 && Math.random() < 0.5) return;
    this.spawn(x, y, z, 0, 0, 0, color, 2.1, 0.24, 0);
    if (Math.random() < 0.5) {
      this.spawn(x, y - 0.9, z, (Math.random() - 0.5) * 5, 2 + Math.random() * 4, (Math.random() - 0.5) * 5, color, 0.7, 0.35, -20);
    }
  }

  /** STAR HOLE に入ったとき：正面の穴から、光が輪になって手前へはじける */
  holeBurst(x: number, y: number, z: number, color: THREE.Color, strong: boolean) {
    // 輪：穴のふちから、正面の面にそって広がる
    const n = Math.round((strong ? 36 : 22) * this.budget);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = (strong ? 19 : 15) + Math.random() * 4;
      const c = Math.cos(a);
      const s = Math.sin(a);
      this.spawn(x + c * 1.9, y + s * 1.9, z, c * sp, s * sp + 2, 3 + Math.random() * 4, color, 1.1, 0.5, -4);
    }
    // 手前へ吹き出す光
    const m = Math.round((strong ? 26 : 12) * this.budget);
    for (let i = 0; i < m; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.2;
      const sp = 5 + Math.random() * (strong ? 16 : 10);
      this.spawn(x + Math.cos(a) * r, y + Math.sin(a) * r, z - 0.3, Math.cos(a) * 5, 8 + Math.random() * 8, sp, color, 1.0 + Math.random() * 0.9, 0.5 + Math.random() * 0.5, -26);
    }
  }

  /** ボールの門：まわりから光が吸い込まれる */
  converge(x: number, y: number, z: number, n: number, color: THREE.Color, radius = 7) {
    const cnt = Math.round(n * this.budget);
    for (let i = 0; i < cnt; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.7 + Math.random() * 0.5);
      const life = 0.45 + Math.random() * 0.25;
      const ox = Math.cos(a) * r;
      const oz = Math.sin(a) * r * 0.6;
      const oy = (Math.random() - 0.3) * 4;
      // 抵抗ぶんを見込んで、ちょうど中心で消える速さにする
      const k = 1.25 / life;
      this.spawn(x + ox, y + oy, z + oz, -ox * k, -oy * k, -oz * k, color, 1.1 + Math.random() * 0.8, life, 0);
    }
  }

  /** 動いているものの後ろに残す光の尾（毎フレーム少しずつ置く） */
  trail(x: number, y: number, z: number, color: THREE.Color) {
    if (this.budget < 0.6 && Math.random() < 0.5) return;
    this.spawn(x, y, z, 0, 0, 0, color, 3.4, 0.32, 0);
    this.spawn(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6, 0, -2, 0, color, 1.5, 0.6, -6);
  }

  /** 流れ星（光の尾を引いて落ちる） */
  streak(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color) {
    const n = Math.round(7 * this.budget);
    for (let i = 0; i < n; i++) {
      const back = i * 0.018;
      this.spawn(x - vx * back, y - vy * back, z - vz * back, vx, vy, vz, color, 1.9 - i * 0.2, 0.55 - i * 0.04, -30);
    }
  }

  /** 大当たりの紙吹雪（台の上から降る） */
  confetti(n: number) {
    const cnt = Math.round(n * this.budget);
    for (let i = 0; i < cnt; i++) {
      const c = new THREE.Color().setHSL(Math.random(), 1, 0.6).multiplyScalar(2);
      this.spawn((Math.random() - 0.5) * 30, 24 + Math.random() * 10, -8 + Math.random() * 20, (Math.random() - 0.5) * 6, -4 - Math.random() * 8, (Math.random() - 0.5) * 4, c, 1.0 + Math.random() * 1.2, 2.2 + Math.random() * 1.5, -6);
    }
  }

  /** 星が舞い上がる（レベルアップ・フィーバー） */
  starRise(n: number, color: THREE.Color) {
    const cnt = Math.round(n * this.budget);
    for (let i = 0; i < cnt; i++) {
      this.spawn((Math.random() - 0.5) * 24, -1, -10 + Math.random() * 20, (Math.random() - 0.5) * 2, 10 + Math.random() * 14, (Math.random() - 0.5) * 2, color, 1.2 + Math.random(), 1.4 + Math.random(), 2);
    }
  }

  /** 一点から飛び散る */
  burst(x: number, y: number, z: number, n: number, color: THREE.Color, speed = 12) {
    const cnt = Math.round(n * this.budget);
    for (let i = 0; i < cnt; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const sp = speed * (0.5 + Math.random() * 0.7);
      this.spawn(x, y, z, r * Math.cos(a) * sp, u * sp + 4, r * Math.sin(a) * sp, color, 1.2 + Math.random(), 0.7 + Math.random() * 0.5, -20);
    }
  }

  update(dt: number) {
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) {
          this.alpha[i] = 0;
          this.size[i] = 0;
        }
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] += this.grav[i] * dt;
      const drag = Math.exp(-dt * 1.2);
      this.vel[k] *= drag;
      this.vel[k + 1] *= drag;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const u = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = Math.min(1, u * 2.5) * (0.75 + 0.25 * Math.sin(this.spin[i] + this.life[i] * 25));
      this.size[i] = this.baseSize[i] * (0.6 + 0.4 * u);
    }
    if (alive > 0 || this.alive > 0) {
      const a = this.geo.attributes;
      a.position.needsUpdate = true;
      a.color.needsUpdate = true;
      a.size.needsUpdate = true;
      a.alpha.needsUpdate = true;
    }
    this.alive = alive;
  }
}
