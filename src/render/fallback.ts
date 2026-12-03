// 无 WebGPU 环境的 2D 降级渲染器：Canvas2D 画火焰剖面，
// 工况、火焰高度、风偏与体渲染保持同一套物理结果。

import type { ExperimentInput, FlameCondition, PortLayout, SimulationResult } from '../types';
import type { RenderFrameStats } from './renderer';
import { clamp } from '../util';

const COND_COLOR: Record<FlameCondition, string> = {
  normal: '#3f8cff',
  yellow: '#ffb738',
  liftoff: '#5aa0ff',
  flashback: '#7fd4ff',
};

export class FallbackRenderer {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private result: SimulationResult | null = null;
  private layout: PortLayout | null = null;
  private input: ExperimentInput | null = null;
  private raf = 0;
  private simTime = 0;
  private lastFrame = 0;
  private frameTimes: number[] = [];
  private onStats?: (s: RenderFrameStats) => void;
  private running = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2D 不可用');
    this.ctx = ctx;
  }

  setStatsHandler(fn: (s: RenderFrameStats) => void): void {
    this.onStats = fn;
  }

  setScene(result: SimulationResult, layout: PortLayout, input: ExperimentInput): void {
    this.result = result;
    this.layout = layout;
    this.input = input;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (!this.lastFrame) this.lastFrame = now;
      const dt = now - this.lastFrame;
      this.lastFrame = now;
      if (dt <= 0 || dt > 250) return;
      this.frameTimes.push(dt);
      if (this.frameTimes.length > 40) this.frameTimes.shift();
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.simTime += 1 / 60;
      this.draw();
      this.onStats?.({ fps: 1000 / avg, resolutionScale: 1 });
    };
    this.raf = requestAnimationFrame(loop);
  }

  // 确定性伪随机（渲染种子 + 时间步 => 固定序列）
  private rand(seed: number, i: number): number {
    let x = (seed ^ Math.imul(i + 1, 0x27d4eb2d) ^ Math.floor(this.simTime * 60)) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }

  private draw(): void {
    const { ctx, canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(2, Math.floor(rect.width * dpr));
    const h = Math.max(2, Math.floor(rect.height * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = rect.width;
    const H = rect.height;
    ctx.fillStyle = '#0d1017';
    ctx.fillRect(0, 0, W, H);

    // 网格地面
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    const groundY = H * 0.78;
    for (let gx = 0; gx < W; gx += 28) {
      ctx.beginPath();
      ctx.moveTo(gx, groundY);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(W, groundY);
    ctx.stroke();

    if (!this.result || !this.layout || !this.input) return;

    // 世界坐标 mm -> 屏幕：以炉头中心为原点
    const scale = Math.min(W / 360, H / 260);
    const cx = W / 2;
    const toX = (mm: number) => cx + mm * scale;
    const toY = (mm: number) => groundY - mm * scale;

    // 炉头本体（剖面）
    ctx.fillStyle = '#4a4640';
    ctx.beginPath();
    ctx.ellipse(cx, groundY, 72 * scale, 10 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c5750';
    ctx.fillRect(toX(-60), toY(6), 120 * scale, 6 * scale);

    const r0 = this.result;
    // 风偏量
    const windShift = (y: number) => r0.tiltTan * y;

    for (const ring of r0.rings) {
      const lr = this.layout.rings.find((x) => x.id === ring.ringId);
      const tilt = lr?.tiltRad ?? 0;
      const halfW = ring.radius * scale;
      const baseY = toY(ring.liftoffGap);
      const tipY = toY(ring.flameHeight + ring.liftoffGap);
      const baseShift = windShift(ring.liftoffGap) * scale;
      const tipShift = windShift(ring.flameHeight + ring.liftoffGap) * scale;

      // 火孔标记
      ctx.fillStyle = '#222';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(toX(side * ring.radius), baseY, Math.max(2, ring.portDiameter * scale * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }

      const drawFlame = (side: number) => {
        const bx = toX(side * ring.radius + baseShift);
        const tx = toX(side * ring.radius + tipShift);
        const baseW = ring.portDiameter * 3.2 * scale * Math.cos(tilt);
        const yellow = r0.condition === 'yellow' || ring.yellowIndex >= 0.5;
        const main = yellow ? '#ffb738' : COND_COLOR[ring.condition];

        if (ring.condition === 'flashback') {
          // 回火：孔口下方蓝色射流
          const grad = ctx.createLinearGradient(bx, baseY, bx, baseY + 14 * scale);
          grad.addColorStop(0, 'rgba(127,212,255,0.9)');
          grad.addColorStop(1, 'rgba(127,212,255,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(bx - baseW * 0.3, baseY);
          ctx.lineTo(bx + baseW * 0.3, baseY);
          ctx.lineTo(bx, baseY + 14 * scale);
          ctx.closePath();
          ctx.fill();
          return;
        }

        // 外焰（湍流羽流，确定性摆动）
        const wobble = (this.rand(r0.renderSeed, ring.portCount + side) - 0.5) * 6 * scale;
        const grad = ctx.createLinearGradient(bx, baseY, tx, tipY);
        grad.addColorStop(0, yellow ? 'rgba(255,183,56,0.85)' : 'rgba(70,130,255,0.75)');
        grad.addColorStop(1, 'rgba(40,80,200,0.05)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx - baseW, baseY);
        ctx.quadraticCurveTo(tx - baseW * 0.45 + wobble, (baseY + tipY) / 2, tx, tipY);
        ctx.quadraticCurveTo(tx + baseW * 0.45 + wobble, (baseY + tipY) / 2, bx + baseW, baseY);
        ctx.closePath();
        ctx.fill();

        // 内焰锥（亮青蓝）
        const coneH = (tipY - baseY) * 0.55;
        const ig = ctx.createLinearGradient(bx, baseY, bx, baseY + coneH);
        ig.addColorStop(0, 'rgba(150,225,255,0.9)');
        ig.addColorStop(1, 'rgba(80,170,255,0.15)');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(bx - baseW * 0.45, baseY);
        ctx.lineTo(bx + baseW * 0.45, baseY);
        ctx.lineTo(tx, baseY + coneH);
        ctx.closePath();
        ctx.fill();

        if (ring.condition === 'liftoff') {
          // 离焰间隙标注
          ctx.strokeStyle = 'rgba(255,120,120,0.8)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(bx, groundY);
          ctx.lineTo(bx, baseY);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      };
      drawFlame(-1);
      drawFlame(1);
    }

    // 锅底线
    const potY = toY(this.input.potDistance);
    ctx.strokeStyle = 'rgba(200,200,210,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toX(-110), potY);
    ctx.lineTo(toX(110), potY);
    ctx.stroke();
    ctx.lineWidth = 1;

    // 工况徽标
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`2D 兼容模式 · 工况 ${r0.condition} · 固定步长 1/60s`, 10, H - 10);
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}

export function hasWebGPU(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && !!navigator.gpu;
}

export { clamp };
