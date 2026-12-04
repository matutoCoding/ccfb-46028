// ============================================================
// Canvas2D 场景绘制：
//  paintBurnerScene —— 轨道相机下的炉头/台面（WebGPU 火焰层之下），
//    所有圆环/火孔用 camera.projectPoint 投影，与 WGSL 射线相机对齐；
//  paintTopView —— 火孔布置页的俯视排布图（孔/槽/倾角箭头/尺寸）。
// ============================================================
import type { Burner } from '../core/types';
import { cameraBasis, projectPoint, type CameraState } from './camera';

/** 采样 XZ 平面上的圆为投影点序列 */
function projectedCircle(
  ctx: CanvasRenderingContext2D,
  Rmm: number,
  yMm: number,
  cam: CameraState,
  W: number,
  H: number,
  seg = 72,
): { x: number; y: number; scale: number }[] {
  const basis = cameraBasis(cam);
  const pts: { x: number; y: number; scale: number }[] = [];
  for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * Math.PI * 2;
    const p = projectPoint([Rmm * Math.sin(a), yMm, Rmm * Math.cos(a)], cam, W, H, basis);
    pts.push({ x: p.x, y: p.y, scale: p.scale });
  }
  return pts;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], close = true): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (close) ctx.closePath();
}

export interface SceneOptions {
  showPot?: boolean;
  potDiameter?: number;
  potGap?: number;
  /** 背景色调变体 */
  background?: 'lab' | 'plain';
}

export interface BurnerSceneLike {
  outerDiameter: number;
  rings: Burner['rings'];
}

