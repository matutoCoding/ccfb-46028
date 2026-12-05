// ============================================================
// Canvas2D 火焰场景画家（确定性）
// 用途：
//  1) WebGPU 不可用时的兼容渲染器（同样逐帧动画）
//  2) 生成种子“实测照片”（相机处理在 photoGen）
//  3) 照片叠加对比的仿真轮廓/掩码
// 同一参数 + time=0 => 同一幅静态图（无随机数，形状用孔索引哈希）
// 投影约定与 WGSL 侧一致：x 向右、y 向上、相机在 -z 侧正交侧视
// ============================================================
import { computeAllRings } from '../core/layout';
import type { BurnerSpec, SimResult } from '../core/types';

export interface SceneView {
  w: number;
  h: number;
  /** 设备像素 / mm */
  scale: number;
  baseX: number;
  /** 火孔平面 y=0 在画布中的 y（自上而下） */
  baseY: number;
}

export function computeView(w: number, h: number): SceneView {
  // 世界窗口约 320mm 宽、170mm 高（含炉头下方与焰尖余量）
  const scale = Math.min(w / 330, h / 175);
  return { w, h, scale, baseX: w / 2, baseY: h * 0.8 };
}

export function sx(v: SceneView, xMM: number): number {
  return v.baseX + xMM * v.scale;
}
export function sy(v: SceneView, yMM: number): number {
  return v.baseY - yMM * v.scale;
}

