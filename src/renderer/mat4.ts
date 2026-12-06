/**
 * 极简列主序 4×4 矩阵库, 内存布局匹配 WGSL mat4x4<f32>。
 * 渲染器与 Node 侧 GPU 校验脚本共用, 保证测试矩阵即生产矩阵。
 */
export type Mat4 = Float32Array;

export function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (far * near) / (near - far);
  return m;
}

export function lookAt(eye: number[], center: number[], up: number[]): Mat4 {
  const z = norm3(sub3(eye, center));
  const x = norm3(cross3(up, z));
  const y = cross3(z, x);
  const m = new Float32Array(16);
  m[0] = x[0]; m[1] = y[0]; m[2] = z[0]; m[3] = 0;
  m[4] = x[1]; m[5] = y[1]; m[6] = z[1]; m[7] = 0;
  m[8] = x[2]; m[9] = y[2]; m[10] = z[2]; m[11] = 0;
  m[12] = -dot3(x, eye);
  m[13] = -dot3(y, eye);
  m[14] = -dot3(z, eye);
  m[15] = 1;
  return m;
}

export function multiply4(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export function invert4(m: Mat4): Mat4 {
  const o = new Float32Array(16);
  let a: number[] = [...m];
  let inv: number[] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) inv[i * 4 + j] = i === j ? 1 : 0;
  for (let col = 0; col < 4; col++) {
    let piv = col;
    for (let r = col + 1; r < 4; r++) if (Math.abs(a[r * 4 + col]) > Math.abs(a[piv * 4 + col])) piv = r;
    [a, inv] = [swapRows(a, col, piv), swapRows(inv, col, piv)] as [number[], number[]];
    const d = a[col * 4 + col] || 1e-9;
    for (let j = 0; j < 4; j++) {
      a[col * 4 + j] /= d;
      inv[col * 4 + j] /= d;
    }
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const f = a[r * 4 + col];
      for (let j = 0; j < 4; j++) {
        a[r * 4 + j] -= f * a[col * 4 + j];
        inv[r * 4 + j] -= f * inv[col * 4 + j];
      }
    }
  }
  o.set(inv);
  return o;
}

function swapRows(m: number[], r1: number, r2: number): number[] {
  if (r1 === r2) return m;
  const out = [...m];
  for (let j = 0; j < 4; j++) {
    const t = out[r1 * 4 + j];
    out[r1 * 4 + j] = out[r2 * 4 + j];
    out[r2 * 4 + j] = t;
  }
  return out;
}

function sub3(a: number[], b: number[]): number[] { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross3(a: number[], b: number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot3(a: number[], b: number[]): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm3(a: number[]): number[] {
  const l = Math.hypot(a[0], a[1], a[2]) || 1e-9;
  return [a[0] / l, a[1] / l, a[2] / l];
}
