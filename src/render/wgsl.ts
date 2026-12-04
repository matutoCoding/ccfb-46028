// ============================================================
// 火焰体积渲染 WGSL 着色器（v2 柔化场）
// 全屏三角形 + 光线步进（ray marching）解析密度场：
//  - 每个火孔环用"角向舌形 + 每舌哈希变异"重建 N 个火焰舌，
//    舌高/宽窄/亮度逐舌确定性不同，避免机械梳齿；
//  - FBM 域扭曲 + 密度调制打破周期结构，形成湍流体积感；
//  - 连续焰幕包络填充舌间空隙，外焰颜色由 yellowFactor 混合；
//  - 亮蓝白内焰锥、回火根部红橙辉光；
//  - 风偏用随高度 1.7 次幂的弯曲位移；离焰抬升/回火回退移动焰根。
// 时间只驱动相位/湍流，仿真结果本身与渲染时钟无关。
// ============================================================

export const FLAME_WGSL = /* wgsl */ `
struct Uniforms {
  res: vec4f,        // x: 帧缓冲宽 px, y: 高 px, z: 时间 s, w: 保留
  camEye: vec4f,     // xyz: 相机位置 mm, w: tan(fov/2)
  camRight: vec4f,   // xyz: 相机右向量
  camUp: vec4f,      // xyz: 相机上向量
  camFwd: vec4f,     // xyz: 相机前向量
  flame0: vec4f,     // x: 外环高度, y: 内环高度, z: 黄焰因子, w: 闪烁强度
  flame1: vec4f,     // x: 离焰抬升 gap, y: 回火回退深度, z: 焰尖风偏 mm, w: 风向 x
  flame2: vec4f,     // x: 风向 z, y: 启用环数, z: 包围半径 mm, w: 步进质量
  ringA: array<vec4f, 4>, // x: 环半径, y: 孔数, z: 孔径 mm, w: 倾角 rad
  ringB: array<vec4f, 4>, // x: 火焰长度, y: 内锥高, z: 启用标志, w: 相位
};

@group(0) @binding(0) var<uniform> u: Uniforms;

fn hash11(n: f32) -> f32 {
  return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
}

fn hash31(p: vec3f) -> f32 {
  return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453123);
}

fn vnoise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let t = f * f * (3.0 - 2.0 * f);
  let n000 = hash31(i);
  let n100 = hash31(i + vec3f(1.0, 0.0, 0.0));
  let n010 = hash31(i + vec3f(0.0, 1.0, 0.0));
  let n110 = hash31(i + vec3f(1.0, 1.0, 0.0));
  let n001 = hash31(i + vec3f(0.0, 0.0, 1.0));
  let n101 = hash31(i + vec3f(1.0, 0.0, 1.0));
  let n011 = hash31(i + vec3f(0.0, 1.0, 1.0));
  let n111 = hash31(i + vec3f(1.0, 1.0, 1.0));
  let nx00 = mix(n000, n100, t.x);
  let nx10 = mix(n010, n110, t.x);
  let nx01 = mix(n001, n101, t.x);
  let nx11 = mix(n011, n111, t.x);
  let nxy0 = mix(nx00, nx10, t.y);
  let nxy1 = mix(nx01, nx11, t.y);
  return mix(nxy0, nxy1, t.z);
}

fn fbm(p: vec3f) -> f32 {
  var v = 0.0;
  var a = 0.55;
  var q = p;
  for (var i: i32 = 0; i < 3; i = i + 1) {
    v = v + a * vnoise(q);
    q = q * 2.07 + vec3f(11.3, 7.7, 5.1);
    a = a * 0.5;
  }
  return v;
}

// 角向舌形：period 为一个孔周期内的位置（0/1 为孔中心），返回 0..1 软峰
fn tongueAngular(ang: f32, nHoles: f32) -> f32 {
  let period = fract(ang / 6.2831853 + 0.5);
  let d = abs(period - 0.5) * 2.0; // 0=中心 1=边界
  return 1.0 - smoothstep(0.05, 0.95, d);
}

// 返回 vec4(密度, 发射 r, g, b)；发射颜色已含密度权重
fn flameField(p: vec3f, time: f32) -> vec4f {
  var dens = 0.0;
  var emit = vec3f(0.0);

  let yellow = u.flame0.z;
  let flick = u.flame0.w;
  let liftGap = u.flame1.x;
  let flashDepth = u.flame1.y;
  let tipDrift = u.flame1.z;
  let windVec = vec2f(u.flame1.w, u.flame2.x);
  let ringCount = i32(u.flame2.y + 0.5);
  let rootY = liftGap - flashDepth;
  let fbSev = clamp(flashDepth / 18.0, 0.0, 1.0);

  let blueLow = vec3f(0.06, 0.24, 0.95);
  let blueHigh = vec3f(0.25, 0.58, 1.0);
  let yelLow = vec3f(1.0, 0.36, 0.02);
  let yelHigh = vec3f(1.0, 0.64, 0.08);

  for (var i: u32 = 0u; i < 4u; i = i + 1u) {
    if (i >= u32(ringCount)) { break; }
    let A = u.ringA[i];
    let B = u.ringB[i];
    if (B.z < 0.5) { continue; }

    let R = A.x;
    let nHoles = A.y;
    let holeD = A.z;
    let tilt = A.w;
    let H = B.x;
    let coneH = B.y;
    let phase = B.w;

    let yLocal = p.y - rootY;
    let tRaw = yLocal / H;
    if (tRaw < -0.08 || tRaw > 1.18) { continue; }
    let tc = clamp(tRaw, 0.0, 1.0);

    // 风弯曲：根部不动、顶部最大
    let bend = tipDrift * pow(tc, 1.7);
    let qxz0 = p.xz - windVec * bend;

    // 湍流域扭曲（打破严格周期与梳齿感）
    let warp1 = fbm(vec3f(qxz0 * 0.028, p.y * 0.045 - time * (1.2 + flick * 2.0)) + vec3f(phase * 11.0, phase * 3.0, phase * 7.0));
    let warp2 = fbm(vec3f(qxz0 * 0.07 + 7.0, p.y * 0.09 - time * 2.2) + vec3f(phase * 5.0));
    let rho = length(qxz0) + (warp1 - 0.5) * 15.0;
    let theta = atan2(qxz0.y, qxz0.x) + (warp2 - 0.5) * 0.32;
    let rCenter = R + tan(tilt) * yLocal + (warp1 - 0.5) * 5.0;
    let ang = theta * nHoles;

    // 每舌确定性变异（高度/亮度/宽窄），由角向舌序号哈希
    let tongueIdx = floor(ang / 6.2831853);
    let hJit = 0.82 + 0.36 * hash11(tongueIdx * 1.37 + phase * 17.3);
    let bJit = 0.72 + 0.55 * hash11(tongueIdx * 2.11 + phase * 7.7);
    let wJit = 0.85 + 0.30 * hash11(tongueIdx * 0.73 + phase * 3.3);

    let tEff = yLocal / max(H * hJit, 1.0);
    if (tEff < -0.05 || tEff > 1.15) { continue; }
    let te = clamp(tEff, 0.0, 1.0);

    let nz = fbm(vec3f(qxz0 * 0.05, p.y * 0.055 - time * (1.5 + flick * 2.4)) + vec3f(phase * 17.0, phase * 9.0, phase * 23.0));
    let turb = 0.55 + 0.9 * nz;
    let angular = mix(0.32, 1.0, tongueAngular(ang, nHoles));

    // ---- 连续焰幕包络（合并外焰的柔软本体）----
    let wEnv = (holeD * 2.2 + te * H * 0.20) * wJit;
    let drEnv = (rho - rCenter) / wEnv;
    let envRadial = exp(-drEnv * drEnv * 0.9);
    let vProf = smoothstep(0.0, 0.06, te) * (1.0 - smoothstep(0.55, 1.05, te));
    let dEnvelope = envRadial * vProf * (0.5 + 0.5 * turb) * 0.9;

    // ---- 单舌外焰 ----
    let wTongue = (holeD * 1.1 + te * H * 0.13) * wJit;
    let drT = (rho - rCenter) / wTongue;
    let tongueRadial = exp(-drT * drT * 1.5);
    let dTongue = tongueRadial * angular * vProf * turb * bJit * 1.15;

    let dOut = dEnvelope + dTongue;
    dens = dens + dOut;

    // 外焰颜色：根部偏蓝、中段亮蓝；黄焰只在中上部析碳区着色，
    // 根部保留蓝色反应区，避免蓝↔橙 RGB 直接混合发紫。
    var outCol = mix(blueLow, blueHigh, clamp(te * 1.4, 0.0, 1.0));
    let yCol = mix(yelLow, yelHigh, clamp(te * 1.1, 0.0, 1.0));
    let yGate = smoothstep(0.06, 0.42, te);
    let yMix = clamp(yellow * 1.25, 0.0, 1.0) * yGate;
    outCol = mix(outCol, yCol, yMix);
    let bright = 1.0 + yellow * 1.0 + 0.22 * nz + 0.15 * bJit;
    emit = emit + outCol * dOut * 1.7 * bright;

    // ---- 内焰锥：亮蓝白核心（每孔一个紧锥）----
    let hc = max(coneH, H * 0.16) * hJit;
    let tci = yLocal / hc;
    if (tci >= 0.0 && tci <= 1.2) {
      let wCore = (holeD * 0.55 + max(tci, 0.0) * holeD * 0.5) * wJit;
      let drC = (rho - rCenter) / wCore;
      let angC = tongueAngular(ang, nHoles);
      let core = exp(-drC * drC * 2.6)
               * (0.4 + 0.6 * angC)
               * smoothstep(0.0, 0.12, tci)
               * (1.0 - smoothstep(0.35, 1.05, tci));
      let dCore = core * (0.9 + 0.5 * nz) * bJit;
      dens = dens + dCore * 1.5;
      var coreCol = mix(vec3f(0.45, 0.72, 1.0), vec3f(0.93, 0.97, 1.0), clamp(1.0 - tci, 0.0, 1.0));
      // 黄焰严重时内锥仍偏蓝白（内焰是反应区），仅轻微暖化
      coreCol = mix(coreCol, vec3f(1.0, 0.9, 0.7), yellow * 0.25);
      emit = emit + coreCol * dCore * 3.4;
    }

    // ---- 回火：炉头内根部红橙辉光 ----
    if (fbSev > 0.01) {
      let rootBand = exp(-pow((p.y + flashDepth * 0.55) / (6.0 + flashDepth * 0.5), 2.0));
      let fb = rootBand * envRadial * (0.4 + 0.6 * angular) * fbSev;
      dens = dens + fb * 0.8;
      emit = emit + vec3f(1.0, 0.26, 0.05) * fb * 3.2;
    }
  }

  return vec4f(dens, emit.r, emit.g, emit.b);
}

struct VOut {
  @builtin(position) pos: vec4f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var pts = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(pts[vi], 0.0, 1.0);
  return o;
}

fn slab(ro: f32, rd: f32, lo: f32, hi: f32) -> vec2f {
  if (abs(rd) < 1e-7) {
    if (ro < lo || ro > hi) { return vec2f(1e9, -1e9); }
    return vec2f(-1e9, 1e9);
  }
  let a = (lo - ro) / rd;
  let b = (hi - ro) / rd;
  return vec2f(min(a, b), max(a, b));
}

@fragment
fn fs(@builtin(position) fragPos: vec4f) -> @location(0) vec4f {
  let W = u.res.x;
  let H = u.res.y;
  let time = u.res.z;

  let uv = vec2f(fragPos.x / W, 1.0 - fragPos.y / H);
  let ndc = uv * 2.0 - 1.0;
  let aspect = W / H;
  let th = u.camEye.w;
  let ro = u.camEye.xyz;
  let rd = normalize(
    u.camFwd.xyz
    + u.camRight.xyz * (ndc.x * th * aspect)
    + u.camUp.xyz * (ndc.y * th)
  );

  let flashDepth = u.flame1.y;
  let outerH = u.flame0.x;
  let liftGap = u.flame1.x;
  let boundR = u.flame2.z;
  let yMin = -flashDepth - 10.0;
  let yMax = liftGap - flashDepth + outerH + 34.0;
  let bmin = vec3f(-boundR, yMin, -boundR);
  let bmax = vec3f(boundR, yMax, boundR);

  let sx = slab(ro.x, rd.x, bmin.x, bmax.x);
  let sy = slab(ro.y, rd.y, bmin.y, bmax.y);
  let sz = slab(ro.z, rd.z, bmin.z, bmax.z);
  let tNear = max(max(sx.x, sy.x), sz.x);
  let tFar = min(min(sx.y, sy.y), sz.y);
  if (tFar < max(tNear, 0.0)) {
    return vec4f(0.0, 0.0, 0.0, 0.0);
  }

  let tStart = max(tNear, 0.0);
  let STEPS = 56;
  let ds = (tFar - tStart) / f32(STEPS);
  let ABS_K = 0.013;
  let EMIT_K = 0.011;

  var T = 1.0;
  var col = vec3f(0.0);
  for (var i: i32 = 0; i < STEPS; i = i + 1) {
    let t = tStart + (f32(i) + 0.5) * ds;
    let p = ro + rd * t;
    let f = flameField(p, time);
    let d = f.x;
    if (d > 0.001) {
      let trans = exp(-d * ABS_K * ds);
      col = col + T * f.yzw * ds * EMIT_K;
      T = T * trans;
      if (T < 0.015) { break; }
    }
  }

  let alpha = clamp(1.0 - T, 0.0, 1.0);
  return vec4f(col, alpha);
}
`;
