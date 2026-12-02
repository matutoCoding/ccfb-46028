// 确定性随机与哈希工具 —— 保证同一参数仿真结果一致

/** mulberry32 伪随机数发生器（确定性） */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 -> 32bit 哈希（FNV-1a） */
export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 任意可序列化对象 -> 稳定 8 位十六进制哈希 */
export function stableHash(obj: unknown): string {
  return hashString(stableStringify(obj)).toString(16).padStart(8, '0');
}

/** 稳定 JSON 序列化（对象键排序），用于参数指纹 */
export function stableStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  const walk = (v: unknown): string => {
    if (v === null) return 'null';
    const t = typeof v;
    if (t === 'number') return Number.isFinite(v as number) ? String(Math.round((v as number) * 1e6) / 1e6) : 'NaN';
    if (t === 'boolean') return v ? '1' : '0';
    if (t === 'string') return JSON.stringify(v);
    if (t === 'undefined') return '~u';
    if (t === 'function') return '~f';
    if (Array.isArray(v)) return '[' + v.map(walk).join(',') + ']';
    if (t === 'object') {
      const o = v as Record<string, unknown>;
      if (seen.has(o)) return '"~circular"';
      seen.add(o);
      const keys = Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + walk(o[k])).join(',') + '}';
    }
    return String(v);
  };
  return walk(value);
}

/** 基于种子的确定性噪声（2D 值噪声，用于 Canvas 绘制） */
export class SeededNoise2D {
  private perm: Float32Array;
  constructor(seed: number) {
    const rnd = mulberry32(seed);
    this.perm = new Float32Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = rnd();
  }
  private at(ix: number, iy: number): number {
    const h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
    return this.perm[((h >>> 0) % 256)];
  }
  /** 平滑值噪声 0..1 */
  noise(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = this.at(ix, iy);
    const b = this.at(ix + 1, iy);
    const c = this.at(ix, iy + 1);
    const d = this.at(ix + 1, iy + 1);
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  }
  fbm(x: number, y: number, octaves = 3): number {
    let v = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      v += amp * this.noise(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.07;
    }
    return v / norm;
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** smoothstep，支持 edge0>edge1 反向 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

export function uid(prefix = 'rec'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}
