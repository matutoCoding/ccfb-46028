/** 渲染宿主：优先 WebGPU，初始化失败时透明回退到 CPU Canvas */
import { FlameRenderer } from './gpu/FlameRenderer';
import { CpuFallbackRenderer } from './gpu/CpuFallback';
import type { FlameRenderState } from './gpu/renderState';
import type { RenderStats } from './types';

export interface RenderHost {
  init(canvas: HTMLCanvasElement, onStats: (s: RenderStats) => void): Promise<void> | void;
  start(canvas: HTMLCanvasElement, getState: () => FlameRenderState | null): void;
  stop(): void;
  resetCamera(): void;
  readonly mode: 'webgpu' | 'cpu';
}

class WebGpuHost implements RenderHost {
  mode = 'webgpu' as const;
  private renderer: FlameRenderer | null = null;
  private detach: (() => void) | null = null;

  async init(canvas: HTMLCanvasElement, onStats: (s: RenderStats) => void): Promise<void> {
    this.renderer = await FlameRenderer.create(canvas);
    this.renderer.setStatsCallback(onStats);
    this.detach = this.renderer.attachControls(canvas);
  }

  start(canvas: HTMLCanvasElement, getState: () => FlameRenderState | null): void {
    this.renderer?.start(canvas, getState);
  }

  stop(): void {
    this.renderer?.stop();
    this.detach?.();
  }

  resetCamera(): void {
    this.renderer?.resetCamera();
  }
}

class CpuHost implements RenderHost {
  mode = 'cpu' as const;
  private renderer = new CpuFallbackRenderer();
  private detach: (() => void) | null = null;

  init(canvas: HTMLCanvasElement, onStats: (s: RenderStats) => void): void {
    this.renderer.setStatsCallback(onStats);
    this.detach = this.renderer.attachControls(canvas);
  }

  start(canvas: HTMLCanvasElement, getState: () => FlameRenderState | null): void {
    this.renderer.start(canvas, getState);
  }

  stop(): void {
    this.renderer.stop();
    this.detach?.();
  }

  resetCamera(): void {
    this.renderer.resetCamera();
  }
}

/** WebGPU 初始化成功走 GPU，任何失败降级 CPU */
export class FallbackHost implements RenderHost {
  mode: 'webgpu' | 'cpu' = 'webgpu';
  private gpu: WebGpuHost | null = null;
  private cpu: CpuHost | null = null;

  async init(canvas: HTMLCanvasElement, onStats: (s: RenderStats) => void): Promise<void> {
    try {
      this.gpu = new WebGpuHost();
      await this.gpu.init(canvas, onStats);
    } catch (err) {
      console.warn('[render] WebGPU 不可用，回退 CPU 渲染：', err);
      this.gpu = null;
      this.cpu = new CpuHost();
      this.mode = 'cpu';
      this.cpu.init(canvas, onStats);
    }
  }

  start(canvas: HTMLCanvasElement, getState: () => FlameRenderState | null): void {
    if (this.gpu) this.gpu.start(canvas, getState);
    else this.cpu?.start(canvas, getState);
  }

  stop(): void {
    this.gpu?.stop();
    this.cpu?.stop();
  }

  resetCamera(): void {
    this.gpu?.resetCamera();
    this.cpu?.resetCamera();
  }
}

export function createRenderHost(): RenderHost {
  return new FallbackHost();
}
