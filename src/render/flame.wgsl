// 火焰体渲染 WGSL：全屏三角形 + 光线步进（ray marching）
// 火孔环用周期性解析场求值，O(rings × steps)，与火孔数量无关，保证帧率。

const MAX_RINGS: u32 = 4u;

struct SimUniforms {
  ringCount   : u32,
  condition   : u32,   // 0 正常 1 黄焰 2 离焰 3 回火
  renderSeed  : u32,
  _pad0       : u32,
  tiltTan     : f32,
  windDirX    : f32,
  windDirZ    : f32,
  yellowIndex : f32,
  rings       : array<vec4<f32>, 4>,
  // 每个 ring 的 vec4: x=半径 y=火焰高度 z=离地间隙 w=(倾角cos,倾角sin,孔数,状态) 打包两个 vec4
  ringExtra   : array<vec4<f32>, 4>,
};

struct CameraUniforms {
  eye       : vec3<f32>,
  _pad0     : f32,
  targetPos : vec3<f32>,
  _pad1     : f32,
  invAspect : f32,
  tanFov    : f32,
  time      : f32,
  _pad2     : f32,
};

@group(0) @binding(0) var<uniform> sim: SimUniforms;
@group(0) @binding(1) var<uniform> cam: CameraUniforms;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) ndc: vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  // 全屏三角形
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(3.0, 1.0),
    vec2<f32>(-1.0, 1.0),
  );
  var out: VSOut;
  out.pos = vec4<f32>(p[vi], 0.0, 1.0);
  out.ndc = p[vi];
  return out;
}

