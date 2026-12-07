/**
 * 火焰体渲染 WGSL 着色器。
 * 设计要点：
 * - 最多 4 个火孔环；环内火孔呈圆周均布，用角度取整解析求“最近火孔”，
 *   避免逐孔循环（每像素每步只遍历环，不遍历孔）。
 * - 3D value-noise + fbm 湍流，噪声由 seed 决定 → 同参数同帧画面一致。
 * - 前向到后 alpha 合成（发射-吸收模型，无散射），控制在 72 步以内保 30fps。
 * - 锅体/炉头用解析求交，与体渲染共用一条光线。
 */

export const FLAME_WGSL = /* wgsl */ `
struct Uniforms {
  resolution : vec4<f32>,   // xy: 像素尺寸, zw: 1/尺寸
  timeFrame  : vec4<f32>,   // x: 时间s, y: dt, z: seed, w: 帧号
  camPos     : vec4<f32>,
  camRight   : vec4<f32>,
  camUp      : vec4<f32>,
  camFwd     : vec4<f32>,   // w = tan(fov/2)
  flame      : vec4<f32>,   // x: 火焰高度mm, y: 顶端x偏移, z: 顶端z偏移, w: 风速
  flameColor : vec4<f32>,   // rgb, w: 工况编号 0蓝 1黄 2离焰 3回火
  mix1       : vec4<f32>,   // x: 一次空气比, y: 密度倍率, z: 锅高mm(0无锅), w: 锅半径mm
  burnerU    : vec4<f32>,   // x: 炉头外径mm, y: 环数, z/w 保留
  ringRadius : vec4<f32>,
  ringPortR  : vec4<f32>,
  ringTilt   : vec4<f32>,   // 弧度
  ringEn     : vec4<f32>,
  ringPorts  : vec4<i32>,
  innerConeH : vec4<f32>,   // 各环内锥高度 mm
};

@group(0) @binding(0) var<uniform> U : Uniforms;
@group(0) @binding(1) var<storage, read> heatProfile : array<f32>;

// 火孔面基准高度（mm）：火焰场与炉头顶面共用的基准
const PORT_BASE_Y = 0.0;

struct Ray { o : vec3<f32>, d : vec3<f32> };

fn hash3(p : vec3<i32>) -> f32 {
  var x = p;
  x = x * vec3<i32>(374761393, 668265263, 2147483647);
  var h = x.x ^ x.y ^ x.z;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return f32(h & 0x00ffffff) / f32(0x01000000);
}

fn vnoise(p : vec3<f32>) -> f32 {
  let i = vec3<i32>(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash3(i + vec3<i32>(0,0,0));
  let n100 = hash3(i + vec3<i32>(1,0,0));
  let n010 = hash3(i + vec3<i32>(0,1,0));
  let n110 = hash3(i + vec3<i32>(1,1,0));
  let n001 = hash3(i + vec3<i32>(0,0,1));
  let n101 = hash3(i + vec3<i32>(1,0,1));
  let n011 = hash3(i + vec3<i32>(0,1,1));
  let n111 = hash3(i + vec3<i32>(1,1,1));
  let nx00 = mix(n000, n100, u.x);
  let nx10 = mix(n010, n110, u.x);
  let nx01 = mix(n001, n101, u.x);
  let nx11 = mix(n011, n111, u.x);
  let nxy0 = mix(nx00, nx10, u.y);
  let nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

fn fbm(p : vec3<f32>) -> f32 {
  var sum = 0.0;
  var amp = 0.5;
  var q = p;
  for (var k = 0; k < 3; k = k + 1) {
    sum = sum + amp * vnoise(q);
    q = q * 2.03 + vec3<f32>(11.7, 5.1, 7.3);
    amp = amp * 0.5;
  }
  return sum;
}

// 光线-轴对齐圆柱（炉头，y∈[0,h]）求交，返回最近正 t；无交返回 -1
// 光线-轴对齐圆柱，可指定 y 区间 [yLo,yHi]
fn hitCylinderRange(ray : Ray, radius : f32, yLo : f32, yHi : f32) -> f32 {
  var best = -1.0;
  // 侧面
  let a = ray.d.x * ray.d.x + ray.d.z * ray.d.z;
  if (a > 1e-7) {
    let b = 2.0 * (ray.o.x * ray.d.x + ray.o.z * ray.d.z);
    let c = ray.o.x * ray.o.x + ray.o.z * ray.o.z - radius * radius;
    let disc = b * b - 4.0 * a * c;
    if (disc >= 0.0) {
      let sq = sqrt(disc);
      let t1 = (-b - sq) / (2.0 * a);
      let t2 = (-b + sq) / (2.0 * a);
      let y1 = ray.o.y + t1 * ray.d.y;
      let y2 = ray.o.y + t2 * ray.d.y;
      if (t1 > 0.001 && y1 >= yLo && y1 <= yHi) { best = t1; }
      else if (t2 > 0.001 && y2 >= yLo && y2 <= yHi) { best = t2; }
    }
  }
  // 顶面（yHi）与底面（yLo）
  if (abs(ray.d.y) > 1e-7) {
    let tt = (yHi - ray.o.y) / ray.d.y;
    if (tt > 0.001 && (best < 0.0 || tt < best)) {
      let p = ray.o + ray.d * tt;
      if (p.x * p.x + p.z * p.z <= radius * radius) { best = tt; }
    }
    let tb = (yLo - ray.o.y) / ray.d.y;
    if (tb > 0.001 && (best < 0.0 || tb < best)) {
      let p = ray.o + ray.d * tb;
      if (p.x * p.x + p.z * p.z <= radius * radius) { best = tb; }
    }
  }
  return best;
}

fn hitCylinder(ray : Ray, radius : f32, h : f32) -> f32 {
  return hitCylinderRange(ray, radius, 0.0, h);
}

// 光线-锅（平底圆柱，底面 y=potHeight，厚 6mm，半径 potR）
fn hitPotReal(ray : Ray) -> f32 {
  if (U.mix1.z <= 0.0) { return -1.0; }
  let r = U.mix1.w;
  let y0 = U.mix1.z;
  var best = -1.0;
  // 底面
  if (abs(ray.d.y) > 1e-7) {
    let t = (y0 - ray.o.y) / ray.d.y;
    if (t > 0.001) {
      let p = ray.o + ray.d * t;
      if (p.x * p.x + p.z * p.z <= r * r) { best = t; }
    }
  }
  // 侧面（y0..y0+6）
  let a = ray.d.x * ray.d.x + ray.d.z * ray.d.z;
  if (a > 1e-7) {
    let b = 2.0 * (ray.o.x * ray.d.x + ray.o.z * ray.d.z);
    let c = ray.o.x * ray.o.x + ray.o.z * ray.o.z - r * r;
    let disc = b * b - 4.0 * a * c;
    if (disc >= 0.0) {
      let sq = sqrt(disc);
      let t2 = (-b + sq) / (2.0 * a);
      if (t2 > 0.001 && (best < 0.0 || t2 < best)) {
        let y = ray.o.y + t2 * ray.d.y;
        if (y >= y0 && y <= y0 + 6.0) { best = t2; }
      }
    }
  }
  return best;
}

fn heatTint(radiusMm : f32) -> vec3<f32> {
  let rN = clamp(radiusMm / max(U.mix1.w, 1.0), 0.0, 0.999);
  let idx = i32(rN * 63.0);
  let v = heatProfile[idx];
  let vmax = max(heatProfile[63], max(heatProfile[0], 1.0));
  let t = clamp(v / vmax, 0.0, 1.0);
  // 深蓝 → 红 → 橙 → 黄
  let c1 = vec3<f32>(0.08, 0.12, 0.25);
  let c2 = vec3<f32>(0.85, 0.18, 0.08);
  let c3 = vec3<f32>(1.0, 0.75, 0.25);
  if (t < 0.55) { return mix(c1, c2, t / 0.55); }
  return mix(c2, c3, (t - 0.55) / 0.45);
}

// 单环火焰场，返回 xyz=发射颜色 w=密度
fn ringField(pWorld : vec3<f32>, ringIdx : i32) -> vec4<f32> {
  let R = U.ringRadius[ringIdx];
  let pr = U.ringPortR[ringIdx];
  let tilt = U.ringTilt[ringIdx];
  let n = U.ringPorts[ringIdx];
  let regime = i32(U.flameColor.w);
  let seed = U.timeFrame.z;
  let time = U.timeFrame.x;

  // 外焰高度取全局焰高，按环半径做小幅分层（外环略高、内环略矮），
  // 内锥高度 coneH 仅用于内焰锥高亮，不缩短外焰包络
  let coneH = max(U.innerConeH[ringIdx], 4.0);
  let ringFactor = clamp(0.78 + 0.22 * (R / max(U.burnerU.x * 0.5, 1.0)), 0.75, 1.0);
  let H = U.flame.x * ringFactor;

  // 风偏：随高度平方增长的横向位移（以火孔面为高度零点）
  let hN = clamp((pWorld.y - PORT_BASE_Y) / max(H, 1.0), 0.0, 1.3);
  var p = pWorld;
  p.x = p.x - U.flame.y * hN * hN;
  p.z = p.z - U.flame.z * hN * hN;

  if (p.y < PORT_BASE_Y - 4.0 || p.y > PORT_BASE_Y + H * 1.15) { return vec4<f32>(0.0); }

  let theta = atan2(p.z, p.x);
  // 最近火孔角度（解析取整，不逐孔循环）
  let turns = theta / (2.0 * 3.14159265) * f32(n);
  let nearest = (floor(turns) + 0.5) / f32(n) * 2.0 * 3.14159265;
  let angDist = abs(fract(turns) - 0.5) * 2.0; // 0=孔中心 1=两孔中间
  let qx = R * cos(nearest);
  let qz = R * sin(nearest);

  // 火孔出射轴（外倾 tilt）
  let axis = normalize(vec3<f32>(cos(nearest) * sin(tilt), cos(tilt),
                                 sin(nearest) * sin(tilt)));
  let rel = p - vec3<f32>(qx, PORT_BASE_Y, qz);
  let axial = dot(rel, axis);
  if (axial < 0.0 || axial > H * 1.1) { return vec4<f32>(0.0); }
  let lateral = length(rel - axis * axial);

  // 湍流（确定性：seed 偏移 + 时间驱动），减弱横向摆动让射流保持竖直
  let n3 = fbm(vec3<f32>(p.x * 0.045, p.y * 0.05 - time * 1.6, p.z * 0.045)
               + vec3<f32>(seed * 3.1, seed * 1.7, seed * 2.3));
  let curl = (n3 - 0.5) * (0.5 + 1.1 * hN);

  // 外焰包络：单孔射流，宽度严格限制在火孔半径量级，防止相邻孔融合成穹顶
  // 底部窄、中段略鼓（外焰反应区）、顶端收尖
  let hFrac = clamp(axial / H, 0.0, 1.0);
  let belly = 0.7 + 0.5 * sin(hFrac * 3.14159265); // 中段最宽
  let width = pr * (0.9 + 0.7 * belly) + 0.45;
  let envLat = exp(-pow((lateral - curl * hN) / width, 2.0));
  let axialFade = smoothstep(0.0, 2.0, axial) * exp(-max(axial - H, 0.0) / (H * 0.24 + 1.0));
  // 角向衰减：把每个孔的场限制在该孔附近，孔间中部留间隙（射流分离感）
  let angFade = exp(-pow(angDist * 1.7, 2.0));

  var density = envLat * axialFade * angFade;

  // 工况调制（高度均以火孔面 PORT_BASE_Y 为零点，用轴向 axial）
  if (regime == 2) {
    // 离焰：根部 8~14mm 出现脱火空隙
    density = density * smoothstep(8.0, 14.0, axial);
  }
  if (regime == 3) {
    // 回火：火焰压到火孔面附近，外焰极短
    let below = exp(-pow((axial - 1.0) / 3.5, 2.0)) * exp(-pow((lateral - pr) / (pr + 1.5), 2.0));
    density = max(density * smoothstep(0.0, 4.0, 6.0 - axial), below * 0.9);
  }

  density = density * U.mix1.y;
  if (density < 0.004) { return vec4<f32>(0.0); }

  // 内焰锥表面高亮（coneH 已在函数开头按该环内锥高度定义）
  var emission = vec3<f32>(0.0);
  if (coneH > 0.1 && axial < coneH && regime != 3) {
    let coneR = pr * (1.0 - axial / coneH);
    let coneGlow = exp(-pow((lateral - coneR) / 1.1, 2.0)) * (1.0 - axial / coneH);
    emission = emission + vec3<f32>(0.45, 0.7, 1.0) * coneGlow * 1.6;
  }

  // 外焰基色
  let blue = vec3<f32>(0.12, 0.34, 1.0);
  var base = blue * (0.5 + 0.5 * n3);
  if (regime == 1) {
    // 黄焰：中上部转为碳烟炽光（橙黄），根部保留蓝
    let yellowMix = smoothstep(H * 0.3, H * 0.65, axial);
    let soot = vec3<f32>(1.0, 0.62 + 0.2 * n3, 0.16);
    base = mix(base, soot, yellowMix * 0.92);
  } else if (regime == 2) {
    base = mix(base, vec3<f32>(0.55, 0.62, 1.0), 0.45);
  } else if (regime == 3) {
    base = mix(vec3<f32>(0.95, 0.3, 0.12), base, clamp(axial / H, 0.0, 1.0));
  }
  emission = emission + base * 0.85;
  return vec4<f32>(emission, density);
}

fn acesTonemap(x : vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

// 射线与轴对齐包围盒求交，返回 x=tNear y=tFar；不相交返回 (-1,-1)
fn hitAabb(ray : Ray, lo : vec3<f32>, hi : vec3<f32>) -> vec2<f32> {
  var tNear = -1e9;
  var tFar = 1e9;
  // x
  if (abs(ray.d.x) < 1e-7) {
    if (ray.o.x < lo.x || ray.o.x > hi.x) { return vec2<f32>(-1.0, -1.0); }
  } else {
    var t1 = (lo.x - ray.o.x) / ray.d.x;
    var t2 = (hi.x - ray.o.x) / ray.d.x;
    if (t1 > t2) { let tmp = t1; t1 = t2; t2 = tmp; }
    tNear = max(tNear, t1);
    tFar = min(tFar, t2);
  }
  // y
  if (abs(ray.d.y) < 1e-7) {
    if (ray.o.y < lo.y || ray.o.y > hi.y) { return vec2<f32>(-1.0, -1.0); }
  } else {
    var t1 = (lo.y - ray.o.y) / ray.d.y;
    var t2 = (hi.y - ray.o.y) / ray.d.y;
    if (t1 > t2) { let tmp = t1; t1 = t2; t2 = tmp; }
    tNear = max(tNear, t1);
    tFar = min(tFar, t2);
  }
  // z
  if (abs(ray.d.z) < 1e-7) {
    if (ray.o.z < lo.z || ray.o.z > hi.z) { return vec2<f32>(-1.0, -1.0); }
  } else {
    var t1 = (lo.z - ray.o.z) / ray.d.z;
    var t2 = (hi.z - ray.o.z) / ray.d.z;
    if (t1 > t2) { let tmp = t1; t1 = t2; t2 = tmp; }
    tNear = max(tNear, t1);
    tFar = min(tFar, t2);
  }
  if (tFar < max(tNear, 0.0)) { return vec2<f32>(-1.0, -1.0); }
  return vec2<f32>(max(tNear, 0.0), tFar);
}

fn shadeMetal(p : vec3<f32>, nrm : vec3<f32>, heat : bool) -> vec3<f32> {
  let lightDir = normalize(vec3<f32>(0.5, 0.9, 0.35));
  let diff = max(dot(nrm, lightDir), 0.0);
  var baseCol = vec3<f32>(0.16, 0.17, 0.19);
  if (heat) {
    baseCol = mix(vec3<f32>(0.12, 0.12, 0.13), heatTint(length(p.xz)) * 0.9, 0.85);
  }
  return baseCol * (0.35 + 0.75 * diff) + vec3<f32>(0.05, 0.05, 0.06);
}

@vertex
fn vsFull(@builtin(vertex_index) vi : u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  return vec4<f32>(pos[vi], 0.0, 1.0);
}

@fragment
fn fsMain(@builtin(position) fragCoord : vec4<f32>) -> @location(0) vec4<f32> {
  let uv = (fragCoord.xy * U.resolution.zw) * 2.0 - 1.0;
  let aspect = U.resolution.x / U.resolution.y;
  let tanHalf = U.camFwd.w;
  let ray = Ray(
    U.camPos.xyz,
    normalize(U.camFwd.xyz
      + U.camRight.xyz * (uv.x * tanHalf * aspect)
      + U.camUp.xyz * (uv.y * tanHalf))
  );

  // 背景：深色径向渐变
  let bgT = clamp(length(uv) * 0.55, 0.0, 1.0);
  var col = mix(vec3<f32>(0.07, 0.085, 0.12), vec3<f32>(0.015, 0.018, 0.028), bgT);
  var alpha = 0.0;

  // 不透明求交：锅 / 炉头（小深色中心基座，位于火孔面 y<0 之下）
  let tPot = hitPotReal(ray);
  var tBurner = hitCylinderRange(ray, U.burnerU.x * 0.12, -34.0, -2.0);
  var tOpaque = 1e9;
  var opaqueKind = 0; // 1 锅 2 炉头
  if (tPot > 0.0) { tOpaque = tPot; opaqueKind = 1; }
  if (tBurner > 0.0 && tBurner < tOpaque) { tOpaque = tBurner; opaqueKind = 2; }

  // 体渲染包围盒（略大于火焰范围）
  let bound = U.burnerU.x * 0.75;
  let tEnter = max(0.0, -ray.o.y / max(ray.d.y, 1e-5));
  var tStart = 0.05;
  if (ray.d.y > 0.0 && ray.o.y < 0.0) { tStart = tEnter; }
  let tEnd = min(tOpaque, 600.0);
  let steps = 72;
  let stepLen = clamp((tEnd - tStart) / f32(steps), 0.8, 4.5);

  var t = tStart;
  for (var s = 0; s < steps; s = s + 1) {
    if (t >= tEnd) { break; }
    let p = ray.o + ray.d * t;
    if (abs(p.x) < bound && abs(p.z) < bound && p.y < PORT_BASE_Y + U.flame.x * 1.2 + 8.0) {
      var acc = vec4<f32>(0.0);
      let ringCount = i32(U.burnerU.y);
      for (var ri = 0; ri < 4; ri = ri + 1) {
        if (ri >= ringCount || U.ringEn[ri] < 0.5) { continue; }
        let f = ringField(p, ri);
        acc = vec4<f32>(acc.xyz + f.xyz * f.w, min(1.0, acc.w + f.w));
      }
      if (acc.w > 0.001) {
        let a = clamp(acc.w * stepLen * 0.11, 0.0, 0.9);
        // 发射-吸收合成，降低累加增益避免通道饱和；蓝色基色权重保持最高
        col = col + (1.0 - alpha) * acc.xyz * a * 0.55;
        alpha = alpha + (1.0 - alpha) * a;
        if (alpha > 0.97) { break; }
      }
    }
    t = t + stepLen;
  }

  // 不透明表面着色（被火焰遮挡后叠加）
  if (opaqueKind > 0 && tOpaque < 1e8) {
    let sp = ray.o + ray.d * tOpaque;
    var surf = vec3<f32>(0.0);
    if (opaqueKind == 1) {
      // 锅底朝下法线
      surf = shadeMetal(sp, vec3<f32>(0.0, -1.0, 0.0), true);
    } else {
      let nrm = normalize(vec3<f32>(sp.x, 0.0, sp.z));
      surf = shadeMetal(sp, nrm, false);
    }
    col = col * alpha + surf * (1.0 - alpha);
    alpha = 1.0;
  }

  // ACES 近似色调映射：压缩高动态发射，避免蓝通道先饱和导致火焰偏黄褐
  col = acesTonemap(col * 1.1);
  return vec4<f32>(col, 1.0);
}
`;
