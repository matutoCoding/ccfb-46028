// ============================================================
// WebGPU 火焰体渲染器：WGSL 光线步进，透明画布叠加在
// Canvas2D 炉头场景层之上。带分辨率质量系数（UI 据 FPS 自适应）。
// ============================================================
import type { SimResult } from '../core/types';
import { cameraBasis, type CameraState } from './camera';
import { FLAME_WGSL } from './wgsl';

export interface FlameRenderer {
  readonly mode: 'webgpu' | 'canvas2d';
  resize(cssW: number, cssH: number, dpr: number, quality: number): void;
  render(result: SimResult, cam: CameraState, timeSec: number): void;
  dispose(): void;
}

const UBO_FLOATS = 64; // 16 个 vec4

/** 把仿真结果 + 相机打包进 WGSL Uniforms（布局与 wgsl.ts 严格对应） */
export function packUniforms(
  out: Float32Array,
  result: SimResult,
  cam: CameraState,
  widthPx: number,
  heightPx: number,
  timeSec: number,
  quality: number,
): void {
  const b = cameraBasis(cam);
  out.fill(0);
  const set4 = (off: number, x: number, y: number, z: number, w: number) => {
    out[off] = x;
    out[off + 1] = y;
    out[off + 2] = z;
    out[off + 3] = w;
  };
  set4(0, widthPx, heightPx, timeSec, 0);
  set4(4, b.eye[0], b.eye[1], b.eye[2], b.tanHalfFov);
  set4(8, b.right[0], b.right[1], b.right[2], 0);
  set4(12, b.up[0], b.up[1], b.up[2], 0);
  set4(16, b.forward[0], b.forward[1], b.forward[2], 0);

  const v = result.visual;
  set4(20, v.outerHeight, v.innerHeight, v.yellowFactor, v.flicker);
  set4(24, v.liftGap, v.flashbackDepth, v.tipDriftMm, v.windVec[0]);

  const ringCount = Math.min(4, result.rings.length);
  const maxR = result.burner.rings.reduce((m, r) => Math.max(m, r.radius), result.burner.outerDiameter / 2);
  const boundR = Math.max(result.burner.outerDiameter / 2, maxR) + v.tipDriftMm + 55;
  set4(28, v.windVec[1], ringCount, boundR, quality);

  // WGSL 布局：ringA: array<vec4f,4> 占 float 32..47（每元素 4 float），
  // ringB: array<vec4f,4> 占 float 48..63。必须与 wgsl.ts 结构体顺序一致。
  for (let i = 0; i < 4; i++) {
    const aBase = 32 + i * 4;
    const bBase = 48 + i * 4;
    const rr = result.rings[i];
    const spec = result.burner.rings.find((r) => r.id === rr?.ringId);
    if (rr && spec) {
      set4(aBase, rr.radius, spec.holeCount, spec.holeDiameter, (spec.tiltAngle * Math.PI) / 180);
      set4(bBase, rr.flameHeight, rr.coneHeight, 1, (i * 0.37 + 0.11) % 1);
    } else {
      set4(aBase, 0, 0, 0, 0);
      set4(bBase, 0, 0, 0, 0);
    }
  }
}

export class WebGPUFlameRenderer implements FlameRenderer {
  readonly mode = 'webgpu' as const;
  private device: GPUDevice;
  private context: GPUCanvasContext;
  private pipeline: GPURenderPipeline;
  private ubo: GPUBuffer;
  private bindGroup: GPUBindGroup;
  private uniformData = new Float32Array(UBO_FLOATS);
  private canvas: HTMLCanvasElement;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private quality = 1;

  private constructor(
    canvas: HTMLCanvasElement,
    device: GPUDevice,
    context: GPUCanvasContext,
    pipeline: GPURenderPipeline,
    ubo: GPUBuffer,
    bindGroup: GPUBindGroup,
  ) {
    this.canvas = canvas;
    this.device = device;
    this.context = context;
    this.pipeline = pipeline;
    this.ubo = ubo;
    this.bindGroup = bindGroup;
  }

  static async create(canvas: HTMLCanvasElement): Promise<WebGPUFlameRenderer | null> {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    let adapter: GPUAdapter | null = null;
    try {
      adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    } catch {
      return null;
    }
    if (!adapter) return null;
    let device: GPUDevice;
    try {
      device = await adapter.requestDevice();
    } catch {
      return null;
    }
    const context = canvas.getContext('webgpu');
    if (!context) return null;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'premultiplied' });

    const module = device.createShaderModule({ code: FLAME_WGSL, label: 'flame-volume' });
    // 编译信息检查：WGSL 有错则回退 Canvas2D
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter((m) => m.type === 'error');
    if (errors.length > 0) {
      console.error('[WebGPU] WGSL 编译错误：', errors.map((e) => e.message).join('\n'));
      return null;
    }

    let pipeline: GPURenderPipeline;
    try {
      pipeline = await device.createRenderPipelineAsync({
        label: 'flame-raymarch',
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
    } catch (err) {
      console.error('[WebGPU] 管线创建失败', err);
      return null;
    }

    const ubo = device.createBuffer({
      size: UBO_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      label: 'flame-uniforms',
    });
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: ubo } }],
    });

    return new WebGPUFlameRenderer(canvas, device, context, pipeline, ubo, bindGroup);
  }

  resize(cssW: number, cssH: number, dpr: number, quality: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = dpr;
    this.quality = quality;
    const w = Math.max(2, Math.round(this.cssW * this.dpr * this.quality));
    const h = Math.max(2, Math.round(this.cssH * this.dpr * this.quality));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(result: SimResult, cam: CameraState, timeSec: number): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    packUniforms(this.uniformData, result, cam, w, h, timeSec, this.quality);
    this.device.queue.writeBuffer(this.ubo, 0, this.uniformData);

    const texture = this.context.getCurrentTexture();
    const encoder = this.device.createCommandEncoder({ label: 'flame-frame' });
    const pass = encoder.beginRenderPass({
      label: 'flame-pass',
      colorAttachments: [
        {
          view: texture.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    try {
      this.ubo.destroy();
      this.device.destroy();
    } catch {
      /* ignore */
    }
  }
}
