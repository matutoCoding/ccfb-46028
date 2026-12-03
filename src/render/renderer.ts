// WebGPU 体渲染器：负责 WGSL 管线、uniform 上传、渲染循环与自适应分辨率。
// 无 WebGPU 环境返回 null，由 fallback.ts 提供 2D 降级视图。

import type { ExperimentInput, PortLayout, SimulationResult } from '../types';
import { OrbitCamera } from './camera';
import flameWgsl from './flame.wgsl?raw';

const COND_CODE = { normal: 0, yellow: 1, liftoff: 2, flashback: 3 } as const;

// SimUniforms: u32*4 (16) + f32*4 (16) + vec4*4 (64) + vec4*4 (64) = 160
const SIM_BYTES = 160;
// CameraUniforms: vec3*2 + pad*2 (32) + f32*4 (16) = 48
const CAM_BYTES = 48;

export interface RenderFrameStats {
  fps: number;
  resolutionScale: number;
}

export class FlameRenderer {
  private device: GPUDevice;
  private context: GPUCanvasContext;
  private format: GPUTextureFormat;
  private pipeline: GPURenderPipeline;
  private simBuffer: GPUBuffer;
  private camBuffer: GPUBuffer;
  private bindGroup: GPUBindGroup;
  private canvas: HTMLCanvasElement;
  private camera: OrbitCamera;
  private detachInput: () => void;

  private result: SimulationResult | null = null;
  private layout: PortLayout | null = null;
  private input: ExperimentInput | null = null;

  private raf = 0;
  private simTime = 0; // 确定性累积时间（固定步长，不读墙钟）
  private lastFrame = 0;
  private scale = 1;
  private fps = 0;
  private frameTimes: number[] = [];
  private onStats?: (s: RenderFrameStats) => void;
  private running = false;
  private lost = false;

  private constructor(
    device: GPUDevice,
    context: GPUCanvasContext,
    format: GPUTextureFormat,
    canvas: HTMLCanvasElement,
    camera: OrbitCamera,
  ) {
    this.device = device;
    this.context = context;
    this.format = format;
    this.canvas = canvas;
    this.camera = camera;

    this.simBuffer = device.createBuffer({ size: SIM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.camBuffer = device.createBuffer({ size: CAM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    const module = device.createShaderModule({ code: flameWgsl });
    const layout0 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.pipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout0] }),
      vertex: { module, entryPoint: 'vs' },
      fragment: {
        module,
        entryPoint: 'fs',
        targets: [{ format }],
      },
      primitive: { topology: 'triangle-list' },
    });
    this.bindGroup = device.createBindGroup({
      layout: layout0,
      entries: [
        { binding: 0, resource: { buffer: this.simBuffer } },
        { binding: 1, resource: { buffer: this.camBuffer } },
      ],
    });

    this.detachInput = camera.attach(canvas);
    device.lost.then((info) => {
      this.lost = true;
      console.warn('WebGPU device lost:', info.message);
    });
  }

  static async create(canvas: HTMLCanvasElement, camera: OrbitCamera): Promise<FlameRenderer | null> {
    if (!('gpu' in navigator) || !navigator.gpu) return null;
    let adapter: GPUAdapter | null;
    try {
      adapter = await navigator.gpu.requestAdapter();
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
    const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!context) return null;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });
    device.addEventListener('uncapturederror', (e) => {
      console.error('WebGPU error:', (e as GPUUncapturedErrorEvent).error);
    });
    return new FlameRenderer(device, context, format, canvas, camera);
  }

  setStatsHandler(fn: (s: RenderFrameStats) => void): void {
    this.onStats = fn;
  }

  setScene(result: SimulationResult, layout: PortLayout, input: ExperimentInput): void {
    this.result = result;
    this.layout = layout;
    this.input = input;
    this.uploadSim();
  }

  private uploadSim(): void {
    if (!this.result || !this.layout || !this.input) return;
    const r = this.result;
    const data = new ArrayBuffer(SIM_BYTES);
    const u32 = new Uint32Array(data);
    const f32 = new Float32Array(data);

    u32[0] = r.rings.length;
    u32[1] = COND_CODE[r.condition];
    u32[2] = r.renderSeed;
    u32[3] = 0;
    f32[4] = r.tiltTan;
    f32[5] = Math.cos(this.input.windDirection);
    f32[6] = Math.sin(this.input.windDirection);
    f32[7] = r.yellowIndex;

    r.rings.forEach((ring, i) => {
      const base = 8 + i * 4; // vec4 起始（f32 下标）
      const lr = this.layout!.rings.find((x) => x.id === ring.ringId);
      const tilt = lr?.tiltRad ?? 0;
      // rings[i]: 半径, 火焰高度, 离地间隙, 孔径
      f32[base] = ring.radius;
      f32[base + 1] = ring.flameHeight;
      f32[base + 2] = ring.liftoffGap;
      f32[base + 3] = ring.portDiameter;
      // ringExtra[i]: tiltCos, tiltSin, portCount, condition code
      const ex = 24 + i * 4;
      f32[ex] = Math.cos(tilt);
      f32[ex + 1] = Math.sin(tilt);
      f32[ex + 2] = ring.portCount;
      f32[ex + 3] = COND_CODE[ring.condition];
    });

    this.device.queue.writeBuffer(this.simBuffer, 0, data);
  }

  private uploadCamera(): void {
    const eye = this.camera.eye();
    const t = this.camera.target;
    const data = new Float32Array(12);
    data.set([eye.x, eye.y, eye.z, 0], 0);
    data.set([t.x, t.y, t.z, 0], 4);
    const rect = this.canvas.getBoundingClientRect();
    const invAspect = rect.height / Math.max(rect.width, 1);
    data.set([invAspect, Math.tan(Math.PI / 8), this.simTime, 0], 8);
    this.device.queue.writeBuffer(this.camBuffer, 0, data.buffer as ArrayBuffer);
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(2, Math.floor(rect.width * dpr * this.scale));
    const h = Math.max(2, Math.floor(rect.height * dpr * this.scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const loop = (now: number) => {
      if (!this.running || this.lost) return;
      this.raf = requestAnimationFrame(loop);
      if (!this.lastFrame) this.lastFrame = now;
      const dt = now - this.lastFrame;
      this.lastFrame = now;
      if (dt <= 0 || dt > 250) return;

      // FPS 统计（墙钟仅用于性能度量，不进入仿真/噪声）
      this.frameTimes.push(dt);
      if (this.frameTimes.length > 40) this.frameTimes.shift();
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.fps = 1000 / avg;
      this.adaptQuality();

      // 固定时间步，保证同参数逐帧可复现
      this.simTime += 1 / 60;
      this.resize();
      this.uploadCamera();
      this.render();
      this.onStats?.({ fps: this.fps, resolutionScale: this.scale });
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** 自适应：低于 30fps 降分辨率，持续高于 48fps 回升 */
  private adaptQuality(): void {
    if (this.frameTimes.length < 30) return;
    if (this.fps < 29 && this.scale > 0.5) {
      this.scale = Math.max(0.5, this.scale - 0.1);
      this.frameTimes.length = 0;
    } else if (this.fps > 48 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.05);
      this.frameTimes.length = 0;
    }
  }

  private render(): void {
    const encoder = this.device.createCommandEncoder();
    const view = this.context.getCurrentTexture().createView();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view, clearValue: { r: 0.05, g: 0.06, b: 0.09, a: 1 }, loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  getCamera(): OrbitCamera {
    return this.camera;
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.detachInput();
    this.simBuffer.destroy();
    this.camBuffer.destroy();
  }
}