export function paintBurnerScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  burner: BurnerSceneLike,
  cam: CameraState,
  opts: SceneOptions = {},
): void {
  // ---- 背景 ----
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  if (opts.background === 'plain') {
    bg.addColorStop(0, '#101522');
    bg.addColorStop(1, '#0a0d16');
  } else {
    bg.addColorStop(0, '#0d1322');
    bg.addColorStop(0.55, '#0a0f1c');
    bg.addColorStop(1, '#06080f');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const basis = cameraBasis(cam);
  const center = projectPoint([0, 0, 0], cam, W, H, basis);
  const bodyR = burner.outerDiameter / 2;

  // ---- 台面（炉头下方大圆面）----
  const stovePts = projectedCircle(ctx, bodyR * 2.6, -20, cam, W, H, 80);
  const stoveGrad = ctx.createRadialGradient(center.x, center.y + 10, 10, center.x, center.y + 10, bodyR * 2.6 * center.scale);
  stoveGrad.addColorStop(0, 'rgba(30,41,59,0.9)');
  stoveGrad.addColorStop(0.7, 'rgba(15,23,42,0.75)');
  stoveGrad.addColorStop(1, 'rgba(2,6,23,0)');
  tracePath(ctx, stovePts);
  ctx.fillStyle = stoveGrad;
  ctx.fill();

  // ---- 炉头圆柱主体（底圈 + 顶圈 ribbon）----
  const topPts = projectedCircle(ctx, bodyR * 0.98, 0, cam, W, H, 72);
  const botPts = projectedCircle(ctx, bodyR * 0.98, -16, cam, W, H, 72);
  ctx.beginPath();
  ctx.moveTo(topPts[0].x, topPts[0].y);
  for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i].x, topPts[i].y);
  for (let i = botPts.length - 1; i >= 0; i--) ctx.lineTo(botPts[i].x, botPts[i].y);
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(0, center.y - 40, 0, center.y + 60);
  bodyGrad.addColorStop(0, '#5b6577');
  bodyGrad.addColorStop(0.5, '#333b4a');
  bodyGrad.addColorStop(1, '#171c27');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 顶面
  tracePath(ctx, topPts);
  const topGrad = ctx.createRadialGradient(center.x, center.y - 6, 4, center.x, center.y, bodyR * center.scale);
  topGrad.addColorStop(0, '#9aa6ba');
  topGrad.addColorStop(0.55, '#525d70');
  topGrad.addColorStop(1, '#2a3140');
  ctx.fillStyle = topGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,232,240,0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // ---- 各环脊 + 火孔 ----
  for (const ring of burner.rings) {
    if (!ring.enabled) continue;
    const ringPts = projectedCircle(ctx, ring.radius, 1.5, cam, W, H, 72);
    tracePath(ctx, ringPts);
    ctx.strokeStyle = 'rgba(148,163,184,0.55)';
    ctx.lineWidth = Math.max(1.5, ring.holeDiameter * center.scale * 0.55);
    ctx.stroke();

    for (let k = 0; k < ring.holeCount; k++) {
      const a = (k / ring.holeCount) * Math.PI * 2;
      const p = projectPoint([ring.radius * Math.sin(a), 2, ring.radius * Math.cos(a)], cam, W, H, basis);
      if (!p.visible) continue;
      const hr = Math.max(0.9, ring.holeDiameter * 0.5 * p.scale);
      ctx.fillStyle = 'rgba(5,8,15,0.96)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, hr, hr * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(203,213,225,0.25)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }

  // ---- 中心帽 + 点火针/热电偶 ----
  const innerR = burner.rings.filter((r) => r.enabled).reduce((m, r) => Math.min(m, r.radius), bodyR * 0.3);
  const capPts = projectedCircle(ctx, Math.max(8, innerR * 0.45), 3, cam, W, H, 48);
  tracePath(ctx, capPts);
  ctx.fillStyle = '#232a38';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.4)';
  ctx.stroke();

  const outRing = burner.rings.filter((r) => r.enabled).sort((a, b) => b.radius - a.radius)[0];
  if (outRing) {
    const ignA = 2.3;
    const ign = projectPoint(
      [(outRing.radius + 7) * Math.sin(ignA), 6, (outRing.radius + 7) * Math.cos(ignA)],
      cam,
      W,
      H,
      basis,
    );
    if (ign.visible) {
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(ign.x, ign.y, Math.max(2, 2.6 * ign.scale), 0, Math.PI * 2);
      ctx.fill();
    }
    const tcA = 0.85;
    const tc = projectPoint(
      [(outRing.radius + 7) * Math.sin(tcA), 6, (outRing.radius + 7) * Math.cos(tcA)],
      cam,
      W,
      H,
      basis,
    );
    if (tc.visible) {
      ctx.fillStyle = '#d9a441';
      ctx.beginPath();
      ctx.arc(tc.x, tc.y, Math.max(1.8, 2.2 * tc.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- 可选锅底轮廓 ----
  if (opts.showPot && opts.potDiameter) {
    const pr = opts.potDiameter / 2;
    const py = opts.potGap ?? 60;
    const potPts = projectedCircle(ctx, pr, py, cam, W, H, 80);
    tracePath(ctx, potPts);
    const potGrad = ctx.createRadialGradient(center.x, center.y - py * center.scale * 0.3, 10, center.x, center.y, pr * center.scale);
    potGrad.addColorStop(0, 'rgba(71,85,105,0.55)');
    potGrad.addColorStop(1, 'rgba(15,23,42,0.35)');
    ctx.fillStyle = potGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(226,232,240,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 锅沿
    const rimPts = projectedCircle(ctx, pr + 3, py + 2, cam, W, H, 80);
    tracePath(ctx, rimPts);
    ctx.strokeStyle = 'rgba(203,213,225,0.35)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

// ============================================================
// 火孔布置俯视图
// ============================================================
export interface TopViewOptions {
  selectedRingId?: string;
  showDimensions?: boolean;
  compact?: boolean;
}

export function paintTopView(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  burner: Burner,
  opts: TopViewOptions = {},
): void {
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0c1220');
  bg.addColorStop(1, '#080b14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const cx = W / 2;
  const cy = H / 2;
  const fitR = Math.min(W, H) / 2 - (opts.compact ? 10 : 34);
  const s = fitR / (burner.outerDiameter / 2 + 6);

  // 网格
  ctx.strokeStyle = 'rgba(148,163,184,0.07)';
  ctx.lineWidth = 1;
  const gridStep = 20 * s;
  for (let x = cx % gridStep; x < W; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = cy % gridStep; y < H; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 炉头外圆
  ctx.beginPath();
  ctx.arc(cx, cy, burner.outerDiameter / 2 * s, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(51,65,85,0.35)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();

  for (const ring of burner.rings) {
    const selected = opts.selectedRingId === ring.id;
    const R = ring.radius * s;
    // 分布圆
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = selected ? 'rgba(56,189,248,0.9)' : 'rgba(148,163,184,0.4)';
    ctx.lineWidth = selected ? 2 : 1.2;
    ctx.setLineDash(selected ? [6, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);

    // 火孔
    for (let k = 0; k < ring.holeCount; k++) {
      const a = (k / ring.holeCount) * Math.PI * 2;
      const hx = cx + Math.sin(a) * R;
      const hy = cy - Math.cos(a) * R; // 俯视图 y 向上为 -screenY
      if (ring.holeShape === 'slot' && ring.slotLength) {
        const lw = ring.slotLength * s;
        const ww = ring.holeDiameter * s;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(a); // 切向（沿圆周）
        ctx.fillStyle = 'rgba(2,6,16,0.95)';
        ctx.strokeStyle = selected ? 'rgba(125,211,252,0.9)' : 'rgba(203,213,225,0.5)';
        ctx.lineWidth = 0.8;
        roundRectPath(ctx, -lw / 2, -ww / 2, lw, ww, ww / 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        const hr = Math.max(1.1, (ring.holeDiameter / 2) * s);
        ctx.beginPath();
        ctx.arc(hx, hy, hr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(2,6,16,0.95)';
        ctx.fill();
        ctx.strokeStyle = selected ? 'rgba(125,211,252,0.95)' : 'rgba(203,213,225,0.45)';
        ctx.lineWidth = selected ? 1.2 : 0.7;
        ctx.stroke();
      }
    }

    // 倾角箭头（选中环）
    if (selected && Math.abs(ring.tiltAngle) > 0.1) {
      const dir = ring.tiltAngle > 0 ? 1 : -1;
      const arrowLen = Math.min(26, 6 + Math.abs(ring.tiltAngle) * 1.1) * (opts.compact ? 0.7 : 1);
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = '#fbbf24';
      ctx.lineWidth = 2;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const ux = Math.sin(a);
        const uy = -Math.cos(a);
        const x0 = cx + ux * R;
        const y0 = cy + uy * R;
        const x1 = x0 + ux * arrowLen * dir;
        const y1 = y0 + uy * arrowLen * dir;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        // 箭头头部
        const ang = Math.atan2(y1 - y0, x1 - x0);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - 7 * Math.cos(ang - 0.4), y1 - 7 * Math.sin(ang - 0.4));
        ctx.lineTo(x1 - 7 * Math.cos(ang + 0.4), y1 - 7 * Math.sin(ang + 0.4));
        ctx.closePath();
        ctx.fill();
      }
    }

    // 环名标签
    if (!opts.compact) {
      ctx.fillStyle = selected ? '#7dd3fc' : 'rgba(226,232,240,0.75)';
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${ring.name} R${ring.radius} · ${ring.holeCount}孔`, cx, cy - R - 8);
    }
  }

  // 中心
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(3, 6 * s), 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(148,163,184,0.6)';
  ctx.fill();

  // 外径尺寸
  if (opts.showDimensions !== false && !opts.compact) {
    const y = H - 16;
    const x1 = cx - (burner.outerDiameter / 2) * s;
    const x2 = cx + (burner.outerDiameter / 2) * s;
    ctx.strokeStyle = 'rgba(125,211,252,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y - 5);
    ctx.lineTo(x1, y + 5);
    ctx.moveTo(x2, y - 5);
    ctx.lineTo(x2, y + 5);
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`炉头外径 Φ${burner.outerDiameter} mm`, cx, y - 7);
  }
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
