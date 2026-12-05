// ============================================================
// FlameStage：仿真页舞台控制器
//  - 底层 2D 画布绘制炉头硬件（静态，参数变化时重绘）
//  - 上层火焰画布：优先 WebGPU/WGSL 体渲染；失败自动回退 Canvas2D
//  - rAF 驱动动画；FPS 统计 + 自适应分辨率/步进，守住 30fps
// ============================================================
import { computeView, paintHardware, paintFlames } from './flame2d';
import { FlameWebGPURenderer, type FlameFrameInput } from './flameWebGPU';
import { QUALITY_META } from '../core/constants';
import type { RenderQuality } from '../core/types';

export interface StageStats {
  fps: number;
  backend: string;
  /** 实际渲染分辨率相对 CSS 的比例 */
  scale: number;
  steps: number;
  adaptive: boolean;
}

export class FlameStage {
  private container: HTMLElement;
  private hardwareCanvas: HTMLCanvasElement;
  private flameCanvas: HTMLCanvasElement;
  private hwCtx: CanvasRenderingContext2D;
  private gpu: FlameWebGPURenderer | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;

  private input: FlameFrameInput | null = null;
  private quality: RenderQuality = 'medium';
  private paused = false;
  private raf = 0;
  private lastTs = 0;
  private animTime = 0;
  private running = false;
  private ro: ResizeObserver | null = null;

  private cssW = 800;
  private cssH = 460;
  private dprCap = 1.25;
  private adaptive = 1;
  private steps = 44;

  private fpsEma = 60;
  private statTimer = 0;
  private lowFpsStreak = 0;
  private onStats?: (s: StageStats) => void;
  private backendLabel = 'Canvas2D 兼容渲染';

  constructor(container: HTMLElement, onStats?: (s: StageStats) => void) {
    this.container = container;
    this.onStats = onStats;
    container.classList.add('flame-stage');

    this.hardwareCanvas = document.createElement('canvas');
    this.hardwareCanvas.className = 'stage-layer stage-hardware';
    this.flameCanvas = document.createElement('canvas');
    this.flameCanvas.className = 'stage-layer stage-flame';
    container.appendChild(this.hardwareCanvas);
    container.appendChild(this.flameCanvas);
    this.hwCtx = this.hardwareCanvas.getContext('2d')!;

    this.ro = new ResizeObserver(() => this.handleResize());
    this.ro.observe(container);
    this.handleResize();
  }

  /** 初始化渲染后端；返回是否使用 WebGPU */
  async init(quality: RenderQuality): Promise<boolean> {
    this.quality = quality;
    this.applyQualityMeta();
    const gpu = await FlameWebGPURenderer.create(this.flameCanvas, this.steps);
    if (gpu) {
      this.gpu = gpu;
      this.backendLabel = 'WebGPU · WGSL 体渲染';
    } else {
      this.ctx2d = this.flameCanvas.getContext('2d');
      this.backendLabel = 'Canvas2D 兼容渲染（WebGPU 不可用）';
    }
    this.handleResize();
    this.redrawHardware();
    this.start();
    return !!gpu;
  }

  setQuality(q: RenderQuality): void {
    this.quality = q;
    this.adaptive = 1;
    this.applyQualityMeta();
    this.handleResize();
  }

  private applyQualityMeta(): void {
    const meta = QUALITY_META[this.quality];
    this.steps = meta.steps;
    this.dprCap = meta.dpr;
    if (this.gpu) this.gpu.setSteps(this.steps);
  }

  setPaused(p: boolean): void {
    this.paused = p;
  }

  isPaused(): boolean {
    return this.paused;
  }

  setFrameInput(input: FlameFrameInput | null): void {
    this.input = input;
    this.redrawHardware();
  }

  getBackendLabel(): string {
    return this.backendLabel;
  }

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    this.cssW = Math.max(240, rect.width);
    this.cssH = Math.max(240, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);

