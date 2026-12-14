// 台のうしろのボケた光（ゲームセンターの明かり）。点のシェーダーで軽く描く。
import * as THREE from 'three';

const VERT = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute vec3 aColor;
attribute vec2 aData; // 大きさ, 位相
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 p = position;
  p.x += cos(uTime * 0.07 + aData.y * 4.0) * 2.0;
  p.y += sin(uTime * 0.11 + aData.y * 6.0) * 1.6;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aData.x * uScale / max(1.0, -mv.z), 360.0);
  vColor = aColor;
  vAlpha = 0.55 + 0.45 * sin(uTime * (0.35 + aData.y * 0.5) + aData.y * 19.0);
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = length(c);
  if (d > 1.0) discard;
  float disc = smoothstep(1.0, 0.86, d);
  float ring = smoothstep(0.62, 0.93, d) * disc;
  float a = (disc * 0.32 + ring * 0.28) * vAlpha;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

export class Backdrop {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, count = 90) {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const data = new Float32Array(count * 2);
    const palette = [0xff5ce1, 0x5fe6ff, 0xffc94a, 0x8a7bff, 0xff7a59, 0x4dffc3].map((h) => new THREE.Color(h));
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    for (let i = 0; i < count; i++) {
      // 台のうしろから横にかけての帯に置く
      const a = rnd(-1.35, 1.35);
      const r = rnd(70, 150);
      pos[i * 3] = Math.sin(a) * r * 1.15;
      pos[i * 3 + 1] = rnd(-30, 75);
      pos[i * 3 + 2] = -Math.cos(a) * r - 12;
      const c = palette[i % palette.length];
      const k = rnd(0.3, 0.65);
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
      data[i * 2] = rnd(4, 13);
      data[i * 2 + 1] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aData', new THREE.BufferAttribute(data, 2));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = -1;
    scene.add(this.points);
  }

  setViewport(heightPx: number, fovDeg: number) {
    this.mat.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  update(time: number) {
    this.mat.uniforms.uTime.value = time;
  }
}
