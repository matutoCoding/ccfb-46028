// ============================================================
// Canvas2D 火焰降级渲染器：WebGPU 不可用 / WGSL 编译失败时使用，
// 与 WebGPU 渲染器实现同一接口，视觉取自同一物理结果与相机。
// ============================================================
import type { SimResult } from '../core/types';
import type { CameraState } from './camera';
import { paintFlameViewport2D } from './flame2d';
import type { FlameRenderer } from './webgpu-flame';

export class Canvas2DFlameRenderer implements FlameRenderer {
  readonly mode = 'canvas2d' as const;
  private ctx: CanvasRenderingContext2D;
  private cssW = 1;
  private cssH = 1;
  private scale = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2D 不可用');
    this.ctx = ctx;
  }

  resize(cssW: number, cssH: number, dpr: number, quality: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.scale = dpr * quality;
    const w = Math.max(2, Math.round(this.cssW * this.scale));
    const h = Math.max(2, Math.round(this.cssH * this.scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(result: SimResult, cam: CameraState, timeSec: number): void {
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    paintFlameViewport2D(this.ctx, this.cssW, this.cssH, result, cam, timeSec);
  }

  dispose(): void {
    /* 无 GPU 资源 */
  }
}
