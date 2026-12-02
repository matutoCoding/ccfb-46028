// Canvas2D 火焰场景渲染：3/4 透视投影的炉头 + 内外焰 + 风偏 + 锅底
// 同时作为 WebGPU 不可用时的回退渲染器、记录缩略图与合成标定照片的绘制内核。
import type { SimParams, SimulationResult, RingResult } from '../core/types';
import { clamp } from '../core/rng';

export interface CameraState {
  yaw: number;
  pitch: number;
  zoom: number;
}
export const DEFAULT_CAMERA: CameraState = { yaw: 0.62, pitch: 0.36, zoom: 1 };

export interface RenderFrame {
  params: SimParams;
  result: SimulationResult;
  time: number;
  camera: CameraState;
  showPot: boolean;
}

interface P {
  x: number;
  y: number;
  d: number;
}

type Projector = ((x: number, y: number, z: number) => P) & { scale: number; pitchSin: number };

function makeProjector(W: number, H: number, cam: CameraState): Projector {
  const s = Math.min(W / 330, H / 250) * cam.zoom;
  const cx = W / 2;
  const cy = H * 0.64;
  const cyaw = Math.cos(cam.yaw);
  const syaw = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const fn = ((x: number, y: number, z: number): P => {
    const x1 = x * cyaw + z * syaw;
    const z1 = -x * syaw + z * cyaw;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    return { x: cx + x1 * s, y: cy - y2 * s, d: z2 };
  }) as Projector;
  fn.scale = s;
  fn.pitchSin = sp;
  return fn;
}

type RGB = [number, number, number];
function mix(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}
function rgba(c: RGB, a: number): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
/** 确定性伪随机（按索引），保证同参数同帧形态一致 */
function hash01(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const PORT_Y = 5; // 火孔平面世界高度 mm

function flamePalette(yMix: number, regime: string) {
  const hotBlue: RGB = [176, 222, 255];
  const hotYellow: RGB = [255, 246, 214];
  const midBlue: RGB = [58, 140, 255];
  const midYellow: RGB = [255, 190, 44];
  const tipBlue: RGB = [26, 74, 214];
  const tipYellow: RGB = [236, 92, 12];
  let y = yMix;
  if (regime === 'flashback') y = Math.max(y, 0.15);
  return {
    hot: mix(hotBlue, hotYellow, y),
    mid: mix(midBlue, midYellow, y),
    tip: mix(tipBlue, tipYellow, y),
    glow: mix([64, 150, 255], [255, 150, 40], y),
  };
}

function drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number, f: RenderFrame) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0c1426');
  g.addColorStop(0.55, '#080d1a');
  g.addColorStop(1, '#05070e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 火焰环境辉光
  const pal = flamePalette(f.result.flame.yellowMix, f.result.regime);
  const rg = ctx.createRadialGradient(W / 2, H * 0.52, 10, W / 2, H * 0.52, Math.max(W, H) * 0.55);
  rg.addColorStop(0, rgba(pal.glow, f.result.regime === 'blue' ? 0.1 : 0.16));
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  // 地面/台面微光网格
  ctx.strokeStyle = 'rgba(90,120,180,0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const y = H * 0.72 + i * 22;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y + 6);
    ctx.stroke();
  }
}

