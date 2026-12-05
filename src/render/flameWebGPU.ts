// ============================================================
// WebGPU 体渲染器：初始化 device / pipeline / uniform 缓冲，
// 每帧写入物理结果对应的 uniform 并提交光线步进绘制。
// 任何一步失败都返回 false，由 Stage 回退到 Canvas2D。
// ============================================================
import { FLAME_WGSL } from './wgsl';
import type { BurnerSpec, ProjectParams, SimResult } from '../core/types';

/** 传给渲染器的最新仿真上下文 */
export interface FlameFrameInput {
  burner: BurnerSpec;
  params: ProjectParams;
  result: SimResult;
}

const U_FLOATS = 128; // 512 字节 uniform 缓冲（实际用 ~120 float）

export class FlameWebGPURenderer {
  readonly backend = 'WebGPU · WGSL 体渲染';
  private canvas: HTMLCanvasElement;
  private device!: GPUDevice;
  private context!: GPUCanvasContext;
  private pipeline!: GPURenderPipeline;
  private bindGroup!: GPUBindGroup;
  private uniformBuffer!: GPUBuffer;
  private uniformData = new Float32Array(U_FLOATS);
  private format!: GPUTextureFormat;
  private destroyed = false;

  /** 当前画布 backing 尺寸（物理像素） */
  width = 1;
  height = 1;
  /** 动态步进数（自适应降级） */
  steps = 44;

  private constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  static async create(canvas: HTMLCanvasElement, steps: number): Promise<FlameWebGPURenderer | null> {
    try {
      if (!('gpu' in navigator) || !navigator.gpu) return null;
      // 启动期 GPU 进程/适配器可能尚未就绪（尤其无头或并发重负载），重试 3 次
      let device: GPUDevice | null = null;
      for (let attempt = 1; attempt <= 3 && !device; attempt++) {
        try {
          let adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
          if (!adapter) adapter = await navigator.gpu.requestAdapter();
          if (adapter) device = await adapter.requestDevice();
        } catch (err) {
          console.warn(`[WebGPU] 第 ${attempt} 次适配器/设备初始化失败:`, err);
        }
        if (!device) await new Promise((r) => setTimeout(r, 350 * attempt));
      }
      if (!device) {
        console.warn('[WebGPU] 未获得可用适配器/设备，回退 Canvas2D');
        return null;
      }
      const context = canvas.getContext('webgpu');
      if (!context) {
        console.warn('[WebGPU] canvas.getContext("webgpu") 返回 null，回退 Canvas2D');
        device.destroy();
        return null;
      }
      const format = navigator.gpu.getPreferredCanvasFormat();
      context.configure({ device, format, alphaMode: 'premultiplied' });

      const module = device.createShaderModule({ code: FLAME_WGSL, label: 'flame-volume-wgsl' });
      // 提前编译，失败则抛错走回退
      const info = await module.getCompilationInfo();
      const errors = info.messages.filter((m) => m.type === 'error');
      if (errors.length) {
        console.error('[WGSL] 编译错误:', errors.map((e) => e.message).join('\n'));
        device.destroy();
        return null;
      }

      const pipeline = await device.createRenderPipelineAsync({
        label: 'flame-raymarch',
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });

      const uniformBuffer = device.createBuffer({
        size: U_FLOATS * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        label: 'flame-uniforms',
      });
      const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
      });

      const r = new FlameWebGPURenderer(canvas);
      r.device = device;
      r.context = context;
      r.pipeline = pipeline;
      r.bindGroup = bindGroup;
      r.uniformBuffer = uniformBuffer;
      r.format = format;
      r.steps = steps;

