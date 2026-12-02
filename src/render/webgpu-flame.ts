// WebGPU 体渲染后端：WGSL 光线步进火焰
import { FLAME_WGSL } from './wgsl';
import type { RenderFrame } from './flame2d';
import { deg2rad } from '../core/rng';
import type { Regime } from '../core/types';

const REGIME_CODE: Record<Regime, number> = { blue: 0, yellow: 1, lift: 2, flashback: 3 };
const UNIFORM_FLOATS = 52; // 13 个 vec4

export interface QualityState {
  scale: number;
  steps: number;
}

export class WebGPUFlameBackend {
  readonly kind = 'webgpu' as const;
  private canvas: HTMLCanvasElement;
  private device: GPUDevice;
  private context: GPUCanvasContext;
  private pipeline: GPURenderPipeline;
  private bindGroup: GPUBindGroup;
  private uniformBuffer: GPUBuffer;
  private format: GPUTextureFormat;
  quality: QualityState = { scale: 0.85, steps: 56 };
  private lost = false;
  /** 设备丢失或连续渲染失败（供视图层回退 Canvas2D） */
  get isLost(): boolean {
    return this.lost;
  }

  private constructor(
    canvas: HTMLCanvasElement,
    device: GPUDevice,
    context: GPUCanvasContext,
    pipeline: GPURenderPipeline,
    bindGroup: GPUBindGroup,
    uniformBuffer: GPUBuffer,
    format: GPUTextureFormat,
  ) {
    this.canvas = canvas;
    this.device = device;
    this.context = context;
    this.pipeline = pipeline;
    this.bindGroup = bindGroup;
    this.uniformBuffer = uniformBuffer;
    this.format = format;
    device.lost.then(() => {
      this.lost = true;
      console.warn('WebGPU 设备丢失');
    });
  }

  static async create(canvas: HTMLCanvasElement, quality: QualityState): Promise<WebGPUFlameBackend | null> {
    if (!('gpu' in navigator) || !navigator.gpu) return null;
    let adapter: GPUAdapter | null = null;
    try {
      adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    } catch (e) {
      console.warn('requestAdapter 失败', e);
      return null;
    }
    if (!adapter) return null;
    let device: GPUDevice;
    try {
      device = await adapter.requestDevice();
    } catch (e) {
      console.warn('requestDevice 失败', e);
      return null;
    }
    const context = canvas.getContext('webgpu');
    if (!context) return null;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });

    const shader = device.createShaderModule({ code: FLAME_WGSL });
    const bgl = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
      ],
    });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [bgl] });

    let pipeline: GPURenderPipeline;
    try {
      pipeline = await device.createRenderPipelineAsync({
        layout,
        vertex: { module: shader, entryPoint: 'vs' },
        fragment: { module: shader, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
    } catch (e) {
      console.error('WGSL 管线创建失败（着色器编译错误）', e);
      return null;
    }

    const uniformBuffer = device.createBuffer({
      size: UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = device.createBindGroup({
      layout: bgl,
      entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
    });

    const backend = new WebGPUFlameBackend(canvas, device, context, pipeline, bindGroup, uniformBuffer, format);
    backend.quality = { ...quality };
    backend.resize();
    return backend;
  }

  setQuality(q: QualityState): void {
    this.quality.scale = q.scale;
    this.quality.steps = q.steps;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(2, Math.round(rect.width * this.quality.scale));
    const h = Math.max(2, Math.round(rect.height * this.quality.scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private packUniforms(f: RenderFrame): Float32Array {
    const { params, result, time, camera, showPot } = f;
    const data = new Float32Array(UNIFORM_FLOATS);
    const set4 = (i: number, a: number, b: number, c: number, d: number) => {
      data[i * 4] = a;
      data[i * 4 + 1] = b;
      data[i * 4 + 2] = c;
      data[i * 4 + 3] = d;
    };

    // 相机轨道位置（与 Canvas2D 投影约定一致：yaw=0 时相机在 +Z）
    const targetY = 26;
    const radius = 218 / camera.zoom;
    const cp = Math.cos(camera.pitch);
    const sp = Math.sin(camera.pitch);
    const camX = radius * cp * Math.sin(camera.yaw);
    const camY = targetY + radius * sp;
    const camZ = radius * cp * Math.cos(camera.yaw);
    const tanFov = Math.tan(deg2rad(24)); // fov 48°

    set4(0, this.canvas.width, this.canvas.height, time, this.quality.steps);
    set4(1, camX, camY, camZ, tanFov);
    set4(2, 0, targetY, 0, params.burner.bodyRadiusMm);
    set4(3, result.flame.bendXMm, result.flame.bendZMm, params.windSpeed, showPot ? 1 : 0);
    set4(4, params.potHeightMm, params.potRadiusMm, 0, 0);

    const packRing = (base: number, spec: typeof params.burner.outer, rr: (typeof result.rings)[number]) => {
      set4(base + 0, spec.radiusMm, spec.holeCount, spec.holeDiameterMm, deg2rad(spec.tiltDeg));
      set4(base + 1, rr.outerHeightMm, rr.innerHeightMm, rr.yellowMix, rr.liftGapMm);
      set4(base + 2, rr.powerKw, params.seed % 1000, spec.rows, spec.enabled ? 1 : 0);
      set4(base + 3, spec.widthMm, 0, 0, REGIME_CODE[rr.regime]);
    };
    packRing(5, params.burner.outer, result.rings[0]);
    packRing(9, params.burner.inner, result.rings[1]);
    return data;
  }

  render(f: RenderFrame): void {
    if (this.lost) return;
    try {
      const data = this.packUniforms(f);
      this.device.queue.writeBuffer(this.uniformBuffer, 0, data);
      const texture = this.context.getCurrentTexture();
      const view = texture.createView();
      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view,
            clearValue: { r: 0.02, g: 0.03, b: 0.06, a: 1 },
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
    } catch (e) {
      console.error('WebGPU 渲染帧失败', e);
      this.lost = true;
    }
  }

  dispose(): void {
    try {
      this.uniformBuffer.destroy();
      this.device.destroy();
    } catch {
      /* noop */
    }
  }
}
