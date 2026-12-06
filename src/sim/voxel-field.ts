/**
 * 火焰体素场生成 —— 纯 CPU、确定性。
 *
 * 输出 Uint8Array RGBA8, 写入 WebGPU 3D 纹理:
 *   R: 密度(内焰锥)  G: 外焰/燃烧产物  B: 碳粒发光(黄焰)  A: 总不透明度
 * 仅在参数变化时重建一次; 逐帧动画(摇曳/风偏)在 WGSL 中用时间做,
 * 不参与持久化结果, 因此不影响复现性。
 */
import type { PortLayout, SimResult } from './types';
import { autoPortCount, defaultRingRadius } from './physics';
import { makeValueNoise3D, mulberry32 } from './rng';
import type { Burner } from './types';

export interface VoxelField {
  data: Uint8Array;
  resX: number;
  resY: number;
  resZ: number;
  sizeMM: [number, number, number];
}

export function generateVoxelField(
  result: SimResult,
  layout: PortLayout,
  burner: Burner,
): VoxelField {
  const { resX, resY, resZ, sizeMM, seed } = result.field;
  const data = new Uint8Array(resX * resY * resZ * 4);
  const noise = makeValueNoise3D(seed);
  const rand = mulberry32(seed ^ 0x55aa55aa);

  // 预生成每个火孔的相位与微扰(确定性)
  interface Port {
    x: number; z: number; r: number; tiltX: number; tiltZ: number;
    phase: number; wobble: number;
  }
  const ports: Port[] = [];
  for (const ring of layout.rings) {
    const count = autoPortCount(ring);
    const radius = ring.radius || defaultRingRadius(burner, ring.zone);
    const tilt = (ring.tilt * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const theta = (i / count) * Math.PI * 2;
      // 倾角沿径向向外
      ports.push({
        x: radius * Math.cos(theta),
        z: radius * Math.sin(theta),
        r: ring.diameter / 2,
        tiltX: Math.cos(theta) * Math.sin(tilt),
        tiltZ: Math.sin(theta) * Math.sin(tilt),
        phase: rand() * Math.PI * 2,
        wobble: 0.6 + rand() * 0.4,
      });
    }
  }

  const [sizeX, sizeY, sizeZ] = sizeMM;
  const originX = -sizeX / 2;
  const originZ = -sizeZ / 2;
  const liftGap = result.regime === 'lift' ? result.flameHeight * 0.12 : 0;
  const flashback = result.regime === 'flashback';
  const soot = result.sootIndex;

  for (let iy = 0; iy < resY; iy++) {
    const y = ((iy + 0.5) / resY) * sizeY;
    for (let iz = 0; iz < resZ; iz++) {
      const z = originZ + ((iz + 0.5) / resZ) * sizeZ;
      for (let ix = 0; ix < resX; ix++) {
        const x = originX + ((ix + 0.5) / resX) * sizeX;

        let inner = 0;   // 内焰锥密度
        let outer = 0;   // 外焰密度
        let sootV = 0;   // 碳粒发光

        for (const p of ports) {
          // 回火: 火焰收缩到火孔面以下的视觉效果通过整体衰减 + 根部加宽模拟
          const yEff = flashback ? y * 0.7 : y;
          if (yEff < liftGap) continue;
          const h = p.r * (result.flameHeight / Math.max(result.innerConeHeight, 1)) * 2.2;
          const t = clamp01((yEff - liftGap) / Math.max(h, 1));
          if (t >= 1) continue;

          // 射流中心随高度按倾角偏移
          const cx = p.x + p.tiltX * yEff;
          const cz = p.z + p.tiltZ * yEff;
          // 湍流半径: 根部收窄, 向上扩散
          const spread = p.r * (0.55 + 1.7 * t);
          const dx = x - cx;
          const dz = z - cz;
          const d2 = dx * dx + dz * dz;

          // 低频湍流扰动(空间确定性噪声)
          const n = noise(ix * 0.18 + p.phase, iy * 0.15, iz * 0.18) - 0.5;
          const turb = n * spread * 0.9 * (0.3 + t);
          const d = Math.sqrt(d2) - turb;

          // 内焰锥: 仅在锥体高度内、靠近轴线
          const coneH = Math.max(result.innerConeHeight * 0.9, p.r * 2);
          if (yEff < coneH + liftGap) {
            const coneR = p.r * (1 - clamp01((yEff - liftGap) / coneH)) * 1.25;
            const coneD = Math.exp(-((d / Math.max(coneR * 0.65, 0.3)) ** 2));
            inner = Math.max(inner, coneD * (1 - t * 0.4));
          }

          // 外焰包络
          const env = Math.exp(-((d / Math.max(spread, 0.35)) ** 2)) * (1 - t) ** 1.3;
          outer = Math.max(outer, env * p.wobble);

          // 碳粒: 黄焰时在外焰中上部富集
          if (soot > 0) {
            const band = Math.exp(-(((t - 0.55) / 0.28) ** 2));
            sootV = Math.max(sootV, env * band * soot);
          }
        }

        // 离焰: 根部断裂带(火孔面到 liftGap 之间留空已在上面处理),
        // 并在间隙处散布少量碎火点
        if (result.regime === 'lift' && y < liftGap) {
          const spark = noise(ix * 0.35, iy * 0.5 + 50, iz * 0.35);
          if (spark > 0.86) outer = Math.max(outer, (spark - 0.86) * 4);
        }

        if (inner < 0.01 && outer < 0.01) continue;

        const idx = (iy * resZ + iz) * resX + ix;
        const o = idx * 4;
        const v = Math.min(255, Math.round(inner * 235));
        const g = Math.min(255, Math.round(outer * 210));
        const b = Math.min(255, Math.round(sootV * 255));
        data[o] = v;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = Math.min(255, Math.max(v, g, b));
      }
    }
  }

  return { data, resX, resY, resZ, sizeMM };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