function drawBurner(ctx: CanvasRenderingContext2D, W: number, H: number, f: RenderFrame, proj: ReturnType<typeof makeProjector>) {
  const { params } = f;
  const b = params.burner;
  const s = Math.min(W / 330, H / 250) * f.camera.zoom;
  const sp = Math.sin(f.camera.pitch);

  // 台面阴影
  const sh = proj(0, -15, 0);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.ellipse(sh.x, sh.y, b.bodyRadiusMm * 1.35 * s, b.bodyRadiusMm * 1.35 * sp * s + 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 炉头本体圆柱
  const top = proj(0, 2, 0);
  const bot = proj(0, -14, 0);
  const brx = b.bodyRadiusMm * s;
  const bry = b.bodyRadiusMm * sp * s;
  const bodyGrad = ctx.createLinearGradient(top.x - brx, 0, top.x + brx, 0);
  bodyGrad.addColorStop(0, '#232c42');
  bodyGrad.addColorStop(0.35, '#46536f');
  bodyGrad.addColorStop(0.55, '#5a6a8c');
  bodyGrad.addColorStop(0.8, '#2c3650');
  bodyGrad.addColorStop(1, '#1a2236');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(top.x - brx, top.y);
  ctx.lineTo(bot.x - brx, bot.y);
  ctx.ellipse(bot.x, bot.y, brx, bry, 0, Math.PI, 0, true);
  ctx.lineTo(top.x + brx, top.y);
  ctx.ellipse(top.x, top.y, brx, bry, 0, 0, Math.PI, true);
  ctx.closePath();
  ctx.fill();
  // 顶面
  const topGrad = ctx.createRadialGradient(top.x - brx * 0.3, top.y - bry * 0.4, 4, top.x, top.y, brx);
  topGrad.addColorStop(0, '#66759a');
  topGrad.addColorStop(0.6, '#39466a');
  topGrad.addColorStop(1, '#232c44');
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, brx, bry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,180,220,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 内外环管
  for (const ring of [b.outer, b.inner]) {
    const rc = proj(0, 3, 0);
    const rx = ring.radiusMm * s;
    const ry = ring.radiusMm * sp * s;
    const lw = Math.max(3, ring.widthMm * s * 0.95);
    const rg = ctx.createLinearGradient(rc.x, rc.y - ry, rc.x, rc.y + ry);
    rg.addColorStop(0, '#7d8db3');
    rg.addColorStop(0.45, '#4a587c');
    rg.addColorStop(1, '#232c46');
    ctx.strokeStyle = rg;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(rc.x, rc.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(200,216,255,0.22)';
    ctx.lineWidth = Math.max(1, lw * 0.18);
    ctx.beginPath();
    ctx.ellipse(rc.x, rc.y - lw * 0.12, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
  }

  // 火孔
  const ringResults = new Map(f.result.rings.map((r) => [r.id, r]));
  for (const ring of [b.outer, b.inner]) {
    if (!ring.enabled) continue;
    const rr = ringResults.get(ring.id);
    const N = ring.holeCount;
    const phase = ring.id === 'inner' ? Math.PI / N : 0;
    for (let i = 0; i < N; i++) {
      const two = ring.rows === 2;
      const row = two ? i % 2 : 0;
      const perRow = two ? Math.ceil(N / 2) : N;
      const ai = two
        ? (Math.floor(i / 2) / perRow) * Math.PI * 2 + (row ? Math.PI / perRow : 0) + phase
        : (i / N) * Math.PI * 2 + phase;
      const rPos = ring.radiusMm + (two ? (row ? ring.widthMm * 0.22 : -ring.widthMm * 0.22) : 0);
      const p = proj(rPos * Math.cos(ai), PORT_Y + 1.5, rPos * Math.sin(ai));
      const hr = clamp(ring.holeDiameterMm * 0.5 * s * 0.85, 1.1, 5.5);
      const flashHot = rr?.regime === 'flashback' && hash01(i + params.seed) > 0.45;
      ctx.fillStyle = flashHot ? 'rgba(255,110,30,0.85)' : '#04060c';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, hr, hr * sp + 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,170,210,0.3)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }
}

function drawFlames(ctx: CanvasRenderingContext2D, W: number, H: number, f: RenderFrame, proj: ReturnType<typeof makeProjector>) {
  const { params, result, time } = f;
  const s = Math.min(W / 330, H / 250) * f.camera.zoom;
  const pal = flamePalette(result.flame.yellowMix, result.regime);
  const ringResults = new Map(result.rings.map((r) => [r.id, r]));
  const rings = [params.burner.outer, params.burner.inner];

  // 整体辉光
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const spec of rings) {
    const rr = ringResults.get(spec.id);
    if (!rr || !rr.enabled) continue;
    const mid = proj(0, rr.outerHeightMm * 0.42, 0);
    const rad = (spec.radiusMm + rr.outerHeightMm * 0.55) * s;
    const gg = ctx.createRadialGradient(mid.x, mid.y, 4, mid.x, mid.y, rad);
    const glowA = rr.regime === 'yellow' ? 0.22 : rr.regime === 'flashback' ? 0.16 : 0.13;
    gg.addColorStop(0, rgba(pal.glow, glowA));
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(mid.x - rad, mid.y - rad, rad * 2, rad * 2);
  }
  ctx.restore();

  // 外焰舌
  for (let ri = 0; ri < rings.length; ri++) {
    const spec = rings[ri];
    const rr = ringResults.get(spec.id);
    if (!rr || !rr.enabled) continue;
    const N = spec.holeCount;
    const phase = spec.id === 'inner' ? Math.PI / N : 0;
    const liftBase = rr.liftGapMm;
    const baseY = PORT_Y + 1.5 + liftBase;

    for (let i = 0; i < N; i++) {
      const two = spec.rows === 2;
      const row = two ? i % 2 : 0;
      const perRow = two ? Math.ceil(N / 2) : N;
      const ai = two
        ? (Math.floor(i / 2) / perRow) * Math.PI * 2 + (row ? Math.PI / perRow : 0) + phase
        : (i / N) * Math.PI * 2 + phase;
      const rPos = spec.radiusMm + (two ? (row ? spec.widthMm * 0.22 : -spec.widthMm * 0.22) : 0);
      const seedN = params.seed % 100000 + ri * 997 + i * 31;
      const varH = 0.78 + 0.42 * hash01(seedN);
      const flick =
        0.86 +
        0.14 * Math.sin(time * 5.2 + i * 1.31 + params.seed * 0.001) +
        0.07 * Math.sin(time * 10.7 + i * 2.3);
      const h = Math.max(6, rr.outerHeightMm * varH * flick);
      const tiltExtra = Math.tan((spec.tiltDeg * Math.PI) / 180) * h * 0.45;
      const hFrac = h / Math.max(rr.outerHeightMm, 1);
      const wx = rr.bendXMm * hFrac;
      const wz = rr.bendZMm * hFrac;
      const bx = rPos * Math.cos(ai);
      const bz = rPos * Math.sin(ai);
      const tipX = bx + Math.cos(ai) * tiltExtra + wx;
      const tipZ = bz + Math.sin(ai) * tiltExtra + wz;
      const tipY = baseY + h;

      const B = proj(bx, baseY, bz);
      const T = proj(tipX, tipY, tipZ);
      // 屏幕垂直方向（用于舌宽）
      const dx = T.x - B.x;
      const dy = T.y - B.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const w0 = clamp(spec.holeDiameterMm * 1.0 * s * 1.7, 3, 17) * (0.85 + 0.3 * hash01(seedN + 7));
      // 风/倾斜控制偏移
      const windScreen = proj(bx + wx * 0.5, baseY + h * 0.5, bz + wz * 0.5);
      const cx1 = B.x + dx * 0.3 + (windScreen.x - (B.x + dx * 0.5)) * 0.4;
      const cy1 = B.y + dy * 0.3;
      const cx2 = B.x + dx * 0.72 + (windScreen.x - (B.x + dx * 0.5)) * 0.7;
      const cy2 = B.y + dy * 0.72;

      const grad = ctx.createLinearGradient(B.x, B.y, T.x, T.y);
      const aBase = rr.regime === 'flashback' ? 0.6 : 0.5;
      grad.addColorStop(0, rgba(pal.hot, aBase));
      grad.addColorStop(0.2, rgba(pal.mid, 0.38));
      grad.addColorStop(0.6, rgba(pal.mid, 0.15));
      grad.addColorStop(1, rgba(pal.tip, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(B.x + nx * w0, B.y + ny * w0);
      ctx.bezierCurveTo(cx1 + nx * w0 * 0.9, cy1 + ny * w0 * 0.9, cx2 + nx * w0 * 0.35, cy2 + ny * w0 * 0.35, T.x, T.y);
      ctx.bezierCurveTo(cx2 - nx * w0 * 0.35, cy2 - ny * w0 * 0.35, cx1 - nx * w0 * 0.9, cy1 - ny * w0 * 0.9, B.x - nx * w0, B.y - ny * w0);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 内焰锥（明亮蓝白）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let ri = 0; ri < rings.length; ri++) {
    const spec = rings[ri];
    const rr = ringResults.get(spec.id);
    if (!rr || !rr.enabled) continue;
    const N = spec.holeCount;
    const phase = spec.id === 'inner' ? Math.PI / N : 0;
    const innerColor = mix([150, 214, 255], [255, 232, 160], rr.yellowMix * 0.3);
    for (let i = 0; i < N; i++) {
      const two = spec.rows === 2;
      const row = two ? i % 2 : 0;
      const perRow = two ? Math.ceil(N / 2) : N;
      const ai = two
        ? (Math.floor(i / 2) / perRow) * Math.PI * 2 + (row ? Math.PI / perRow : 0) + phase
        : (i / N) * Math.PI * 2 + phase;
      const rPos = spec.radiusMm + (two ? (row ? spec.widthMm * 0.22 : -spec.widthMm * 0.22) : 0);
      const flick = 0.9 + 0.1 * Math.sin(time * 7 + i * 1.9 + params.seed * 0.002);
      const h = rr.innerHeightMm * flick;
      const tiltExtra = Math.tan((spec.tiltDeg * Math.PI) / 180) * h * 0.4;
      const B = proj(rPos * Math.cos(ai), PORT_Y + 1.5 + rr.liftGapMm * 0.4, rPos * Math.sin(ai));
      const T = proj(
        (rPos + tiltExtra) * Math.cos(ai) + rr.bendXMm * 0.15,
        PORT_Y + 1.5 + rr.liftGapMm * 0.4 + h,
        (rPos + tiltExtra) * Math.sin(ai) + rr.bendZMm * 0.15,
      );
      const w0 = clamp(spec.holeDiameterMm * 0.72 * s * 1.5, 2, 10);
      const grad = ctx.createLinearGradient(B.x, B.y, T.x, T.y);
      grad.addColorStop(0, rgba(innerColor, 0.75));
      grad.addColorStop(0.55, rgba(mix(innerColor, pal.mid, 0.5), 0.32));
      grad.addColorStop(1, 'rgba(80,160,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(B.x - w0, B.y);
      ctx.quadraticCurveTo((B.x + T.x) / 2 - w0 * 0.4, (B.y + T.y) / 2, T.x, T.y);
      ctx.quadraticCurveTo((B.x + T.x) / 2 + w0 * 0.4, (B.y + T.y) / 2, B.x + w0, B.y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  // 回火：火孔处橙红闪烁
  if (result.regime === 'flashback') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const spec of rings) {
      const rr = ringResults.get(spec.id);
      if (!rr || !rr.enabled) continue;
      for (let i = 0; i < spec.holeCount; i += 2) {
        const ai = (i / spec.holeCount) * Math.PI * 2;
        const p = proj(spec.radiusMm * Math.cos(ai), PORT_Y + 2, spec.radiusMm * Math.sin(ai));
        const fl = 0.5 + 0.5 * Math.sin(time * 16 + i * 2.7);
        const rad = (6 + 8 * fl) * s * 0.5;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2);
        g.addColorStop(0, `rgba(255,120,30,${0.5 * fl + 0.2})`);
        g.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(p.x - rad * 2, p.y - rad * 2, rad * 4, rad * 4);
      }
    }
    ctx.restore();
  }
}

function drawPot(ctx: CanvasRenderingContext2D, f: RenderFrame, proj: Projector) {
  const { params, result } = f;
  const scale = proj.scale; // 每 mm 像素
  const sp = proj.pitchSin;
  const c = proj(0, params.potHeightMm, 0);
  const rx = params.potRadiusMm * scale;
  const ry = params.potRadiusMm * sp * scale;

  ctx.save();
  // 锅底受热辉光（按工况配色）
  const pal = flamePalette(result.flame.yellowMix, result.regime);
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();
  const hg = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, rx);
  hg.addColorStop(0, rgba(pal.glow, 0.5));
  hg.addColorStop(0.7, rgba(pal.glow, 0.18));
  hg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(c.x - rx, c.y - ry, rx * 2, ry * 2);
  // 金属锅底
  const mg = ctx.createLinearGradient(c.x, c.y - ry, c.x, c.y + ry);
  mg.addColorStop(0, 'rgba(90,104,138,0.92)');
  mg.addColorStop(0.5, 'rgba(46,56,82,0.94)');
  mg.addColorStop(1, 'rgba(24,31,50,0.96)');
  ctx.fillStyle = mg;
  // 只在边缘保留金属感：用复合覆盖中心辉光
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  // 重新叠加热斑
  ctx.globalCompositeOperation = 'lighter';
  const hg2 = ctx.createRadialGradient(c.x, c.y + ry * 0.1, 4, c.x, c.y, rx * 0.75);
  hg2.addColorStop(0, rgba(pal.glow, 0.4));
  hg2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hg2;
  ctx.fillRect(c.x - rx, c.y - ry, rx * 2, ry * 2);
  ctx.restore();

  // 锅沿
  ctx.save();
  ctx.strokeStyle = 'rgba(170,190,230,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(10,14,26,0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 2, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** 一次性场景绘制（缩略图 / 合成照片 / 回退渲染共用） */
export function drawFlameScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  f: RenderFrame,
  opts: { background?: boolean; flameOnly?: boolean } = {},
): void {
  const proj = makeProjector(W, H, f.camera);
  if (opts.background !== false) drawBackground(ctx, W, H, f);
  if (!opts.flameOnly) drawBurner(ctx, W, H, f, proj);
  drawFlames(ctx, W, H, f, proj);
  if (f.showPot && !opts.flameOnly) drawPot(ctx, f, proj);
}

/** Canvas2D 后端（与 WebGPU 后端同接口） */
export class Canvas2DFlameBackend {
  readonly kind = '2d' as const;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2D 不可用');
    this.ctx = ctx;
    this.resize();
  }
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(2, Math.round(rect.width));
    const h = Math.max(2, Math.round(rect.height));
    if (this.canvas.width !== Math.round(w * this.dpr) || this.canvas.height !== Math.round(h * this.dpr)) {
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
    }
  }
  render(f: RenderFrame): void {
    const w = this.canvas.width / this.dpr;
    const h = this.canvas.height / this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, w, h);
    drawFlameScene(this.ctx, w, h, f);
  }
  dispose(): void {
    /* noop */
  }
}

/** 生成记录缩略图 dataURL（固定时间相位，确定性构图） */
export function makeThumbDataUrl(params: SimParams, result: SimulationResult, w = 360, h = 225): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  drawFlameScene(
    ctx,
    w,
    h,
    { params, result, time: 1.7, camera: { yaw: 0.55, pitch: 0.36, zoom: 1.02 }, showPot: false },
    { background: true },
  );
  return c.toDataURL('image/jpeg', 0.82);
}

/** 俯视炉头示意图（炉头页 / 火孔页） */
export function drawSchematic(
  canvas: HTMLCanvasElement,
  burner: SimParams['burner'],
  selectedRing?: 'outer' | 'inner',
): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(200, rect.width || 420);
  const H = Math.max(200, rect.height || 300);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.7);
  bg.addColorStop(0, '#0d1628');
  bg.addColorStop(1, '#070b16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const maxR = Math.max(burner.bodyRadiusMm, burner.outer.radiusMm + burner.outer.widthMm, burner.inner.radiusMm + burner.inner.widthMm);
  const s = (Math.min(W, H) / 2 - 26) / maxR;
  const cx = W / 2;
  const cy = H / 2;

  // 网格刻度
  ctx.strokeStyle = 'rgba(120,150,210,0.08)';
  ctx.lineWidth = 1;
  for (let g = 20; g <= maxR; g += 20) {
    ctx.beginPath();
    ctx.arc(cx, cy, g * s, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 本体
  ctx.fillStyle = 'rgba(70,86,120,0.25)';
  ctx.strokeStyle = 'rgba(140,165,215,0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, burner.bodyRadiusMm * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  for (const ring of [burner.outer, burner.inner]) {
    const selected = selectedRing === ring.id;
    // 环带
    ctx.strokeStyle = selected ? 'rgba(56,189,248,0.9)' : 'rgba(120,140,180,0.55)';
    ctx.lineWidth = ring.widthMm * s * 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, ring.radiusMm * s, 0, Math.PI * 2);
    ctx.stroke();
    if (selected) {
      ctx.strokeStyle = 'rgba(56,189,248,0.25)';
      ctx.lineWidth = ring.widthMm * s * 1.7;
      ctx.beginPath();
      ctx.arc(cx, cy, ring.radiusMm * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 火孔
    const N = ring.holeCount;
    for (let i = 0; i < N; i++) {
      const two = ring.rows === 2;
      const row = two ? i % 2 : 0;
      const perRow = two ? Math.ceil(N / 2) : N;
      const a = two
        ? (Math.floor(i / 2) / perRow) * Math.PI * 2 + (row ? Math.PI / perRow : 0)
        : (i / N) * Math.PI * 2;
      const r = ring.radiusMm + (two ? (row ? ring.widthMm * 0.22 : -ring.widthMm * 0.22) : 0);
      const x = cx + Math.cos(a) * r * s;
      const y = cy + Math.sin(a) * r * s;
      const hr = clamp(ring.holeDiameterMm * 0.5 * s, 1.6, 5);
      ctx.fillStyle = selected ? '#06121f' : '#05080f';
      ctx.beginPath();
      ctx.arc(x, y, hr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = selected ? 'rgba(125,211,252,0.9)' : 'rgba(150,170,210,0.4)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    // 倾角指示箭头（取 0 号孔径向）
    const a0 = 0;
    const r0 = ring.radiusMm;
    const x0 = cx + Math.cos(a0) * r0 * s;
    const y0 = cy + Math.sin(a0) * r0 * s;
    const tiltLen = clamp(Math.abs(ring.tiltDeg) * 0.9 + 6, 8, 34);
    const dir = ring.tiltDeg >= 0 ? 1 : -1;
    const ax = x0 + Math.cos(a0) * tiltLen * dir;
    const ay = y0 + Math.sin(a0) * tiltLen * dir;
    ctx.strokeStyle = ring.tiltDeg === 0 ? 'rgba(116,130,166,0.7)' : '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - Math.cos(a0 - 0.4) * 7 * dir, ay - Math.sin(a0 - 0.4) * 7 * dir);
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - Math.cos(a0 + 0.4) * 7 * dir, ay - Math.sin(a0 + 0.4) * 7 * dir);
    ctx.stroke();
    // 标签
    ctx.fillStyle = selected ? '#7dd3fc' : '#aab6d4';
    ctx.font = '600 12px "Segoe UI","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    const lx = cx + Math.cos(-Math.PI / 2) * (ring.radiusMm + ring.widthMm + 12) * s;
    const ly = cy + Math.sin(-Math.PI / 2) * (ring.radiusMm + ring.widthMm + 12) * s - 4;
    ctx.fillText(`${ring.label} R${ring.radiusMm} · ${N}孔`, lx, ly);
  }

  // 比例尺
  const scaleMm = 20;
  ctx.strokeStyle = 'rgba(200,215,245,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, H - 20);
  ctx.lineTo(18 + scaleMm * s, H - 20);
  ctx.stroke();
  ctx.fillStyle = 'rgba(200,215,245,0.8)';
  ctx.font = '11px Consolas,monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${scaleMm} mm`, 18, H - 26);
}
