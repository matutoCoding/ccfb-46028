// WGSL 火焰体积光线步进着色器
// 单全屏三角形：SDF 光线步进渲染金属炉头/锅底/地面，同时在步进点累加
// 解析火孔环火焰密度场（N 孔角向射流 + FBM 湍流 + 内外焰配色 + 风偏），
// 前向积分发射/吸收，Tonemap + gamma 输出。

export const FLAME_WGSL = /* wgsl */ `
struct Uniforms {
  u0: vec4<f32>,   // xy: 绘制缓冲像素尺寸, z: 时间秒, w: 步进数
  u1: vec4<f32>,   // xyz: 相机位置, w: tan(fov/2)
  u2: vec4<f32>,   // xyz: 目标点, w: 炉头本体半径 mm
  u3: vec4<f32>,   // xy: 风致焰尖偏移 vec2(mm) xz, z: 风速, w: 是否显示锅底
  u4: vec4<f32>,   // x: 锅高 mm, y: 锅半径 mm
  u5: vec4<f32>,   // 外环 geom: x=环半径, y=孔数, z=孔径, w=倾角 rad
  u6: vec4<f32>,   // 外环 shape: x=外焰高, y=内焰高, z=黄焰系数, w=离焰抬升
  u7: vec4<f32>,   // 外环 mat: x=功率kW, y=种子, z=排数, w=启用
  u8: vec4<f32>,   // 外环 extra: x=环宽 mm, y=保留, z=保留, w=工况码(0蓝1黄2离3回)
  u9: vec4<f32>,   // 内环 geom
  u10: vec4<f32>,  // 内环 shape
  u11: vec4<f32>,  // 内环 mat
  u12: vec4<f32>,  // 内环 extra
};

@group(0) @binding(0) var<uniform> U: Uniforms;

struct VOut {
  @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  var o: VOut;
  o.pos = vec4<f32>(p[vi], 0.0, 1.0);
  return o;
}

// ---------------- 噪声 ----------------
fn hash31(p: vec3<f32>) -> f32 {
  var q = fract(p * 0.1031);
  q = q + dot(q, q.yzx + vec3<f32>(33.33));
  return fract((q.x + q.y) * q.z);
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
  let y0 = mix(x00, x10, u.y);
  let y1 = mix(x01, x11, u.y);
  return mix(y0, y1, u.z);
}

fn fbm(p: vec3<f32>) -> f32 {
  return vnoise(p) * 0.62 + vnoise(p * 2.13 + vec3<f32>(7.7, 3.1, 5.2)) * 0.26 +
         vnoise(p * 4.31 + vec3<f32>(1.3, 9.2, 2.8)) * 0.12;
}

// ---------------- SDF ----------------
fn sdCylY(p: vec3<f32>, r: f32, y0: f32, y1: f32) -> f32 {
  let dy = max(y0 - p.y, p.y - y1);
  let dr = length(p.xz) - r;
  let q = vec2<f32>(dr, dy);
  return length(max(q, vec2<f32>(0.0))) + min(max(dr, dy), 0.0);
}

fn sdTorusY(p: vec3<f32>, R: f32, r: f32) -> f32 {
  let q = vec2<f32>(length(p.xz) - R, p.y);
  return length(q) - r;
}

// 返回 (距离, 材质 id)：1 本体 2 环管 3 锅底 4 地面
fn mapScene(p: vec3<f32>) -> vec2<f32> {
  var d = sdCylY(p, U.u2.w, -14.0, 2.0);
  var m = 1.0;
  let t0 = sdTorusY(p, U.u5.x, U.u8.x * 0.5);
  if (t0 < d) { d = t0; m = 2.0; }
  let t1 = sdTorusY(p, U.u9.x, U.u12.x * 0.5);
  if (t1 < d) { d = t1; m = 2.0; }
  if (U.u3.w > 0.5) {
    let pot = sdCylY(p, U.u4.y, U.u4.x - 1.5, U.u4.x + 1.5);
    if (pot < d) { d = pot; m = 3.0; }
  }
  let floorD = p.y + 16.0;
  if (floorD < d) { d = floorD; m = 4.0; }
  return vec2<f32>(d, m);
}

fn calcNormal(p: vec3<f32>) -> vec3<f32> {
  let h = 0.7;
  let n = vec3<f32>(
    mapScene(p + vec3<f32>(h, 0.0, 0.0)).x - mapScene(p - vec3<f32>(h, 0.0, 0.0)).x,
    mapScene(p + vec3<f32>(0.0, h, 0.0)).x - mapScene(p - vec3<f32>(0.0, h, 0.0)).x,
    mapScene(p + vec3<f32>(0.0, 0.0, h)).x - mapScene(p - vec3<f32>(0.0, 0.0, h)).x
  );
  return normalize(n + vec3<f32>(0.0001));
}

fn shadeSurface(p: vec3<f32>, n: vec3<f32>, m: f32) -> vec3<f32> {
  let camPos = U.u1.xyz;
  let L = normalize(vec3<f32>(0.45, 0.85, 0.35));
  let V = normalize(camPos - p);
  let Hv = normalize(L + V);
  let diff = max(dot(n, L), 0.0);
  let spec = pow(max(dot(n, Hv), 0.0), 42.0);
  var base: vec3<f32>;
  var specAmt: f32;
  if (m < 1.5) {
    base = vec3<f32>(0.13, 0.17, 0.27);
    specAmt = 0.35;
  } else if (m < 2.5) {
    base = vec3<f32>(0.28, 0.34, 0.50);
    specAmt = 0.75;
  } else if (m < 3.5) {
    base = vec3<f32>(0.20, 0.24, 0.35);
    specAmt = 0.6;
  } else {
    let g = abs(fract(p.xz / 24.0) - 0.5);
    let line = smoothstep(0.46, 0.5, max(g.x, g.y));
    base = vec3<f32>(0.022, 0.032, 0.058) + line * vec3<f32>(0.028, 0.048, 0.085);
    specAmt = 0.05;
  }
  var col = base * (0.22 + 0.62 * diff) + vec3<f32>(0.8, 0.9, 1.0) * spec * specAmt;
  // 火焰对金属的动态光照
  let power = U.u7.x + U.u11.x;
  let fp = vec3<f32>(0.0, 26.0, 0.0);
  let fd = length(p - fp);
  let glow = exp(-(fd * fd) / (2.0 * 95.0 * 95.0)) * clamp(power / 3.0, 0.2, 1.4);
  let yMax = max(U.u6.z, U.u10.z);
  let flameTint = mix(vec3<f32>(0.25, 0.55, 1.0), vec3<f32>(1.0, 0.55, 0.15), yMax);
  let nd = 0.3 + 0.7 * max(dot(n, normalize(fp - p)), 0.0);
  col += flameTint * glow * 0.55 * nd;
  return col;
}

// ---------------- 单环火焰密度场 ----------------
// 返回 vec4(密度, 发射色 r, g, b)（颜色为该环平均配色）
fn ringField(
  p: vec3<f32>,
  G: vec4<f32>,
  S: vec4<f32>,
  M: vec4<f32>,
  E: vec4<f32>,
  windBend: vec2<f32>,
  nTurb: f32,
  time: f32
) -> vec4<f32> {
  if (M.w < 0.5 || S.x < 1.0) { return vec4<f32>(0.0, 0.0, 0.0, 0.0); }
  let R = G.x;
  let N = max(G.y, 1.0);
  let dHole = G.z;
  let tilt = G.w;
  let H = S.x;
  let Hinner = max(S.y, 1.0);
  let yellow = clamp(S.z, 0.0, 1.0);
  let baseY = S.w;
  let power = M.x;
  let seed = M.y;
  let rows = M.z;
  let regimeCode = E.w;

  let y0 = 5.0 + baseY;
  let y = p.y - y0;
  if (y < -3.0 || y > H * 1.12 + 12.0) { return vec4<f32>(0.0, 0.0, 0.0, 0.0); }

  let wf = pow(clamp(y / H, 0.0, 1.25), 1.6);
  let wd = windBend * wf;
  let q = p.xz - wd;
  let r = length(q);
  let ang = atan2(q.y, q.x);

  let turb = 0.5 + 0.95 * nTurb;
  let intensity = clamp(power / 2.4, 0.45, 1.55) * (0.85 + 0.3 * sin(time * 3.1 + seed));

  // ---- 外焰 ----
  var dOut = 0.0;
  if (y > -2.0) {
    let aN = ang * N / 6.2831853;
    // 每个火孔的焰高确定性变化（按孔索引哈希），形成高低错落的火舌
    let jetIdx = floor(aN + 0.5);
    let jetVar = hash31(vec3<f32>(jetIdx, seed * 0.013, 3.7));
    let Hj = H * (0.8 + 0.42 * jetVar);
    let Rc = R + tan(tilt) * max(y, 0.0) * 0.45;
    let wRad = dHole * 0.4 + 1.5 + max(y, 0.0) * 0.05;
    let dr = r - Rc;
    let radial = exp(-(dr * dr) / (2.0 * wRad * wRad));
    let fr = fract(aN + 0.5) - 0.5;
    let angDist = fr * (6.2831853 / N) * max(r, 4.0);
    let wTan = dHole * 0.4 + max(y, 0.0) * 0.05;
    let angular = exp(-(angDist * angDist) / (2.0 * wTan * wTan));
    let rowMod = select(1.0, 0.82 + 0.18 * cos(N * ang * 0.5 + 1.7), rows > 1.5);
    let yn = clamp(y / Hj, 0.0, 1.2);
    let vp = smoothstep(0.0, 0.05 * H + 3.0, y) * pow(clamp(1.0 - yn, 0.0, 1.0), 0.85);
    // 噪声造成的焰尖破碎
    let breakup = 0.6 + 0.7 * nTurb * smoothstep(H * 0.35, H, y);
    dOut = radial * angular * rowMod * vp * turb * breakup * intensity;
  }

  // ---- 内焰锥（更亮更窄） ----
  var dIn = 0.0;
  if (y > -1.0 && y < Hinner * 1.25) {
    let RcI = R + tan(tilt) * max(y, 0.0) * 0.4;
    let wRadI = dHole * 0.32 + 1.2 + max(y, 0.0) * 0.05;
    let drI = r - RcI;
    let radialI = exp(-(drI * drI) / (2.0 * wRadI * wRadI));
    let aNI = ang * N / 6.2831853;
    let frI = fract(aNI + 0.5) - 0.5;
    let angDistI = frI * (6.2831853 / N) * max(r, 4.0);
    let wTanI = dHole * 0.3 + max(y, 0.0) * 0.04;
    let angularI = exp(-(angDistI * angDistI) / (2.0 * wTanI * wTanI));
    let vpI = smoothstep(0.0, 2.5, y) * pow(clamp(1.0 - y / Hinner, 0.0, 1.0), 0.6);
    dIn = radialI * angularI * vpI * turb * intensity * 1.15;
  }

  // ---- 回火：火孔口橙红致密辉光 ----
  var dBack = 0.0;
  if (regimeCode > 2.5) {
    let gy = exp(-((y - 2.0) * (y - 2.0)) / 20.0);
    let gr = exp(-((r - R) * (r - R)) / (2.0 * (dHole + 7.0) * (dHole + 7.0)));
    let aN = ang * N / 6.2831853;
    let fr = fract(aN + 0.5) - 0.5;
    let angDist = fr * (6.2831853 / N) * max(r, 4.0);
    let ang = exp(-(angDist * angDist) / (2.0 * (dHole * 0.6 + 2.0) * (dHole * 0.6 + 2.0)));
    dBack = gy * gr * ang * (0.7 + 0.5 * sin(time * 16.0 + seed)) * 1.6;
  }

  let dens = dOut + dIn + dBack;
  if (dens < 0.002) { return vec4<f32>(0.0, 0.0, 0.0, 0.0); }

  // 配色
  let tipT = clamp(y / H, 0.0, 1.0);
  let ym = clamp(yellow * (0.5 + 0.5 * tipT), 0.0, 1.0);
  let hot = mix(vec3<f32>(0.55, 0.80, 1.0), vec3<f32>(1.0, 0.95, 0.72), ym);
  let midc = mix(vec3<f32>(0.10, 0.38, 1.0), vec3<f32>(1.0, 0.68, 0.10), ym);
  var col = mix(hot, midc, clamp(tipT * 1.15, 0.0, 1.0));
  // 内焰偏亮青白
  col = mix(col, vec3<f32>(0.75, 0.9, 1.0), clamp(dIn / max(dens, 1e-3), 0.0, 1.0) * 0.55);
  if (regimeCode > 2.5) { col = mix(col, vec3<f32>(1.0, 0.32, 0.05), clamp(dBack / max(dens, 1e-3), 0.0, 1.0)); }
  // 离焰时焰根更亮
  if (regimeCode > 1.5 && regimeCode < 2.5) { col += vec3<f32>(0.15, 0.2, 0.35) * smoothstep(0.3, 0.0, y); }
  return vec4<f32>(dens, col.r, col.g, col.b);
}

@fragment
fn fs(@builtin(position) fc: vec4<f32>) -> @location(0) vec4<f32> {
  let vp = U.u0.xy;
  let uv = vec2<f32>(fc.x / vp.x * 2.0 - 1.0, 1.0 - fc.y / vp.y * 2.0);
  let camPos = U.u1.xyz;
  let tgt = U.u2.xyz;
  let fwd = normalize(tgt - camPos);
  let right = normalize(cross(fwd, vec3<f32>(0.0, 1.0, 0.0)));
  let upv = cross(right, fwd);
  let tanF = U.u1.w;
  let rd = normalize(fwd + right * uv.x * (vp.x / vp.y) * tanF + upv * uv.y * tanF);

  // 火焰包围球
  let bc = vec3<f32>(0.0, 48.0, 0.0);
  let br = 255.0;
  let oc = camPos - bc;
  let bb = dot(oc, rd);
  let cc = dot(oc, oc) - br * br;
  let disc = bb * bb - cc;
  var tVol0 = 0.0;
  var tVol1 = 0.0;
  if (disc > 0.0) {
    let sq = sqrt(disc);
    tVol0 = max(-bb - sq, 0.0);
    tVol1 = -bb + sq;
  }

  var accA = 0.0;
  var accCol = vec3<f32>(0.0);
  var t = tVol0;
  var hit = false;
  var hitM = 0.0;
  var hitP = camPos;
  let maxSteps = u32(U.u0.w);

  for (var i: u32 = 0u; i < 88u; i = i + 1u) {
    if (i >= maxSteps || t > tVol1 + 80.0 || accA > 0.985) { break; }
    let p = camPos + rd * t;
    let sd = mapScene(p).x;
    let stepLen = clamp(sd * 0.82, 0.7, 6.5);

    if (t >= tVol0 - 1.0 && t <= tVol1 + 1.0) {
      let nT = fbm(p * 0.045 + vec3<f32>(0.0, -U.u0.z * 1.1, U.u0.z * 0.35));
      let f0 = ringField(p, U.u5, U.u6, U.u7, U.u8, U.u3.xy, nT, U.u0.z);
      let f1 = ringField(p, U.u9, U.u10, U.u11, U.u12, U.u3.xy, nT, U.u0.z);
      let dens = f0.x + f1.x;
      if (dens > 0.002) {
        let em = (f0.yzw * f0.x + f1.yzw * f1.x) / max(dens, 1e-4);
        let tau = dens * 0.05 * stepLen;
        let a = 1.0 - exp(-tau);
        let emit = em * dens * 0.8 * stepLen;
        accCol += (1.0 - accA) * emit;
        accA += (1.0 - accA) * a;
      }
    }

    if (sd < 0.28) {
      hit = true;
      hitM = mapScene(p).y;
      hitP = p;
      break;
    }
    t = t + stepLen;
  }

  var col: vec3<f32>;
  if (hit) {
    let n = calcNormal(hitP);
    let surf = shadeSurface(hitP, n, hitM);
    col = accCol + (1.0 - accA) * surf;
  } else {
    let bg = mix(vec3<f32>(0.016, 0.024, 0.047), vec3<f32>(0.05, 0.08, 0.16), smoothstep(-0.25, 0.85, rd.y));
    col = accCol + (1.0 - accA) * bg;
  }

  // ACES 近似色调映射 + gamma
  col = col / (col + vec3<f32>(0.92));
  col = pow(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));
  let vig = 1.0 - 0.16 * dot(uv, uv) * 0.5;
  col = col * vig;
  return vec4<f32>(col, 1.0);
}
`;
