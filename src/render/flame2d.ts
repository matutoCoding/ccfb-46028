// ============================================================
// Canvas2D 火焰绘制：
//  - paintFlameElevation：正立面火焰图，用于实测照片叠加对比、
//    合成"实测照片"与记录详情（与物理结果同参数、同配色）；
//  - paintFlameViewport2D：WebGPU 不可用时的轨道相机降级渲染，
//    用 camera.projectPoint 与 WGSL 路径保持同一套世界坐标。
// 所有舌形扰动由索引哈希 + 时间相位决定，不使用 Math.random。
// ============================================================
import type { SimResult } from '../core/types';
import { cameraBasis, projectPoint, type CameraState } from './camera';
import { clamp } from '../core/rng';

/** 确定性 0..1 哈希 */
export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export interface FlamePalette {
  outerLow: [number, number, number];
  outerHigh: [number, number, number];
  coreLow: [number, number, number];
  coreHigh: [number, number, number];
}

/** 黄焰因子 → 配色（与 WGSL 垂直门控一致：根部保蓝、中上部转黄） */
export function flamePalette(yellow: number): FlamePalette {
  const Y = clamp(yellow, 0, 1);
  const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
  return {
    // 根部（outerLow）只轻微暖化，避免蓝橙混出紫调
    outerLow: mix([13, 56, 242], [255, 120, 16], Y * 0.45),
    // 中上部（outerHigh）充分转向黄橙
    outerHigh: mix([56, 140, 255], [255, 209, 70], Math.min(1, Y * 1.12)),
    coreLow: mix([115, 184, 255], [255, 224, 160], Y * 0.3),
    coreHigh: [240, 248, 255],
  };
}

