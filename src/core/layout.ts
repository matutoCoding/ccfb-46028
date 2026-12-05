// ============================================================
// 火孔排布几何：由环半径、孔距、排布方式生成火孔位置
// 坐标系：x-z 为火盖平面（俯视），y 竖直向上；角度 θ 从 +x 轴向 +z 轴
// ============================================================
import type { BurnerSpec, RingId, RingLayout } from './types';

export interface HolePos {
  /** 平面坐标 mm */
  x: number;
  z: number;
  /** 所在圆周半径 mm */
  radius: number;
  /** 周向角 rad */
  theta: number;
  /** 排号（双排时 0/1） */
  row: number;
}

export interface RingGeometry {
  ring: RingId;
  layout: RingLayout;
  radius: number;
  /** 实际孔数 */
  count: number;
  /** 实际弧向孔距 mm（由圆周/孔数反算） */
  pitchActual: number;
  /** 单孔面积 mm² */
  holeArea: number;
  /** 总开孔面积 mm² */
  totalArea: number;
  positions: HolePos[];
}

const TWO_PI = Math.PI * 2;

/** 双排的排间距 mm */
export const DOUBLE_ROW_GAP = 3.4;

export function ringRadiusOf(burner: BurnerSpec, ring: RingId): number {
  return ring === 'outer' ? burner.outerRadius : burner.innerRadius;
}

export function computeRingGeometry(burner: BurnerSpec, ring: RingId): RingGeometry {
  const layout = ring === 'outer' ? burner.outer : burner.inner;
  const baseR = ringRadiusOf(burner, ring);
  const positions: HolePos[] = [];

  const addRow = (r: number, row: number, stagger: number) => {
    const n = Math.max(6, Math.round(TWO_PI * r / Math.max(1.5, layout.pitch)));
    for (let i = 0; i < n; i++) {
      const theta = (i / n) * TWO_PI + stagger;
      positions.push({ x: r * Math.cos(theta), z: r * Math.sin(theta), radius: r, theta, row });
    }
  };

  if (layout.pattern === 'double') {
    const gap = DOUBLE_ROW_GAP;
    const r0 = Math.max(4, baseR - gap / 2);
    const r1 = baseR + gap / 2;
    addRow(r0, 0, 0);
    // 双排交错半孔距
    const n1 = Math.max(6, Math.round(TWO_PI * r1 / Math.max(1.5, layout.pitch)));
    addRow(r1, 1, Math.PI / n1);
  } else {
    addRow(baseR, 0, 0);
  }

  const count = positions.length;
  const holeArea = Math.PI * (layout.holeDiameter / 2) ** 2;
  const totalArea = count * holeArea;
  const pitchActual = (TWO_PI * baseR) / Math.max(1, count);

  return { ring, layout, radius: baseR, count, pitchActual, holeArea, totalArea, positions };
}

export function computeAllRings(burner: BurnerSpec): { outer: RingGeometry; inner: RingGeometry } {
  return { outer: computeRingGeometry(burner, 'outer'), inner: computeRingGeometry(burner, 'inner') };
}

/** 倾角对应的火焰初始径向分量方向（供 2D 侧视示意/照片生成） */
export function tiltVector(tiltDeg: number): { radial: number; vertical: number } {
  const t = (tiltDeg * Math.PI) / 180;
  return { radial: Math.sin(t), vertical: Math.cos(t) };
}
