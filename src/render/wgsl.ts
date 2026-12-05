// ============================================================
// WGSL 火焰体渲染着色器
// 正交侧视光线步进：每条像素射线沿 z 穿过双环火焰体积；
// 密度场 = 外环外焰包络 + 各火孔内焰锥，含环向火孔纹理、
// 3D 值噪声湍流、时间闪烁、风致高度相关偏移、倾角外扩、离焰间隙。
// 颜色由 TS 物理模型计算的调色板 uniform 传入（与 Canvas2D 同源）。
// ============================================================

export const FLAME_WGSL = /* wgsl */ `
struct RingU {
  geom: vec4f,  // x: 环半径 mm  y: 外焰高度 mm  z: 内焰锥高度 mm  w: 火孔数
  shape: vec4f, // x: tan(倾角)  y: 离焰抬升间隙 mm  z: 孔径 mm  w: 亮度倍率
  tint: vec4f,  // x: yellowMix  y: flashMix  z: liftMix  w: 保留
};

struct Palette {
  core: vec4f,
  inner: vec4f,
  outer: vec4f,
  tip: vec4f,
  glow: vec4f,
};

struct Uniforms {
  res: vec4f,    // x: 画布宽 px  y: 画布高 px  z: 时间 s  w: 步进数
  view: vec4f,   // x: px/mm  y: 中心X px  z: 火孔平面Y(自上而下 px)  w: 保留
  wind: vec4f,   // x: 焰尖风偏X mm  y: 焰尖风偏Z mm  z: 风速 m/s  w: 保留
  pot: vec4f,    // x: 锅架高 mm  y: 锅底半径 mm  z: alpha  w: 保留
  ringO: RingU,
  ringI: RingU,
  palO: Palette,
  palI: Palette,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VOut {
  @builtin(position) pos: vec4f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var pts = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0)
  );
  var out: VOut;
  out.pos = vec4f(pts[vi], 0.0, 1.0);
  return out;
}

fn hash3(p: vec3f) -> f32 {
  var q = fract(p * 0.3183099 + vec3f(0.11, 0.17, 0.23));
  q = q * 17.0;
  return fract(q.x * q.y * q.z * (q.x + q.y + q.z));
}

fn vnoise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let t = f * f * (3.0 - 2.0 * f);
  let n000 = hash3(i + vec3f(0.0, 0.0, 0.0));
  let n100 = hash3(i + vec3f(1.0, 0.0, 0.0));
  let n010 = hash3(i + vec3f(0.0, 1.0, 0.0));
  let n110 = hash3(i + vec3f(1.0, 1.0, 0.0));
  let n001 = hash3(i + vec3f(0.0, 0.0, 1.0));
  let n101 = hash3(i + vec3f(1.0, 0.0, 1.0));
  let n011 = hash3(i + vec3f(0.0, 1.0, 1.0));
  let n111 = hash3(i + vec3f(1.0, 1.0, 1.0));
  let x00 = mix(n000, n100, t.x);
  let x10 = mix(n010, n110, t.x);
  let x01 = mix(n001, n101, t.x);
  let x11 = mix(n011, n111, t.x);
  let y0 = mix(x00, x10, t.y);
  let y1 = mix(x01, x11, t.y);
  return mix(y0, y1, t.z);
}

fn fbm(p: vec3f) -> f32 {
  return 0.62 * vnoise(p) + 0.38 * vnoise(p * 2.13 + vec3f(11.3, 7.7, 3.1));
}

// 返回 vec4(density, r, g, b)：density 为未乘亮度的场密度，rgb 为加权平均发射色
fn sampleRing(p: vec3f, ru: RingU, pal: Palette, windBend: vec2f, windScale: f32, time: f32) -> vec4f {
  let H = max(ru.geom.y, 1.0);
  let R = ru.geom.x;
  let N = max(ru.geom.w, 6.0);
  let tiltTan = ru.shape.x;
  let liftGap = ru.shape.y;
  let dHole = ru.shape.z;
  let y = p.y;

  if (y < -5.0 || y > H + 16.0) { return vec4f(0.0, 0.0, 0.0, 0.0); }

  // 风偏随高度非线性增长（焰尖最大），内环按自身高度比例缩放
  let yn = clamp(y / H, 0.0, 1.0);
  let off = windBend * windScale * pow(yn, 1.6);
  let q = p.xz - off;
  let rad = length(q);
  let theta = atan2(q.y, q.x);

  let rMax = R + abs(tiltTan) * H + 18.0 + length(windBend) * windScale;
  if (rad > rMax + 12.0) { return vec4f(0.0, 0.0, 0.0, 0.0); }

  let n = fbm(vec3f(p.x * 0.055, p.y * 0.08 + time * 0.55, p.z * 0.055) + vec3f(time * 0.12, 0.0, time * 0.07));
  let flick = 0.8 + 0.4 * n;

  var dTotal = 0.0;
  var cAcc = vec3f(0.0);

  // ---------- 外焰包络（环形火焰面 + 火孔角向纹理） ----------
  if (y >= liftGap - 2.0) {
    let yc = max(y - liftGap, 0.0);
    let Rcur = R + (tiltTan + 0.1) * yc;
    let tH = clamp(y / H, 0.0, 1.0);
    let sig = 2.0 + 5.2 * tH + dHole * 0.45;
    let band = exp(-((rad - Rcur) * (rad - Rcur)) / (2.0 * sig * sig));
    let phase = N * theta - time * 3.0 + 0.8 * sin(theta * 4.0 + time * 1.3);
    let ang = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(phase), 1.6);
    let root = smoothstep(liftGap - 1.0, liftGap + 7.0, y);
    let tipF = 1.0 - smoothstep(H * 0.66, H * 1.02, y + (n - 0.5) * 12.0);
    let dOut = band * ang * root * tipF * (0.5 + 0.75 * n) * flick * 0.9;
    let cOut = mix(pal.outer.rgb, pal.tip.rgb, smoothstep(0.25, 1.0, tH));
    let cBase = mix(pal.inner.rgb, cOut, smoothstep(0.0, 0.22, tH));
    dTotal += dOut;
    cAcc += cBase * dOut;
  }

  // ---------- 内焰锥（每个火孔的明亮预混锥） ----------
  let hIn = max(ru.geom.z, 1.0);
  if (y >= 0.0 && y <= hIn + 4.0) {
    let tI = clamp(y / hIn, 0.0, 1.0);
    let RcurIn = R + tiltTan * y * 0.6;
    let sigIn = 1.1 + 2.4 * tI + dHole * 0.25;
    let bandIn = exp(-((rad - RcurIn) * (rad - RcurIn)) / (2.0 * sigIn * sigIn));
    let phaseIn = N * theta + time * 2.0;
    let angIn = 0.62 + 0.38 * cos(phaseIn);
    let cone = smoothstep(0.0, 2.5, y) * (1.0 - smoothstep(hIn * 0.5, hIn, y + (n - 0.5) * 4.0));
    let dIn = bandIn * angIn * cone * (0.75 + 0.5 * n) * flick * 1.7;
    let cIn = mix(pal.inner.rgb, pal.core.rgb, smoothstep(0.0, 0.6, tI));
    dTotal += dIn;
    cAcc += cIn * dIn;
  }

  if (dTotal < 0.001) { return vec4f(0.0, 0.0, 0.0, 0.0); }
  return vec4f(dTotal, cAcc / dTotal);
}

@fragment
fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  // 帧缓冲坐标原点在左上、y 向下
  let wx = (frag.x - u.view.y) / u.view.x;
  let wy = (u.view.z - frag.y) / u.view.x;

  let ro = vec3f(wx, wy, -110.0);
  let rd = vec3f(0.0, 0.0, 1.0);
  let steps = max(u.res.w, 12.0);
  let ds = 220.0 / steps;

  var accA = 0.0;
  var accC = vec3f(0.0);

  for (var i = 0.0; i < steps; i = i + 1.0) {
    let p = ro + rd * (i * ds + ds * 0.5);

    let sO = sampleRing(p, u.ringO, u.palO, u.wind.xy, 1.0, u.res.z);
    let windScaleI = clamp(u.ringI.geom.y / max(u.ringO.geom.y, 1.0), 0.25, 1.0);
    let sI = sampleRing(p, u.ringI, u.palI, u.wind.xy, windScaleI, u.res.z);

    let dO = sO.x * u.ringO.shape.w;
    let dI = sI.x * u.ringI.shape.w;
    let d = dO + dI;
    if (d > 0.001) {
      let col = (sO.yzw * dO + sI.yzw * dI) / max(d, 1e-4);
      let alpha = clamp(d * ds * 0.03, 0.0, 0.55);
      let emit = col * d * ds * 0.052;
      accC += (1.0 - accA) * emit;
      accA += (1.0 - accA) * alpha;
      if (accA > 0.985) { break; }
    }
  }

  // 曝光 + 色调映射 + gamma
  var outC = vec3f(1.0) - exp(-accC * 1.55);
  outC = pow(max(outC, vec3f(0.0)), vec3f(0.4545));
  let a = clamp(accA * 1.12, 0.0, 1.0);
  // premultiplied alpha 画布
  return vec4f(outC * a, a);
}
`;
