/**
 * 确定性随机数与哈希。
 * 仿真链路严禁使用 Math.random / Date.now —— 全部随机性由
 * 参数哈希种子驱动, 保证同一 SimInput 两次仿真逐字节一致。
 */

/** 32 位 FNV-1a 哈希, 字符串 → uint32 种子 */
export function fnv1aHash(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    // 32 位 FNV prime
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: 小型确定性 PRNG, 返回 () => float in [0,1) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 可复现的一维值噪声(整数格点哈希 + 平滑插值), 周期 256 */
export function makeValueNoise1D(seed: number): (x: number) => number {
  const rand = mulberry32(seed);
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) table[i] = rand();
  const fade = (t: number): number => t * t * (3 - 2 * t);
  return (x: number): number => {
    const xi = Math.floor(x);
    const t = fade(x - xi);
    const a = table[((xi % 256) + 256) % 256];
    const b = table[(((xi + 1) % 256) + 256) % 256];
    return a + (b - a) * t; // 0..1
  };
}

/** 可复现三维值噪声, 用于体素场湍流扰动 */
export function makeValueNoise3D(seed: number): (x: number, y: number, z: number) => number {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) table[i] = rand();
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  const at = (x: number, y: number, z: number): number => {
    const idx = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed) >>> 0;
    return table[idx & 255];
  };
  return (x: number, y: number, z: number): number => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const tx = fade(x - xi), ty = fade(y - yi), tz = fade(z - zi);
    // 三线性插值
    const c000 = at(xi, yi, zi),     c100 = at(xi + 1, yi, zi);
    const c010 = at(xi, yi + 1, zi), c110 = at(xi + 1, yi + 1, zi);
    const c001 = at(xi, yi, zi + 1),     c101 = at(xi + 1, yi, zi + 1);
    const c011 = at(xi, yi + 1, zi + 1), c111 = at(xi + 1, yi + 1, zi + 1);
    const x00 = c000 + (c100 - c000) * tx;
    const x10 = c010 + (c110 - c010) * tx;
    const x01 = c001 + (c101 - c001) * tx;
    const x11 = c011 + (c111 - c011) * tx;
    const y0 = x00 + (x10 - x00) * ty;
    const y1 = x01 + (x11 - x01) * ty;
    return y0 + (y1 - y0) * tz; // 0..1
  };
}

/** 稳定的 JSON 序列化(键排序), 用于由参数生成种子 */
export function stableStringify(obj: unknown): string {
  const seen = new WeakSet<object>();
  const sort = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value as object)) throw new Error('stableStringify: 循环引用');
    seen.add(value as object);
    if (Array.isArray(value)) return value.map(sort);
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([k, v]) => [k, sort(v)]));
  };
  return JSON.stringify(sort(obj));
}

/** 由仿真输入计算确定性种子 */
export function seedFromInput(input: unknown): number {
  return fnv1aHash(stableStringify(input));
}

export function uid(prefix: string): string {
  // 持久化对象 ID 允许使用时间戳(不进入仿真复现链路)
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 角度 → 弧度 */
export function rad(deg: number): number {
  return (deg * Math.PI) / 180;
}
