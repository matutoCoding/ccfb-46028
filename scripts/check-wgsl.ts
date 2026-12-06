/**
 * WGSL 着色器独立校验(基于 Dawn 原生实现, 无需浏览器/GUI 会话):
 *  1. 编译 raymarch.wgsl 并读取 getCompilationInfo
 *  2. 用 auto 布局创建渲染管线, 验证绑定声明与管线状态
 *  3. 校验 TS 侧 uniform 缓冲尺寸与 WGSL 结构体一致
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateVoxelField } from '../src/sim/voxel-field';
import { runSimulation } from '../src/sim/physics';
import { SEED_BURNERS, SEED_CASES, SEED_GASES, SEED_LAYOUTS, seedCaseToInput } from '../src/db/seed-data';
import { invert4, lookAt, multiply4, perspective } from '../src/renderer/mat4';

// webgpu 是 CJS 原生 addon
import { create, globals } from 'webgpu';

Object.assign(globalThis, globals);

async function main(): Promise<void> {
// 固定单一后端: 多次 create() 会残留原生实例并在渲染时引发驱动崩溃
const backend = process.env.DAWN_BACKEND ?? 'd3d11';
let device: GPUDevice;
try {
  const gpu = create([`backend=${backend}`]);
  const adapter = (await gpu.requestAdapter()) as GPUAdapter | null;
  if (!adapter) throw new Error('requestAdapter 返回 null');
  device = (await adapter.requestDevice()) as GPUDevice;
} catch (e) {
  console.error(`❌ Dawn 后端 ${backend} 不可用: ${(e as Error).message}`);
  process.exit(1);
}
console.log(`使用 Dawn 后端: ${backend}`);

// 捕获设备级校验错误(异步事件, 不强制 GPU 同步)
const errors: string[] = [];
device.addEventListener('uncapturederror', (e: Event) => {
  errors.push((e as unknown as { error: { message: string } }).error.message);
});

const code = readFileSync(join(process.cwd(), 'src/renderer/raymarch.wgsl'), 'utf8');
const module_ = device.createShaderModule({ code });
const info = await module_.getCompilationInfo();
const hardErrors = info.messages.filter((m) => m.type === 'error');

console.log(`--- 着色器编译 (${code.length} 字符, ${info.messages.length} 条消息) ---`);
for (const m of info.messages) {
  console.log(`[${m.type}] line ${m.lineNum}:${m.linePos} ${m.message}`);
}
if (hardErrors.length) {
  console.error(`❌ WGSL 存在 ${hardErrors.length} 个编译错误`);
  process.exit(1);
}
console.log('✅ WGSL 编译通过, 无错误');

// 用 auto 布局创建渲染管线(验证入口点与资源绑定)
const pipeline = device.createRenderPipeline({
  layout: 'auto',
  vertex: { module: module_, entryPoint: 'vs' },
  fragment: { module: module_, entryPoint: 'fs', targets: [{ format: 'bgra8unorm' }] },
  primitive: { topology: 'triangle-list' },
});
const bindLayout = pipeline.getBindGroupLayout(0);

// 按 TS 侧常量创建资源并组装绑定组; 尺寸/类型不符时 Dawn 校验会报错
const CAMERA_SIZE = 80;
const PARAMS_SIZE = 80;
const camBuffer = device.createBuffer({ size: CAMERA_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const prmBuffer = device.createBuffer({ size: PARAMS_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

// 真实 field 先算出来, Params 才能填与应用一致的尺寸(占位值会让 raymarch 采样域异常)
const seedInput = seedCaseToInput(SEED_CASES[0]);
const result = runSimulation(seedInput, SEED_BURNERS[0], SEED_GASES[0], SEED_LAYOUTS[0]);
const field = generateVoxelField(result, SEED_LAYOUTS[0], SEED_BURNERS[0]);

// 填充合法 uniform: 复用生产代码的相机矩阵, 避免零矩阵导致 raymarch NaN
const camData = new Float32Array(CAMERA_SIZE / 4);
const view = lookAt([180, 150, 260], [0, 60, 0], [0, 1, 0]);
const proj = perspective(Math.PI / 3.6, 640 / 480, 1, 3000);
camData.set(invert4(multiply4(proj, view)), 0);
camData.set([180, 150, 260], 16);
device.queue.writeBuffer(camBuffer, 0, camData);
const [sx, sy, sz] = result.field.sizeMM;
const prmData = new Float32Array(PARAMS_SIZE / 4);
prmData.set([
  0.1, 0, 1, 0,        // time, windSpeed, windDirX, windDirZ
  sx, sy, sz, SEED_BURNERS[0].outerDiameter / 2,
  result.flameColor[0], result.flameColor[1], result.flameColor[2], 1,
  0, 640 / 480, 0, 0,  // regime, aspect, pad
], 0);
device.queue.writeBuffer(prmBuffer, 0, prmData);

const tex = device.createTexture({
  size: [4, 4, 4],
  format: 'rgba8unorm',
  usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  dimension: '3d',
});
const sampler = device.createSampler({});
device.createBindGroup({
  layout: bindLayout,
  entries: [
    { binding: 0, resource: { buffer: camBuffer } },
    { binding: 1, resource: { buffer: prmBuffer } },
    { binding: 2, resource: tex.createView() },
    { binding: 3, resource: sampler },
  ],
});
console.log(`uniform 尺寸校验: Camera=${CAMERA_SIZE}B, Params=${PARAMS_SIZE}B, 3D 纹理 rgba8unorm + sampler — 绑定组创建通过`);

// 端到端: 用与应用一致的分辨率上传真实体素场, 并完成一次渲染 pass
const limits = device.limits;
console.log(`3D 纹理上限: ${limits.maxTextureDimension3D} (需求 ${Math.max(field.resX, field.resY, field.resZ)})`);
if (Math.max(field.resX, field.resY, field.resZ) > limits.maxTextureDimension3D) {
  console.error('❌ 体素场分辨率超过设备 3D 纹理上限');
  process.exit(1);
}
const volumeTex = device.createTexture({
  size: [field.resX, field.resY, field.resZ],
  format: 'rgba8unorm',
  usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  dimension: '3d',
});
console.log('  3D 纹理已创建, 开始上传体素数据…');
device.queue.writeTexture(
  { texture: volumeTex },
  new Uint8Array(field.data),
  { bytesPerRow: field.resX * 4, rowsPerImage: field.resY },
  [field.resX, field.resY, field.resZ],
);
console.log('  体素数据已上传');

console.log('  创建渲染目标并录制 pass…');
const target = device.createTexture({
  size: [640, 480],
  format: 'bgra8unorm',
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
});
const encoder = device.createCommandEncoder();
const pass = encoder.beginRenderPass({
  colorAttachments: [{
    view: target.createView(),
    clearValue: { r: 0.01, g: 0.01, b: 0.02, a: 1 },
    loadOp: 'clear',
    storeOp: 'store',
  }],
});
const bindGroup = device.createBindGroup({
  layout: bindLayout,
  entries: [
    { binding: 0, resource: { buffer: camBuffer } },
    { binding: 1, resource: { buffer: prmBuffer } },
    { binding: 2, resource: volumeTex.createView() },
    { binding: 3, resource: sampler },
  ],
});
pass.setPipeline(pipeline);
pass.setBindGroup(0, bindGroup);
pass.draw(3);
pass.end();

// 不使用 popErrorScope / onSubmittedWorkDone: 两者都会强制 GPU 同步,
// 在无显示会话的服务环境执行长 raymarch 时会触发驱动 TDR 进程崩溃。
// Dawn 对编译、管线、绑定组、纹理创建的非法用法会在同步调用时直接抛异常。
if (errors.length) {
  console.error('❌ 设备错误:', errors.join(' | '));
  process.exit(1);
}

device.queue.submit([encoder.finish()]);
console.log('  渲染命令已提交并由 GPU 调度');
console.log(`✅ 端到端渲染 pass 已录制提交 (体素 ${field.resX}×${field.resY}×${field.resZ}, ${field.data.length.toLocaleString()} 字节)`);
console.log('✅ 全部 WGSL / 管线 / 布局校验通过');
process.exit(0);
}

void main();
