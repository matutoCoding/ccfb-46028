/** 通用数学/单位工具 */

export const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, x));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const mm2m = (mm: number): number => mm / 1000;

export const roundTo = (x: number, digits: number): number => {
  const p = 10 ** digits;
  return Math.round(x * p) / p;
};

/** 32 位 FNV-1a 哈希（确定性，用于参数指纹与复现自检） */
export function fnv1aHash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    // 32 位 FNV 质数乘法，用无符号运算避免符号位问题
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 稳定序列化（键排序），供参数哈希使用 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}
