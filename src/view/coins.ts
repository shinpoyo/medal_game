// メダル（インスタンス描画）とボールを、物理のスナップショットどおりに置く。
import * as THREE from 'three';
import { BALL, COIN, LIMITS } from '../core/config.ts';
import { H, STRIDE } from '../physics/protocol.ts';
import { createCoinGeometry } from './coinGeometry.ts';
import { coinMaps } from './textures.ts';

const KIND_COLORS = [new THREE.Color(1.0, 0.74, 0.3), new THREE.Color(0.86, 0.9, 1.0)];

export class CoinView {
  readonly mesh: THREE.InstancedMesh;
  readonly balls: THREE.Group[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private ballSpin: number[] = [];

  constructor(scene: THREE.Scene, quality: 'high' | 'medium' | 'low') {
    const segs = quality === 'low' ? 24 : quality === 'medium' ? 32 : 40;
    const geo = createCoinGeometry(COIN.r, COIN.hh, segs);
    const maps = coinMaps(quality === 'low' ? 256 : 512);
    const face = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: maps.ao,
      normalMap: maps.normal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      metalness: 1,
      roughness: 0.3,
      envMapIntensity: 1.25,
    });
    const rim = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.24, envMapIntensity: 1.3 });
    this.mesh = new THREE.InstancedMesh(geo, [face, rim], LIMITS.maxCoins);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < LIMITS.maxCoins; i++) this.mesh.setColorAt(i, KIND_COLORS[0]);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    // ボール：虹色に光る星の玉
    const ballMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f0ff,
      metalness: 0.05,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      iridescence: 1,
      iridescenceIOR: 1.35,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 620,
      emissive: new THREE.Color(0.25, 0.12, 0.4),
      envMapIntensity: 1.6,
    });
    const starMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 0.6) });
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 0.9 : 0.38;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.2, bevelEnabled: false });
    starGeo.center();
    for (let i = 0; i < LIMITS.maxBalls + 1; i++) {
      const g = new THREE.Group();
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(BALL.r, 40, 28), ballMat);
      sphere.castShadow = true;
      sphere.receiveShadow = true;
      g.add(sphere);
      for (const sgn of [1, -1]) {
        const st = new THREE.Mesh(starGeo, starMat);
        st.position.z = sgn * (BALL.r - 0.02);
        st.scale.setScalar(0.9);
        g.add(st);
      }
      g.visible = false;
      scene.add(g);
      this.balls.push(g);
      this.ballSpin.push(0);
    }
  }

  update(snap: Float32Array) {
    const nCoins = snap[H.nCoins] | 0;
    const nBalls = snap[H.nBalls] | 0;
    const mesh = this.mesh;
    let k = H.size;
    for (let i = 0; i < nCoins; i++, k += STRIDE) {
      this.p.set(snap[k + 1], snap[k + 2], snap[k + 3]);
      this.q.set(snap[k + 4], snap[k + 5], snap[k + 6], snap[k + 7]);
      this.m.compose(this.p, this.q, this.s);
      mesh.setMatrixAt(i, this.m);
      mesh.setColorAt(i, KIND_COLORS[snap[k] | 0] ?? KIND_COLORS[0]);
    }
    mesh.count = nCoins;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    for (let b = 0; b < this.balls.length; b++) {
      const g = this.balls[b];
      if (b < nBalls) {
        g.visible = true;
        g.position.set(snap[k + 1], snap[k + 2], snap[k + 3]);
        g.quaternion.set(snap[k + 4], snap[k + 5], snap[k + 6], snap[k + 7]);
        k += STRIDE;
      } else {
        g.visible = false;
      }
    }
  }
}