fn hash31(p3: vec3<f32>) -> f32 {
  var p = fract(p3 * 0.1031);
  p = p + dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

fn vnoise(p: vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash31(i + vec3<f32>(0.0, 0.0, 0.0));
  let n100 = hash31(i + vec3<f32>(1.0, 0.0, 0.0));
  let n010 = hash31(i + vec3<f32>(0.0, 1.0, 0.0));
  let n110 = hash31(i + vec3<f32>(1.0, 1.0, 0.0));
  let n001 = hash31(i + vec3<f32>(0.0, 0.0, 1.0));
  let n101 = hash31(i + vec3<f32>(1.0, 0.0, 1.0));
  let n011 = hash31(i + vec3<f32>(0.0, 1.0, 1.0));
  let n111 = hash31(i + vec3<f32>(1.0, 1.0, 1.0));
  let x00 = mix(n000, n100, u.x);
  let x10 = mix(n010, n110, u.x);
  let x01 = mix(n001, n101, u.x);
  let x11 = mix(n011, n111, u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

fn fbm(p: vec3<f32>) -> f32 {
  var v = 0.0;
  var amp = 0.5;
  var q = p;
  for (var k = 0; k < 3; k = k + 1) {
    v = v + amp * vnoise(q);
    q = q * 2.02 + vec3<f32>(11.7, 5.1, 7.3);
    amp = amp * 0.5;
  }
  return v;
}

// 世界坐标下某点相对某环的火焰密度与内外焰标记
struct FlameSample {
  density: f32,
  inner: f32,   // 内焰（预混锥）权重
};

fn sampleRing(idx: u32, wp: vec3<f32>) -> FlameSample {
  let r = sim.rings[idx];          // x 半径 y 高度 z 间隙 w 孔径
  let e = sim.ringExtra[idx];      // x tiltCos y tiltSin z portCount w condition
  let radius = r.x;
  let height = max(r.y, 1.0);
  let baseY = r.z;
  let portD = max(r.w, 0.5);
  let cond = u32(e.w + 0.5);

  var out: FlameSample;
  out.density = 0.0;
  out.inner = 0.0;

  // 风偏：随高度线性平移火焰轴（水平面上的 2D 距离计算）
  let windShift = sim.tiltTan * wp.y;
  let px = wp.x - sim.windDirX * windShift;
  let pz = wp.z - sim.windDirZ * windShift;
  let planar = length(vec2<f32>(px, pz));
  let relY = wp.y - baseY;
  if (relY <= 0.0) {
    return out;
  }

  // 到最近火孔中心的 2D（水平面）距离：径向偏差 + 周向偏差
  let radial = planar - radius;
  let ang = atan2(pz, px);
  let nPorts = max(e.z, 1.0);
  let cell = 6.2831853 / nPorts;
  let da = abs(((ang + 3.14159265) % cell) - cell * 0.5);
  let arcDist = radius * da;
  let d2 = radial * radial + arcDist * arcDist;

  // 确定性湍流噪声（渲染种子参与，固定步长时间缓慢演化）
  let seedOff = f32(sim.renderSeed % 1024u) * 0.37;
  let n = fbm(vec3<f32>(px * 0.05 + seedOff, relY * 0.06 - cam.time * 0.8, pz * 0.05));
  let turb = 0.72 + 0.55 * n;

  // ---- 回火：火焰缩入孔内，仅孔口上方有极短蓝色射流 ----
  if (cond == 3u) {
    let jetH = max(portD * 2.4, 2.5);
    if (relY >= jetH) {
      return out;
    }
    let jt = relY / jetH;
    let jetR = portD * 0.85 * (1.0 - 0.35 * jt) + 0.4;
    let gj = exp(-d2 / (2.0 * jetR * jetR + 0.02));
    out.density = 1.5 * gj * (1.0 - jt * 0.6) * turb;
    out.inner = gj;
    return out;
  }

  let t = clamp(relY / height, 0.0, 1.0);
  if (t >= 1.0) {
    return out;
  }

  // ---- 分立竖直羽流：窄羽流沿高度先略扩再收窄，保持竖直柱状 ----
  let plumeR = portD * (0.62 + 0.4 * sin(3.14159 * t) * (1.0 - 0.3 * t));
  let cross = exp(-d2 / (2.0 * plumeR * plumeR + 0.02));

  // 轴向包络：根部满、近尖部平滑收尽（竖直拉伸的羽流轮廓）
  let axial = pow(max(1.0 - t, 0.001), 0.85) * (0.55 + 0.45 * sin(3.14159 * min(t * 1.15, 1.0)));
  var dens = 1.35 * cross * axial * turb;

  // ---- 内焰预混锥：锥顶在 0.5H，仅存在于羽流核心 ----
  let coneH = height * 0.5;
  if (relY < coneH) {
    let ct = relY / coneH;
    let coneR = portD * 0.78 * (1.0 - ct) + 0.25;
    let gc = exp(-d2 / (2.0 * coneR * coneR + 0.02));
    out.inner = gc * (1.0 - ct * 0.5);
  }

  // 离焰：根部密度衰减，整体上移的悬空感（baseY 已在物理层给出间隙）
  if (cond == 2u) {
    let rootFade = clamp(relY / max(portD * 1.2, 1.0), 0.15, 1.0);
    dens = dens * rootFade;
  }

  out.density = dens;
  return out;
}

fn flameField(wp: vec3<f32>) -> vec4<f32> {
  // xyz = 内焰权重外的密度，w = 内焰权重
  var d = 0.0;
  var inner = 0.0;
  for (var i = 0u; i < sim.ringCount; i = i + 1u) {
    let s = sampleRing(i, wp);
    d = d + s.density;
    inner = inner + s.inner;
  }
  return vec4<f32>(d, inner, 0.0, 0.0);
}

fn flameColor(field: vec4<f32>) -> vec3<f32> {
  let d = field.x;
  let inner = field.y;
  // 蓝焰基色：内焰锥亮青蓝，外焰深蓝（适度压暗，避免过曝发白）
  let blueInner = vec3<f32>(0.28, 0.62, 1.0);
  let blueOuter = vec3<f32>(0.06, 0.22, 0.85);
  var col = blueOuter;
  let innerMix = clamp(inner / (d + 0.001), 0.0, 1.0);
  col = mix(col, blueInner, innerMix);

  // 黄焰：黄焰指数越高、越靠外焰区域越黄（碳粒白炽辐射），限幅防止过曝
  let yellowStrength = clamp(sim.yellowIndex, 0.0, 1.4);
  let yellow = vec3<f32>(1.0, 0.62, 0.16);
  let yellowMix = clamp(yellowStrength * 0.62 * (1.0 - innerMix), 0.0, 0.82);
  col = mix(col, yellow, yellowMix);
  return col;
}

fn makeRay(ndc: vec2<f32>) -> vec3<f32> {
  let fwd = normalize(cam.targetPos - cam.eye);
  let right = normalize(cross(fwd, vec3<f32>(0.0, 1.0, 0.0)));
  let up = cross(right, fwd);
  let dir = normalize(
    fwd
      + right * (ndc.x * cam.tanFov / cam.invAspect)
      + up * (ndc.y * cam.tanFov),
  );
  return dir;
}

fn acesTone(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn intersectGround(ro: vec3<f32>, rd: vec3<f32>) -> f32 {
  if (rd.y >= -0.0001) {
    return 1e9;
  }
  return -ro.y / rd.y;
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
  let ro = cam.eye;
  let rd = makeRay(in.ndc);

  // 场景包围盒：x/z ±180mm，y 0..160mm
  let tGround = intersectGround(ro, rd);
  var t = 20.0;
  let tMax = min(420.0, tGround);

  var accum = vec3<f32>(0.0);
  var transmittance = 1.0;
  let steps = 56u;
  let stepLen = (tMax - t) / f32(steps);

  // 确定性抖动（同参数同帧序列 => 同结果）
  let jitter = hash31(vec3<f32>(in.ndc, f32(sim.renderSeed % 997u))) * stepLen;

  for (var i = 0u; i < steps; i = i + 1u) {
    let tt = t + f32(i) * stepLen + jitter;
    let wp = ro + rd * tt;
    let field = flameField(wp);
    let d = field.x;
    if (d > 0.01) {
      let col = flameColor(field);
      let alpha = clamp(d * stepLen * 0.075, 0.0, 0.92);
      // 发射-吸收模型（自发光火焰，无外部光照）
      accum = accum + transmittance * alpha * col * (0.9 + 0.6 * d);
      transmittance = transmittance * (1.0 - alpha);
      if (transmittance < 0.02) {
        break;
      }
    }
  }

  // 地面 / 背景
  var bg: vec3<f32>;
  if (tGround < 420.0 && tGround > 0.0) {
    let gp = ro + rd * tGround;
    let grid = 0.5 + 0.5 * ((floor(gp.x * 0.05) + floor(gp.z * 0.05)) % 2.0);
    bg = vec3<f32>(0.07, 0.075, 0.09) + grid * 0.012;
    // 炉头圆盘提示（半径 70mm 暗金属）
    let gr = length(gp.xz);
    if (gr < 70.0) {
      bg = vec3<f32>(0.16, 0.15, 0.14);
    }
    // 地面受热光晕（热流示意）
    accum = accum + transmittance * bg;
  } else {
    let grad = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    bg = mix(vec3<f32>(0.05, 0.06, 0.09), vec3<f32>(0.10, 0.12, 0.16), grad);
    accum = accum + transmittance * bg;
  }

  let mapped = acesTone(accum * 0.85);
  let gamma = pow(mapped, vec3<f32>(1.0 / 2.2));
  return vec4<f32>(gamma, 1.0);
}