/** 孔索引确定性哈希 0..1 */
export function hash01(n: number): number {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function rgb(c: [number, number, number], a = 1): string {
  return `rgba(${Math.round(clamp01(c[0]) * 255)},${Math.round(clamp01(c[1]) * 255)},${Math.round(
    clamp01(c[2]) * 255,
  )},${a})`;
}
function clamp01(v: number) {
  return Math.min(1, Math.max(0, v));
}

/** 实验室深色背景（舞台用透明画布时不调用） */
export function paintBackground(ctx: CanvasRenderingContext2D, v: SceneView, photo = false): void {
  const g = ctx.createLinearGradient(0, 0, 0, v.h);
  if (photo) {
    g.addColorStop(0, '#0a0d12');
    g.addColorStop(0.55, '#11151d');
    g.addColorStop(1, '#07090d');
  } else {
    g.addColorStop(0, '#0b1018');
    g.addColorStop(0.6, '#0d1420');
    g.addColorStop(1, '#080c14');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, v.w, v.h);

  // 实验室台面 / 背景微光
  const benchY = sy(v, -26);
  const bg2 = ctx.createLinearGradient(0, benchY - 30, 0, v.h);
  bg2.addColorStop(0, 'rgba(40,52,70,0.0)');
  bg2.addColorStop(0.25, 'rgba(46,58,78,0.55)');
  bg2.addColorStop(1, 'rgba(18,24,34,0.9)');
  ctx.fillStyle = bg2;
  ctx.fillRect(0, benchY - 30, v.w, v.h - benchY + 30);

  // 背景网格（试验台刻度感）
  ctx.save();
  ctx.strokeStyle = 'rgba(90,130,180,0.07)';
  ctx.lineWidth = 1;
  const step = 25 * v.scale;
  for (let x = v.baseX % step; x < v.w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, v.h);
    ctx.stroke();
  }
  for (let y = v.baseY % step; y < v.h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(v.w, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** 绘制炉头金属本体（火盖、环、底座、火孔） */
export function paintHardware(ctx: CanvasRenderingContext2D, v: SceneView, burner: BurnerSpec, result: SimResult): void {
  const capOuterR = burner.capOuterDiameter / 2;
  const capInnerR = burner.capInnerDiameter / 2;
  const yCapTop = sy(v, 2.5);
  const yCapBot = sy(v, -6);
  const cx = v.baseX;

  // 底座（炉头主体，梯形金属）
  const baseTopW = capOuterR * v.scale;
  const baseBotW = (capOuterR + 16) * v.scale;
  const yBaseBot = sy(v, -34);
  const bodyGrad = ctx.createLinearGradient(cx - baseBotW, 0, cx + baseBotW, 0);
  bodyGrad.addColorStop(0, '#2a2f38');
  bodyGrad.addColorStop(0.18, '#5b6472');
  bodyGrad.addColorStop(0.5, '#8b95a5');
  bodyGrad.addColorStop(0.82, '#4a525f');
  bodyGrad.addColorStop(1, '#23272f');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(cx - baseTopW, yCapBot);
  ctx.lineTo(cx + baseTopW, yCapBot);
  ctx.lineTo(cx + baseBotW, yBaseBot);
  ctx.lineTo(cx - baseBotW, yBaseBot);
  ctx.closePath();
  ctx.fill();

  // 火盖顶面（椭圆透视：侧视压成椭圆带）
  const capGrad = ctx.createLinearGradient(0, yCapTop - 10, 0, yCapBot + 8);
  capGrad.addColorStop(0, '#aab4c4');
  capGrad.addColorStop(0.35, '#6d7787');
  capGrad.addColorStop(1, '#333a46');
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.ellipse(cx, yCapTop + 2, capOuterR * v.scale, Math.max(5, 7 * v.scale * 0.5), 0, 0, Math.PI * 2);
  ctx.fill();
  // 火盖侧壁
  ctx.fillStyle = '#3c4450';
  ctx.beginPath();
  ctx.ellipse(cx, yCapBot, capOuterR * v.scale, Math.max(4, 6 * v.scale * 0.5), 0, 0, Math.PI);
  ctx.fill();

  // 内环火盖
  const innerR = burner.innerRadius;
  const innerGrad = ctx.createLinearGradient(0, yCapTop - 6, 0, yCapBot);
  innerGrad.addColorStop(0, '#9aa5b6');
  innerGrad.addColorStop(1, '#39414e');
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.ellipse(cx, yCapTop + 1, innerR * v.scale + 6 * v.scale, Math.max(4, 5 * v.scale * 0.5), 0, 0, Math.PI * 2);
  ctx.fill();
  // 中心孔/点火针
  ctx.fillStyle = '#151922';
  ctx.beginPath();
  ctx.ellipse(cx, yCapTop + 1, capInnerR * v.scale * 0.5 + 2, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  // 点火针 + 热电偶
  ctx.strokeStyle = '#c9d2e0';
  ctx.lineWidth = Math.max(1.5, 2 * v.scale * 0.5);
  ctx.beginPath();
  ctx.moveTo(cx + (capOuterR - 6) * v.scale, yCapTop);
  ctx.lineTo(cx + (capOuterR - 2) * v.scale, sy(v, 9));
  ctx.stroke();
  ctx.strokeStyle = '#d8b25a';
  ctx.beginPath();
  ctx.moveTo(cx - (capOuterR - 8) * v.scale, yCapTop);
  ctx.lineTo(cx - (capOuterR - 4) * v.scale, sy(v, 7));
  ctx.stroke();

  // 火孔（顶面小孔，按几何位置投影；z 深度压缩到椭圆纵向）
  const geoms = computeAllRings(burner);
  const ringRes = { outer: result.rings.outer, inner: result.rings.inner };
  for (const ring of ['outer', 'inner'] as const) {
    const geom = geoms[ring];
    const rr = ringRes[ring];
    for (const hp of geom.positions) {
      const px = sx(v, hp.x);
      // z 深度映射到火盖椭圆的纵向小幅偏移，制造透视
      const py = yCapTop + 2 + (hp.z / Math.max(1, geom.radius)) * Math.max(2.5, 4.5 * v.scale * 0.5);
      const hr = Math.max(1.1, geom.layout.holeDiameter * v.scale * 0.42);
      ctx.fillStyle = 'rgba(8,10,15,0.95)';
      ctx.beginPath();
      ctx.ellipse(px, py, hr * 1.25, hr * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      // 孔口预热辉光（工况颜色的微弱反光）
      ctx.fillStyle = rgb(rr.palette.glow, 0.35 + 0.25 * rr.intensity);
      ctx.beginPath();
      ctx.ellipse(px, py, hr * 0.7, hr * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 环半径标注（仅舞台调试感，照片模式不画）
}

interface TongueOpts {
  time: number;
  /** 动画闪烁强度 0=静态（照片/掩码） */
  animate: boolean;
}

/** 绘制单个火焰舌（外焰 + 内焰锥），使用 additive 混合 */
function drawTongue(
  ctx: CanvasRenderingContext2D,
  v: SceneView,
  xMM: number,
  zMM: number,
  ringR: number,
  ringIndex: number,
  holeIndex: number,
  rr: SimResult['rings']['outer'],
  holeDiameter: number,
  tiltRad: number,
  opts: TongueOpts,
): void {
  const seed = hash01(holeIndex * 3.1 + ringIndex * 97.0);
  const depth = clamp01((-zMM + ringR) / (2 * ringR)); // 1=前排(近相机 -z)
  const flick = opts.animate
    ? 1 + 0.07 * Math.sin(opts.time * 9.0 + holeIndex * 1.71 + ringIndex) + 0.04 * Math.sin(opts.time * 21.0 + holeIndex * 0.63)
    : 1 + 0.05 * Math.sin(holeIndex * 1.71 + ringIndex);
  const hMM = rr.flameHeight * (0.8 + 0.34 * seed) * (0.82 + 0.18 * depth) * flick;
  const hPx = hMM * v.scale;

  // 风偏（按焰高比例）+ 倾角沿屏幕 x 的分量
  const windLeanMM = rr.bendX * Math.pow(hMM / Math.max(1, rr.flameHeight), 1.25);
  const theta = Math.atan2(zMM, xMM);
  const tiltLeanMM = hMM * Math.sin(tiltRad) * Math.cos(theta);
  const leanPx = (windLeanMM + tiltLeanMM) * v.scale;

  const bx = sx(v, xMM);
  const by = sy(v, 1.5);
  const baseHW = Math.max(1.6, holeDiameter * v.scale * 0.85);
  const midHW = baseHW * (1.25 + 0.5 * seed);
  const tipX = bx + leanPx;
  const tipY = by - hPx;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 外焰舌
  const gOuter = ctx.createLinearGradient(bx, by, tipX, tipY);
  const yMix = rr.palette.yellowMix;
  gOuter.addColorStop(0, rgb(rr.palette.inner, 0.85 * rr.intensity));
  gOuter.addColorStop(0.35, rgb(rr.palette.outer, 0.5 * rr.intensity));
  gOuter.addColorStop(0.8, rgb(rr.palette.tip, 0.22 + 0.25 * yMix));
  gOuter.addColorStop(1, rgb(rr.palette.tip, 0.02));
  ctx.fillStyle = gOuter;
  ctx.beginPath();
  ctx.moveTo(bx - baseHW, by);
  ctx.quadraticCurveTo(bx - midHW + leanPx * 0.25, by - hPx * 0.55, tipX, tipY);
  ctx.quadraticCurveTo(bx + midHW + leanPx * 0.25, by - hPx * 0.55, bx + baseHW, by);
  ctx.closePath();
  ctx.fill();

  // 内焰锥（明亮、较短）
  const ihMM = rr.innerHeight * (0.85 + 0.3 * seed) * flick * (1 - 0.3 * rr.palette.yellowMix);
  const ihPx = Math.max(3, ihMM * v.scale);
  const iTipX = bx + leanPx * (ihMM / hMM) * 0.9;
  const iTipY = by - ihPx;
  const iHW = baseHW * 0.42;
  const gInner = ctx.createLinearGradient(bx, by, iTipX, iTipY);
  gInner.addColorStop(0, rgb(rr.palette.core, 0.95));
  gInner.addColorStop(0.6, rgb(rr.palette.inner, 0.7));
  gInner.addColorStop(1, rgb(rr.palette.inner, 0.05));
  ctx.fillStyle = gInner;
  ctx.beginPath();
  ctx.moveTo(bx - iHW, by);
  ctx.quadraticCurveTo(bx - iHW * 1.2 + (iTipX - bx) * 0.3, by - ihPx * 0.5, iTipX, iTipY);
  ctx.quadraticCurveTo(bx + iHW * 1.2 + (iTipX - bx) * 0.3, by - ihPx * 0.5, bx + iHW, by);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/** 绘制全部火焰（两个环的所有火孔焰舌 + 环向辉光） */
export function paintFlames(
  ctx: CanvasRenderingContext2D,
  v: SceneView,
  burner: BurnerSpec,
  result: SimResult,
  time: number,
  animate: boolean,
): void {
  const geoms = computeAllRings(burner);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 环向整体辉光
  for (const ring of ['outer', 'inner'] as const) {
    const rr = result.rings[ring];
    const geom = geoms[ring];
    const glowR = (geom.radius + rr.flameHeight * 0.35) * v.scale;
    const gx = v.baseX;
    const gy = sy(v, rr.flameHeight * 0.32);
    const gg = ctx.createRadialGradient(gx, gy, 4, gx, gy, Math.max(40, glowR));
    gg.addColorStop(0, rgb(rr.palette.glow, 0.2 * rr.intensity));
    gg.addColorStop(0.55, rgb(rr.palette.glow, 0.07));
    gg.addColorStop(1, rgb(rr.palette.glow, 0));
    ctx.fillStyle = gg;
    ctx.fillRect(gx - glowR, gy - glowR, glowR * 2, glowR * 2);
  }
  ctx.restore();

  // 按深度排序：后排(z 大)先画，前排后画
  const tongues: Array<{ ring: 'outer' | 'inner'; idx: number; x: number; z: number }> = [];
  (['outer', 'inner'] as const).forEach((ring) => {
    geoms[ring].positions.forEach((hp, idx) => tongues.push({ ring, idx, x: hp.x, z: hp.z }));
  });
  tongues.sort((a, b) => b.z - a.z);

  for (const t of tongues) {
    const geom = geoms[t.ring];
    const hp = geom.positions[t.idx];
    const rr = result.rings[t.ring];
    drawTongue(ctx, v, hp.x, hp.z, geom.radius, t.ring === 'outer' ? 0 : 1, t.idx, rr, geom.layout.holeDiameter, (geom.layout.tilt * Math.PI) / 180, {
      time,
      animate,
    });
  }
}

/** 完整场景（背景+硬件+火焰），用于照片生成/静态导出 */
export function paintFullScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  burner: BurnerSpec,
  result: SimResult,
  time = 0,
  photo = false,
): SceneView {
  const v = computeView(w, h);
  paintBackground(ctx, v, photo);
  paintHardware(ctx, v, burner, result);
  paintFlames(ctx, v, burner, result, time, false);
  return v;
}

/**
 * 从已绘制的仿真画布提取火焰掩码（供对比评分）。
 * 蓝色焰：B 显著高于 R 且较亮；黄焰：R/G 高、B 低。
 * 返回与画布同尺寸的 0/1 Uint8Array。
 */
export function extractFlameMask(ctx: CanvasRenderingContext2D, w: number, h: number, threshold = 0): Uint8Array {
  const img = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  const t = threshold; // -1..1 灵敏度偏移
  for (let i = 0; i < w * h; i++) {
    const r = img[i * 4];
    const g = img[i * 4 + 1];
    const b = img[i * 4 + 2];
    const a = img[i * 4 + 3];
    if (a < 24) continue;
    const blueFlame = b > 90 && b - r > 18 + t * 40 && g > 60;
    const yellowFlame = r > 170 && g > 110 && r - b > 50 - t * 40 && g - b > 25;
    const brightCore = r > 200 && g > 200 && b > 180;
    if (blueFlame || yellowFlame || brightCore) mask[i] = 1;
  }
  return mask;
}

/** 两张掩码的 IoU（同尺寸） */
export function maskIoU(a: Uint8Array, b: Uint8Array): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] || b[i]) union++;
    if (a[i] && b[i]) inter++;
  }
  return union === 0 ? 0 : inter / union;
}
