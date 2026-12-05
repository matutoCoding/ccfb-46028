// ============================================================
// 确定性指纹：对完整输入做 FNV-1a 哈希 + 规范化 JSON
// 同一参数快照永远得到同一指纹，用于复现校验与记录比对
// ============================================================

export function fnv1a32(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    // FNV prime 16777619；用 Math.imul 保证 32 位
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 数字规范化：保留 6 位小数，消除 -0 / 浮点抖动 */
function canon(v: unknown): unknown {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 0;
    const r = Math.round(v * 1e6) / 1e6;
    return Object.is(r, -0) ? 0 : r;
  }
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      out[k] = canon((v as Record<string, unknown>)[k]);
    }
    return out;
  }
  return v;
}

export function canonicalJSON(obj: unknown): string {
  return JSON.stringify(canon(obj));
}

export function fingerprintOf(input: unknown): string {
  return fnv1a32(canonicalJSON(input));
}

/** 深比较两个仿真结果的关键输出（复现校验用） */
export function sameSimOutput(a: unknown, b: unknown): boolean {
  return canonicalJSON(a) === canonicalJSON(b);
}