    // 硬件层：dpr 全分辨率
    const hwW = Math.round(this.cssW * dpr);
    const hwH = Math.round(this.cssH * dpr);
    if (this.hardwareCanvas.width !== hwW || this.hardwareCanvas.height !== hwH) {
      this.hardwareCanvas.width = hwW;
      this.hardwareCanvas.height = hwH;
    }

    if (this.gpu) {
      const qScale = QUALITY_META[this.quality].scale;
      this.gpu.resize(this.cssW, this.cssH, dpr, qScale * this.adaptive);
    } else if (this.ctx2d) {
      if (this.flameCanvas.width !== hwW || this.flameCanvas.height !== hwH) {
        this.flameCanvas.width = hwW;
        this.flameCanvas.height = hwH;
      }
    }
    this.redrawHardware();
  }

  private redrawHardware(): void {
    if (!this.input) return;
    const ctx = this.hwCtx;
    const v = computeView(this.hardwareCanvas.width, this.hardwareCanvas.height);
    ctx.clearRect(0, 0, this.hardwareCanvas.width, this.hardwareCanvas.height);
    paintHardware(ctx, v, this.input.burner, this.input.result);
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      if (!this.paused) this.animTime += dt;

      // FPS EMA
      const inst = dt > 0 ? 1 / dt : 60;
      this.fpsEma = this.fpsEma * 0.92 + Math.min(120, inst) * 0.08;
      this.statTimer += dt;
      if (this.statTimer >= 0.5) {
        this.statTimer = 0;
        this.adaptQuality();
        this.onStats?.({
          fps: Math.round(this.fpsEma),
          backend: this.backendLabel,
          scale: this.gpu ? QUALITY_META[this.quality].scale * this.adaptive : 1,
          steps: this.gpu ? this.steps : 0,
          adaptive: this.adaptive < 0.999,
        });
      }

      this.renderFrame();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** 自适应：帧率不足 30 时降分辨率/步进；余量充足时缓慢恢复 */
  private adaptQuality(): void {
    if (this.fpsEma < 28) {
      this.lowFpsStreak++;
      if (this.lowFpsStreak >= 1 && this.adaptive > 0.5) {
        this.adaptive = Math.max(0.5, this.adaptive - 0.15);
        this.steps = Math.max(24, Math.round(QUALITY_META[this.quality].steps * (0.6 + 0.4 * this.adaptive)));
        if (this.gpu) this.gpu.setSteps(this.steps);
        this.handleResize();
      }
    } else {
      this.lowFpsStreak = 0;
      if (this.fpsEma > 55 && this.adaptive < 1) {
        this.adaptive = Math.min(1, this.adaptive + 0.06);
        this.steps = QUALITY_META[this.quality].steps;
        if (this.gpu) this.gpu.setSteps(this.steps);
        this.handleResize();
      }
    }
  }

  private renderFrame(): void {
    if (!this.input) return;
    if (this.gpu) {
      this.gpu.render(this.animTime, this.input);
      // WebGPU 设备丢失时回退 2D
      if (this.gpu && (this.gpu as unknown as { destroyed?: boolean }).destroyed) {
        this.fallbackTo2D();
      }
    } else if (this.ctx2d) {
      const ctx = this.ctx2d;
      const w = this.flameCanvas.width;
      const h = this.flameCanvas.height;
      const v = computeView(w, h);
      ctx.clearRect(0, 0, w, h);
      paintFlames(ctx, v, this.input.burner, this.input.result, this.animTime, true);
    }
  }

  private fallbackTo2D(): void {
    if (this.ctx2d) return;
    this.gpu?.dispose();
    this.gpu = null;
    // 替换 canvas（旧 webgpu canvas 无法取 2d context）
    const old = this.flameCanvas;
    const nc = document.createElement('canvas');
    nc.className = 'stage-layer stage-flame';
    old.replaceWith(nc);
    this.flameCanvas = nc;
    this.ctx2d = nc.getContext('2d');
    this.backendLabel = 'Canvas2D 兼容渲染（WebGPU 运行异常）';
    this.handleResize();
  }

  destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.gpu?.dispose();
    this.container.querySelectorAll('canvas').forEach((c) => c.remove());
  }
}