const rgba = (c: [number, number, number], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export interface ElevationOptions {
  /** 动画时间秒（静态对比/照片合成传固定值） */
  time?: number;
  /** 仅画轮廓（叠加对比用） */
  outlineOnly?: boolean;
  outlineColor?: string;
  /** 对齐变换（叠加控件）：dx/dy 为画布比例，scaleMul 缩放 */
  align?: { dx: number; dy: number; scaleMul: number };
  /** 是否画炉头底座 */
  drawBurner?: boolean;
}

/**
 * 正立面火焰图：画布坐标 → 世界 mm 的映射自适应内容。
 * 火焰/炉头全部来自 result（确定性）。
 */
export function paintFlameElevation(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  result: SimResult,
  opts: ElevationOptions = {},
): void {
  const time = opts.time ?? 1.37;
  const align = opts.align ?? { dx: 0, dy: 0, scaleMul: 1 };
  const v = result.visual;
  const pal = flamePalette(v.yellowFactor);

  const rootY = v.liftGap - v.flashbackDepth;
  const maxTip = rootY + v.outerHeight + 18;
  const halfW = result.burner.outerDiameter / 2 + Math.abs(v.tipDriftMm) + 26;
  const s = Math.min((H * 0.66) / maxTip, (W * 0.86) / (halfW * 2)) * align.scaleMul;
  const cx = W / 2 + align.dx * W;
  const baseY = H * 0.86 + align.dy * H;
  const X = (xMm: number) => cx + xMm * s;
  const Y = (yMm: number) => baseY - yMm * s;

  ctx.clearRect(0, 0, W, H);

  if (opts.drawBurner !== false) {
    drawElevationBurner(ctx, W, H, result, cx, baseY, s, X, Y);
  }

  ctx.save();
  ctx.globalCompositeOperation = opts.outlineOnly ? 'source-over' : 'lighter';

  // 从外环到内环绘制（内环在上层）
  const ordered = [...result.rings].sort((a, b) => b.radius - a.radius);
  for (const rr of ordered) {
    const spec = result.burner.rings.find((r) => r.id === rr.ringId);
    if (!spec) continue;
    const K = Math.min(spec.holeCount, 46);
    for (let k = 0; k < K; k++) {
      // 用孔序号映射到整圈方位（正立面投影前后重叠形成焰幕）
      const a = (k / K) * Math.PI * 2 + (rr.radius % 7);
      const xWorld = rr.radius * Math.sin(a);
      const zWorld = rr.radius * Math.cos(a);
      const jitter = 0.86 + 0.26 * hash01(k * 13.7 + rr.radius * 3.1 + spec.holeDiameter * 7);
      const flick = 1 + 0.07 * Math.sin(time * (5 + v.flicker * 9) + k * 1.7 + rr.radius);
      const tongueH = rr.flameHeight * jitter * flick;
      // 风偏（正立面只体现 x 分量）
      const windX = v.windVec[0];
      const tiltX = Math.tan((spec.tiltAngle * Math.PI) / 180) * tongueH * 0.5;
      const baseX = xWorld;
      const tipX = xWorld + windX * v.tipDriftMm * Math.pow(jitter, 1) + tiltX * 0.4;
      const rootScreenY = Y(rootY);
      const tipScreenY = Y(rootY + tongueH);
      const baseScreenX = X(baseX);
      const tipScreenX = X(tipX);
      const wBase = Math.max(1.2, spec.holeDiameter * s * 0.9);
      const wMid = Math.max(2, spec.holeDiameter * s * 2.1 + tongueH * s * 0.05);

      if (opts.outlineOnly) {
        ctx.beginPath();
        ctx.moveTo(baseScreenX - wBase, rootScreenY);
        ctx.quadraticCurveTo(
          (baseScreenX + tipScreenX) / 2 - wMid,
          (rootScreenY + tipScreenY) / 2,
          tipScreenX,
          tipScreenY,
        );
        ctx.quadraticCurveTo(
          (baseScreenX + tipScreenX) / 2 + wMid,
          (rootScreenY + tipScreenY) / 2 + 6,
          baseScreenX + wBase,
          rootScreenY,
        );
        ctx.closePath();
        ctx.strokeStyle = opts.outlineColor ?? 'rgba(125,211,252,0.9)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        const grad = ctx.createLinearGradient(baseScreenX, rootScreenY, tipScreenX, tipScreenY);
        const yT = clamp(tongueH / Math.max(v.outerHeight, 1), 0, 1);
        grad.addColorStop(0, rgba(pal.coreLow, 0.85));
        grad.addColorStop(0.18, rgba(pal.outerLow, 0.72));
        grad.addColorStop(0.62, rgba(pal.outerHigh, 0.42));
        grad.addColorStop(1, rgba(pal.outerHigh, 0.02));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(baseScreenX - wBase, rootScreenY);
        ctx.bezierCurveTo(
          baseScreenX - wMid,
          rootScreenY - tongueH * s * 0.35,
          tipScreenX - wMid * 0.5,
          tipScreenY + tongueH * s * 0.18,
          tipScreenX,
          tipScreenY,
        );
        ctx.bezierCurveTo(
          tipScreenX + wMid * 0.5,
          tipScreenY + tongueH * s * 0.18,
          baseScreenX + wMid,
          rootScreenY - tongueH * s * 0.3,
          baseScreenX + wBase,
          rootScreenY,
        );
        ctx.closePath();
        ctx.fill();

        // 亮内锥
        const hc = Math.max(rr.coneHeight, tongueH * 0.18);
        const cg = ctx.createLinearGradient(baseScreenX, rootScreenY, baseScreenX, Y(rootY + hc));
        cg.addColorStop(0, rgba(pal.coreHigh, 0.95));
        cg.addColorStop(0.5, rgba(pal.coreLow, 0.55));
        cg.addColorStop(1, rgba(pal.coreLow, 0));
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(baseScreenX - wBase * 0.7, rootScreenY);
        ctx.quadraticCurveTo(baseScreenX - wBase * 1.6, Y(rootY + hc * 0.55), baseScreenX, Y(rootY + hc));
        ctx.quadraticCurveTo(baseScreenX + wBase * 1.6, Y(rootY + hc * 0.55), baseScreenX + wBase * 0.7, rootScreenY);
        ctx.closePath();
        ctx.fill();
        void zWorld;
        void yT;
      }
    }
  }
  ctx.restore();
}

/** 正立面炉头底座（照片叠加/合成照片用） */
function drawElevationBurner(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  result: SimResult,
  cx: number,
  baseY: number,
  s: number,
  X: (x: number) => number,
  Y: (y: number) => number,
): void {
  const od = result.burner.outerDiameter;
  const wPx = od * s;
  const bodyH = Math.max(10, 16 * s);
  // 台面阴影
  ctx.save();
  const sh = ctx.createRadialGradient(cx, baseY + bodyH * 0.9, 4, cx, baseY + bodyH * 0.9, wPx * 0.75);
  sh.addColorStop(0, 'rgba(0,0,0,0.55)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(cx - wPx, baseY - 10, wPx * 2, bodyH * 2.4);
  ctx.restore();

  // 炉头主体
  const bodyGrad = ctx.createLinearGradient(0, baseY - 4, 0, baseY + bodyH);
  bodyGrad.addColorStop(0, '#6b7280');
  bodyGrad.addColorStop(0.35, '#3f4652');
  bodyGrad.addColorStop(1, '#1c212b');
  ctx.fillStyle = bodyGrad;
  roundRect(ctx, cx - wPx / 2, baseY - 2 * s, wPx, bodyH, 6 * s);
  ctx.fill();

  // 顶面（椭圆俯视感）
  const topRy = Math.max(3, od * 0.16 * s);
  const topGrad = ctx.createRadialGradient(cx, baseY, topRy * 0.2, cx, baseY, wPx / 2);
  topGrad.addColorStop(0, '#8b95a5');
  topGrad.addColorStop(0.7, '#4b5563');
  topGrad.addColorStop(1, '#2b313c');
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, wPx / 2, topRy, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(203,213,225,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 各环火孔（正立面可见前半弧）
  for (const rr of result.rings) {
    const spec = result.burner.rings.find((r) => r.id === rr.ringId);
    if (!spec) continue;
    const rx = rr.radius * s;
    const ry = Math.max(2, rr.radius * 0.16 * s);
    // 环脊
    ctx.strokeStyle = 'rgba(148,163,184,0.5)';
    ctx.lineWidth = Math.max(1.5, spec.holeDiameter * s * 0.5);
    ctx.beginPath();
    ctx.ellipse(cx, baseY, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 孔
    for (let k = 0; k < spec.holeCount; k++) {
      const a = (k / spec.holeCount) * Math.PI * 2;
      const px = cx + Math.sin(a) * rx;
      const py = baseY + Math.cos(a) * ry * 0.9;
      const hr = Math.max(0.8, spec.holeDiameter * s * 0.42);
      ctx.fillStyle = 'rgba(8,11,18,0.95)';
      ctx.beginPath();
      ctx.ellipse(px, py, hr, hr * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  void W;
  void H;
  void X;
  void Y;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** WebGPU 不可用时的轨道视角 Canvas2D 火焰降级渲染 */
export function paintFlameViewport2D(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  result: SimResult,
  cam: CameraState,
  time: number,
): void {
  ctx.clearRect(0, 0, W, H);
  const basis = cameraBasis(cam);
  const v = result.visual;
  const pal = flamePalette(v.yellowFactor);
  const rootY = v.liftGap - v.flashbackDepth;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const ordered = [...result.rings].sort((a, b) => b.radius - a.radius);
  for (const rr of ordered) {
    const spec = result.burner.rings.find((r) => r.id === rr.ringId);
    if (!spec) continue;
    const K = 26;
    for (let k = 0; k < K; k++) {
      const a = (k / K) * Math.PI * 2 + rr.radius * 0.13;
      const jitter = 0.85 + 0.3 * hash01(k * 9.1 + rr.radius);
      const flick = 1 + 0.08 * Math.sin(time * (5 + v.flicker * 9) + k * 2.1);
      const h = rr.flameHeight * jitter * flick;
      const bx = rr.radius * Math.sin(a);
      const bz = rr.radius * Math.cos(a);
      const tx = bx + v.windVec[0] * v.tipDriftMm + Math.tan((spec.tiltAngle * Math.PI) / 180) * h * 0.4;
      const tz = bz + v.windVec[1] * v.tipDriftMm;
      const p0 = projectPoint([bx, rootY, bz], cam, W, H, basis);
      const p1 = projectPoint([tx, rootY + h, tz], cam, W, H, basis);
      if (!p0.visible || !p1.visible) continue;
      const w0 = Math.max(1.5, spec.holeDiameter * p0.scale * 0.8);
      const w1 = Math.max(2.5, spec.holeDiameter * p1.scale * 1.8 + h * p1.scale * 0.05);
      const grad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
      grad.addColorStop(0, rgba(pal.coreLow, 0.8));
      grad.addColorStop(0.25, rgba(pal.outerLow, 0.6));
      grad.addColorStop(0.7, rgba(pal.outerHigh, 0.35));
      grad.addColorStop(1, rgba(pal.outerHigh, 0.02));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p0.x - w0, p0.y);
      ctx.quadraticCurveTo((p0.x + p1.x) / 2 - w1, (p0.y + p1.y) / 2, p1.x, p1.y);
      ctx.quadraticCurveTo((p0.x + p1.x) / 2 + w1, (p0.y + p1.y) / 2 + 4, p0.x + w0, p0.y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}