      device.lost.then((info) => {
        // 主动 destroy（页面卸载/切换回退）reason 为 'destroyed'，属正常；
        // 仅对 GPU 进程重置/丢失（'unknown'）告警并触发回退。
        if (info.reason !== 'destroyed') console.warn('[WebGPU] device lost:', info.message);
        r.destroyed = true;
      });
      return r;
    } catch (err) {
      console.warn('[WebGPU] 初始化失败，回退 Canvas2D:', err);
      return null;
    }
  }

  /** 设置画布 backing 尺寸（CSS 尺寸 × dpr × 自适应缩放） */
  resize(cssW: number, cssH: number, dpr: number, scale: number): void {
    const w = Math.max(2, Math.round(cssW * dpr * scale));
    const h = Math.max(2, Math.round(cssH * dpr * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = w;
    this.height = h;
  }

  setSteps(steps: number): void {
    this.steps = steps;
  }

  private writeUniforms(time: number, input: FlameFrameInput): void {
    const u = this.uniformData;
    u.fill(0);
    const { burner, params, result } = input;
    const o = result.rings.outer;
    const i = result.rings.inner;
    const v = (x: number, y: number, z: number, w: number, off: number) => {
      u[off] = x;
      u[off + 1] = y;
      u[off + 2] = z;
      u[off + 3] = w;
    };
    // res @0
    v(this.width, this.height, time, this.steps, 0);
    // view @4：与 flame2d.computeView 同构（backing 像素）
    const pxPerMM = Math.min(this.width / 330, this.height / 175);
    v(pxPerMM, this.width / 2, this.height * 0.8, 0, 4);
    // wind @8
    v(o.bendX, o.bendZ, params.windSpeed, 0, 8);
    // pot @12
    v(params.potHeight, params.potRadius, params.alpha, 0, 12);
    // ringO @16: geom
    v(o.radius, o.flameHeight, o.innerHeight, o.holeCount, 16);
    // ringO.shape @20
    v(Math.tan((burner.outer.tilt * Math.PI) / 180), o.liftGap, burner.outer.holeDiameter, o.intensity, 20);
    // ringO.tint @24
    v(o.palette.yellowMix, o.palette.flashMix, o.palette.liftMix, 0, 24);
    // ringI.geom @28
    v(i.radius, i.flameHeight, i.innerHeight, i.holeCount, 28);
    // ringI.shape @32
    v(Math.tan((burner.inner.tilt * Math.PI) / 180), i.liftGap, burner.inner.holeDiameter, i.intensity, 32);
    // ringI.tint @36
    v(i.palette.yellowMix, i.palette.flashMix, i.palette.liftMix, 0, 36);
    // palO @40..59 (5 vec4)
    const writePal = (pal: typeof o.palette, off: number) => {
      u[off] = pal.core[0];
      u[off + 1] = pal.core[1];
      u[off + 2] = pal.core[2];
      u[off + 3] = 1;
      u[off + 4] = pal.inner[0];
      u[off + 5] = pal.inner[1];
      u[off + 6] = pal.inner[2];
      u[off + 7] = 1;
      u[off + 8] = pal.outer[0];
      u[off + 9] = pal.outer[1];
      u[off + 10] = pal.outer[2];
      u[off + 11] = 1;
      u[off + 12] = pal.tip[0];
      u[off + 13] = pal.tip[1];
      u[off + 14] = pal.tip[2];
      u[off + 15] = 1;
      u[off + 16] = pal.glow[0];
      u[off + 17] = pal.glow[1];
      u[off + 18] = pal.glow[2];
      u[off + 19] = 1;
    };
    writePal(o.palette, 40);
    writePal(i.palette, 60);
    // 共用到 float 索引 79；缓冲 128 floats 足够
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u.buffer, 0, 80 * 4);
  }

  render(time: number, input: FlameFrameInput): void {
    if (this.destroyed) return;
    try {
      this.writeUniforms(time, input);
      const texture = this.context.getCurrentTexture();
      const view = texture.createView();
      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view,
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
    } catch (err) {
      console.warn('[WebGPU] 帧渲染异常:', err);
      this.destroyed = true;
    }
  }

  dispose(): void {
    this.destroyed = true;
    try {
      this.uniformBuffer?.destroy();
      this.device?.destroy();
    } catch {
      /* noop */
    }
  }
}
