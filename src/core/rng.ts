// ============================================================
// 确定性工具：哈希、伪随机、稳定序列化
// 仿真核心禁止使用 Math.random()；所有"扰动"均由参数哈希派生，
// 保证同一组参数无论运行多少次、在谁的机器上，结果逐位一致。
// ============================================================

/** FNV-1a 32bit 哈希 → 8 位十六进制 */
export function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 由字符串种子生成 mulberry32 伪随机数发生器（仅用于视觉/照片合成） */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 → 32bit 种子 */
export function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 稳定 JSON 序列化：对象键排序、数组保序、数字四舍五入到 9 位有效小数，
 * 用于指纹计算与两次仿真的深度比对。
 */
export function stableStringify(value: unknown, roundDigits = 9): string {
  const seen = new WeakSet<object>();
  const round = (n: number): number => {
    if (!Number.isFinite(n)) return n;
    const f = 10 ** roundDigits;
    return Math.round(n * f) / f;
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === 'number') return round(v);
    if (v === null) return null;
    if (typeof v !== 'object') return v;
    if (v instanceof Float32Array || v instanceof Float64Array) {
      return Array.from(v as ArrayLike<number>).map(round);
    }
    if (Array.isArray(v)) return v.map(walk);
    const obj = v as Record<string, unknown>;
    if (seen.has(obj)) return '[Circular]';
    seen.add(obj);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      // 时间戳不参与一致性指纹
      if (key === 'computedAt') continue;
      out[key] = walk(obj[key]);
    }
    return out;
  };
  return JSON.stringify(walk(value));
}

/** 深度相等（基于稳定序列化），用于复现校验 */
export function stableEqual(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 平滑阶跃，edge0/edge1 之间 0→1（clamp 输入） */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 角度制 → 弧度 */
export const rad = (deg: number): number => (deg * Math.PI) / 180;
