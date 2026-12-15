// レンダラー・カメラ・ポストエフェクト・環境光。画質の切り替えと、画面に合わせたカメラ合わせもここ。
import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';

export type QualityLevel = 'high' | 'medium' | 'low';

export interface ViewSpec {
  /** 見下ろす角度（ラジアン） */
  pitch: number;
  yaw: number;
  /** 縦の画角（度） */
  fov: number;
  /** 画面に入れたい点 */
  points: THREE.Vector3[];
  target: THREE.Vector3;
}

interface QualityPreset {
  maxDpr: number;
  msaa: number;
  shadow: number; // 0 = 影なし
  bloom: boolean;
  smaa: boolean;
}

const PRESETS: Record<QualityLevel, QualityPreset> = {
  high: { maxDpr: 2, msaa: 4, shadow: 2048, bloom: true, smaa: false },
  medium: { maxDpr: 1.5, msaa: 0, shadow: 1024, bloom: true, smaa: true },
  low: { maxDpr: 1, msaa: 0, shadow: 0, bloom: false, smaa: true },
};

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly keyLight: THREE.DirectionalLight;
  quality: QualityLevel = 'high';
  /** いまの解像度の倍率（自動調整で下がる） */
  dprScale = 1;
  width = 1;
  height = 1;
  /** HUD が隠す上下の高さ（px） */
  insetTop = 0;
  insetBottom = 0;

  private composer!: EffectComposer;
  private bloom!: BloomEffect;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private view: ViewSpec | null = null;
  private shake = 0;
  private shakeT = 0;
  readonly basePos = new THREE.Vector3();
  readonly baseTarget = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, quality: QualityLevel) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x04050d, 1);
    this.scene.background = new THREE.Color(0x04050d);
    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 400);

    this.keyLight = new THREE.DirectionalLight(0xfff1dd, 2.2);
    this.keyLight.position.set(9, 55, 30);
    this.keyLight.target.position.set(0, 0, -3);
    const sc = this.keyLight.shadow.camera;
    sc.left = -19;
    sc.right = 19;
    sc.top = 24;
    sc.bottom = -20;
    sc.near = 20;
    sc.far = 110;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 3;
    this.scene.add(this.keyLight, this.keyLight.target);
    const fill = new THREE.HemisphereLight(0x6f7dff, 0x2a1030, 0.35);
    this.scene.add(fill);

    this.buildEnvironment();
    this.setQuality(quality);
  }

  /** 金属がきれいに映り込むよう、色つきの光の板を並べた部屋を環境マップにする */
  private buildEnvironment() {
    const env = new THREE.Scene();
    const room = new THREE.Mesh(
      new THREE.BoxGeometry(200, 120, 200),
      new THREE.MeshBasicMaterial({ color: 0x060714, side: THREE.BackSide }),
    );
    env.add(room);
    const panel = (w: number, h: number, color: [number, number, number], pos: [number, number, number], look: [number, number, number]) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), side: THREE.DoubleSide }),
      );
      m.position.set(...pos);
      m.lookAt(...look);
      env.add(m);
    };
    panel(70, 50, [2.4, 2.3, 2.1], [0, 58, 10], [0, 0, 0]); // 天井の白い光
    panel(16, 80, [0.25, 1.4, 2.6], [-90, 10, 0], [0, 10, 0]); // 左：シアン
    panel(16, 80, [2.4, 0.35, 1.9], [90, 10, 0], [0, 10, 0]); // 右：マゼンタ
    panel(90, 22, [2.6, 1.6, 0.5], [0, 6, 95], [0, 10, 0]); // 手前：金色
    panel(60, 20, [0.5, 0.3, 1.6], [0, 20, -95], [0, 10, 0]); // 奥：紫
    panel(120, 40, [2.0, 1.75, 1.4], [0, 64, -58], [0, 0, 0]); // 奥の天井：あたたかい白（上を向いたメダルが光る）
    // 小さな明かり（映り込みのきらめき）
    const dotGeo = new THREE.SphereGeometry(1.6, 8, 8);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const hue = (i * 0.137) % 1;
      const c = new THREE.Color().setHSL(hue, 0.8, 0.6).multiplyScalar(3);
      const m = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: c }));
      m.position.set(Math.cos(a) * 85, 30 + Math.sin(i * 1.7) * 18, Math.sin(a) * 85);
      env.add(m);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(env, 0.025);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 1.0;
    pmrem.dispose();
    env.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  setQuality(q: QualityLevel) {
    this.quality = q;
    const p = PRESETS[q];
    this.renderer.shadowMap.enabled = p.shadow > 0;
    this.keyLight.castShadow = p.shadow > 0;
    if (p.shadow > 0) {
      this.keyLight.shadow.mapSize.set(p.shadow, p.shadow);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
    // マテリアルの影の設定を作り直す
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true));
      else if (m) m.needsUpdate = true;
    });

    this.composer?.dispose();
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: p.msaa,
    });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new BloomEffect({
      mipmapBlur: true,
      intensity: p.bloom ? 1.15 : 0,
      luminanceThreshold: 0.72,
      luminanceSmoothing: 0.25,
      radius: 0.72,
      levels: q === 'high' ? 8 : 6,
    });
    const effects = [];
    if (p.bloom) effects.push(this.bloom);
    effects.push(new VignetteEffect({ darkness: 0.42, offset: 0.32 }));
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    if (p.smaa) effects.push(new SMAAEffect({ preset: q === 'low' ? SMAAPreset.LOW : SMAAPreset.MEDIUM }));
    this.composer.addPass(new EffectPass(this.camera, ...effects));
    this.resize();
  }

  setDprScale(s: number) {
    this.dprScale = s;
    this.resize();
  }

  pixelRatio(): number {
    const p = PRESETS[this.quality];
    return Math.min(window.devicePixelRatio || 1, p.maxDpr) * this.dprScale;
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.width = w;
    this.height = h;
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.view) this.fit(this.view);
  }

  setBloomIntensity(v: number) {
    if (PRESETS[this.quality].bloom) this.bloom.intensity = v;
  }

  /** 指定した点がすべて画面（HUD を除いた範囲）に収まるようにカメラを置く */
  fit(view: ViewSpec) {
    this.view = view;
    const cam = this.camera;
    const aspect = this.width / this.height;
    cam.fov = view.fov;
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    const dir = new THREE.Vector3(Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch));
    const target = view.target.clone();
    let dist = 60;
    const v = new THREE.Vector3();
    const marginX = Math.min(0.06, 14 / this.width);
    const top = 1 - (2 * this.insetTop) / this.height - 0.02;
    const bottom = -1 + (2 * this.insetBottom) / this.height + 0.02;
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    for (let it = 0; it < 12; it++) {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld(true);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of view.points) {
        v.copy(p).project(cam);
        minX = Math.min(minX, v.x);
        maxX = Math.max(maxX, v.x);
        minY = Math.min(minY, v.y);
        maxY = Math.max(maxY, v.y);
      }
      const availW = 2 - 2 * marginX;
      const availH = top - bottom;
      const scale = Math.max((maxX - minX) / availW, (maxY - minY) / availH);
      dist *= Math.pow(scale, 0.85);
      const hh = dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const hw = hh * aspect;
      right.setFromMatrixColumn(cam.matrixWorld, 0);
      up.setFromMatrixColumn(cam.matrixWorld, 1);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2 - (top + bottom) / 2;
      target.addScaledVector(right, cx * hw * 0.8).addScaledVector(up, cy * hh * 0.8);
    }
    cam.position.copy(target).addScaledVector(dir, dist);
    cam.lookAt(target);
    this.basePos.copy(cam.position);
    this.baseTarget.copy(target);
  }

  /** カメラを注目点へ寄せる割合（0 = 寄せない） */
  push = 0;

  addShake(amount: number) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  /** カメラの揺れなど */
  updateCamera(dt: number, sway = true) {
    this.shakeT += dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const cam = this.camera;
    cam.position.copy(this.basePos);
    if (this.push > 0.001) cam.position.lerp(this.baseTarget, this.push);
    if (sway) {
      cam.position.x += Math.sin(this.shakeT * 0.31) * 0.25;
      cam.position.y += Math.sin(this.shakeT * 0.23) * 0.15;
    }
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.6;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.lookAt(this.baseTarget);
  }

  render() {
    this.composer.render();
  }

  /**
   * シェーダーを先に作りはじめる（できあがると解決する）。
   * 本番と同じ描き先（光の効果の手前）にしておかないと、別のシェーダーになって、むだになる
   */
  async compile() {
    const r = this.renderer;
    r.setRenderTarget(this.composer.inputBuffer);
    const done = r.compileAsync(this.scene, this.camera);
    r.setRenderTarget(null);
    // 何かの理由で終わらなくても、先へ進めるようにする
    await Promise.race([done, new Promise((ok) => setTimeout(ok, 8000))]);
  }

  /**
   * いまは見えない部品もふくめて、全部を一度描く（読み込みの画面のうちに呼ぶ）。
   * これをしないと、はじめて輪や星が出た瞬間に、その用意で画面が止まる。
   * さいごにふつうの絵を描きなおすので、全部が出た絵は画面に出ない
   */
  drawAllOnce() {
    const undo: (() => void)[] = [];
    this.scene.traverse((o) => {
      // 明かりの数が変わると、別のシェーダーになってしまうので、明かりはさわらない
      if ((o as THREE.Light).isLight) return;
      const { visible, frustumCulled } = o;
      o.visible = true;
      o.frustumCulled = false;
      undo.push(() => {
        o.visible = visible;
        o.frustumCulled = frustumCulled;
      });
      const inst = o as THREE.InstancedMesh;
      if (inst.isInstancedMesh && inst.count === 0) {
        inst.count = 1;
        undo.push(() => (inst.count = 0));
      }
      const range = (o as THREE.Points).geometry?.drawRange;
      if (range?.count === 0) {
        range.count = 1;
        undo.push(() => (range.count = 0));
      }
    });
    this.composer.render();
    for (const f of undo) f();
    this.composer.render();
  }
}
