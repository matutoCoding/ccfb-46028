import type { SimResult } from '../types';

/** 体渲染运行时所需的场景状态（WebGPU 与 CPU 回退共用） */
export interface FlameRenderState {
  flameHeight: number;
  flameTiltX: number;
  flameTiltZ: number;
  windSpeed: number;
  windDirection: number;
  regimeCode: 0 | 1 | 2 | 3;
  color: { r: number; g: number; b: number };
  primaryAirRatio: number;
  densityScale: number;
  potHeight: number;
  potDiameter: number;
  burnerOuterDiameter: number;
  rings: {
    radius: number;
    portRadius: number;
    tiltRad: number;
    enabled: boolean;
    portCount: number;
    innerConeHeight: number;
  }[];
  seed: number;
  result: SimResult;
}
