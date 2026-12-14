// メダルの形（面取りした円柱）。表裏の面と、ふち（側面＋面取り）でマテリアルを分ける。
import * as THREE from 'three';

export function createCoinGeometry(R: number, H: number, segs = 40, bevel = 0.07, bevelSteps = 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const faceIdx: number[] = [];
  const rimIdx: number[] = [];
  const r0 = R - bevel;
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };

  // 表と裏の面（中心から扇形）
  for (const side of [1, -1]) {
    const y = side * H;
    const c = vert(0, y, 0, 0, side, 0, 0.5, 0.5);
    const ring: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a) * r0;
      const z = Math.sin(a) * r0;
      const u = 0.5 + x / (2 * R);
      const v = side > 0 ? 0.5 - z / (2 * R) : 0.5 + z / (2 * R);
      ring.push(vert(x, y, z, 0, side, 0, u, v));
    }
    for (let i = 0; i < segs; i++) {
      if (side > 0) faceIdx.push(c, ring[i + 1], ring[i]);
      else faceIdx.push(c, ring[i], ring[i + 1]);
    }
  }

  // ふち：上の面取り → 側面 → 下の面取り
  const profile: { r: number; y: number; nr: number; ny: number }[] = [];
  for (let k = 0; k <= bevelSteps; k++) {
    const t = (k / bevelSteps) * (Math.PI / 2);
    profile.push({ r: r0 + Math.sin(t) * bevel, y: H - bevel + Math.cos(t) * bevel, nr: Math.sin(t), ny: Math.cos(t) });
  }
  for (let k = bevelSteps; k >= 0; k--) {
    const t = (k / bevelSteps) * (Math.PI / 2);
    profile.push({ r: r0 + Math.sin(t) * bevel, y: -H + bevel - Math.cos(t) * bevel, nr: Math.sin(t), ny: -Math.cos(t) });
  }
  const rows: number[][] = [];
  for (let p = 0; p < profile.length; p++) {
    const pr = profile[p];
    const row: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      row.push(vert(ca * pr.r, pr.y, sa * pr.r, ca * pr.nr, pr.ny, sa * pr.nr, i / segs, p / (profile.length - 1)));
    }
    rows.push(row);
  }
  for (let p = 0; p < rows.length - 1; p++) {
    const a = rows[p];
    const b = rows[p + 1];
    for (let i = 0; i < segs; i++) {
      rimIdx.push(a[i], a[i + 1], b[i]);
      rimIdx.push(a[i + 1], b[i + 1], b[i]);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([...faceIdx, ...rimIdx]);
  g.addGroup(0, faceIdx.length, 0);
  g.addGroup(faceIdx.length, rimIdx.length, 1);
  g.computeBoundingSphere();
  return g;
}
