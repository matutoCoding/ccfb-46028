// 火焰体渲染 raymarch 着色器 (WGSL)
// 全屏三角形射线步进 3D 纹理, 前向 alpha 合成;
// 风偏与火焰摇曳通过采样坐标扭曲实现, 不修改体素数据。

struct Camera {
  invViewProj : mat4x4<f32>,
  camPos     : vec3<f32>,
  _pad0      : f32,
};

struct Params {
  time       : f32,   // 秒(仅视觉动画, 不影响仿真结果)
  windSpeed  : f32,   // m/s
  windDirX   : f32,
  windDirZ   : f32,
  fieldSize  : vec3<f32>, // mm
  burnerR    : f32,       // 炉头外径 mm
  flameCol   : vec3<f32>, // 0..1
  alphaScale : f32,
  regime     : f32,       // 0 blue 1 yellow 2 lift 3 flashback
  aspect     : f32,
  _pad1      : vec2<f32>,
};

@group(0) @binding(0) var<uniform> cam : Camera;
@group(0) @binding(1) var<uniform> prm : Params;
@group(0) @binding(2) var flameTex : texture_3d<f32>;
@group(0) @binding(3) var samp : sampler;

struct VSOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) ndc : vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) vid : u32) -> VSOut {
  // 单三角形覆盖全屏
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -3.0),
    vec2<f32>(3.0, 1.0),
    vec2<f32>(-1.0, 1.0),
  );
  var o : VSOut;
  o.pos = vec4<f32>(p[vid], 0.0, 1.0);
  o.ndc = p[vid];
  return o;
}

// 哈希噪声(确定性, 仅用于高频抖动消除条带)
fn hash3(p : vec3<f32>) -> f32 {
  var q = fract(p * 0.3183099 + vec3<f32>(0.1, 0.2, 0.3));
  q = q * 17.0;
  return fract(q.x * q.y * q.z * (q.x + q.y + q.z));
}

// 射线与 AABB 求交, 返回 (近, 远); 不相交返回 x>y
fn rayAABB(ro : vec3<f32>, rd : vec3<f32>, bmin : vec3<f32>, bmax : vec3<f32>) -> vec2<f32> {
  let invD = 1.0 / rd;
  let t0 = (bmin - ro) * invD;
  let t1 = (bmax - ro) * invD;
  let tsmall = min(t0, t1);
  let tbig = max(t0, t1);
  return vec2<f32>(max(max(tsmall.x, tsmall.y), tsmall.z),
                   min(min(tbig.x, tbig.y), tbig.z));
}

fn sdfDisc(p : vec3<f32>, r : f32, h : f32) -> f32 {
  let qx = max(abs(p.x) - r, 0.0);
  let qz = max(abs(p.z) - r, 0.0);
  let radial = sqrt(qx * qx + qz * qz);
  return length(vec2<f32>(radial, p.y - h));
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  let near = cam.invViewProj * vec4<f32>(in.ndc, 0.0, 1.0);
  let far  = cam.invViewProj * vec4<f32>(in.ndc, 1.0, 1.0);
  let wNear = near.xyz / near.w;
  let wFar  = far.xyz / far.w;
  var rd = normalize(wFar - wNear);
  let ro = cam.camPos;

  // 背景: 深色径向渐变
  let bgT = clamp(length(in.ndc) * 0.5, 0.0, 1.0);
  var col = mix(vec3<f32>(0.028, 0.036, 0.05), vec3<f32>(0.008, 0.01, 0.014), bgT);

  // 炉头金属盘(程序几何, y≈0)
  let capH = 2.2;
  let dCap = sdfDisc(ro - vec3<f32>(0.0, capH, 0.0), prm.burnerR, capH);
  // 简化: 仅在射线接近水平面时着色
  let tGround = -ro.y / rd.y;
  if (tGround > 0.0 && tGround < 4000.0) {
    let gp = ro + rd * tGround;
    let r = length(gp.xz);
    if (r < prm.burnerR * 1.18) {
      // 外环火盖 / 内环火盖分色
      var metal = vec3<f32>(0.16, 0.17, 0.19);
      if (r < prm.burnerR * 0.52) { metal = vec3<f32>(0.22, 0.23, 0.26); }
      let ring = 0.04 * sin(r * 1.6) + 0.03 * sin(r * 4.3 + 1.7);
      let shade = 0.75 + 0.25 * clamp(dot(normalize(vec3<f32>(0.4, 0.8, 0.5)), vec3<f32>(0.0, 1.0, 0.0)), 0.0, 1.0);
      col = metal * shade + vec3<f32>(ring);
    } else if (r < prm.burnerR * 2.6) {
      // 台面网格微光
      let grid = smoothstep(0.97, 1.0, sin(gp.x * 0.18) * sin(gp.z * 0.18)) * 0.025;
      col = vec3<f32>(0.03, 0.035, 0.045) + vec3<f32>(grid);
    }
  }

  // ---- 火焰体 raymarch ----
  let hs = prm.fieldSize * 0.5;
  let hit = rayAABB(ro, rd, vec3<f32>(-hs.x, 0.0, -hs.z), vec3<f32>(hs.x, prm.fieldSize.y, hs.z));
  var tEnter = max(hit.x, 0.0);
  let tExit = hit.y;
  if (tExit > tEnter) {
    let STEPS : f32 = 112.0;
    let dt = (tExit - tEnter) / STEPS;
    // 抖动起点, 消除层状条带(每像素确定性 hash)
    tEnter = tEnter + hash3(vec3<f32>(in.ndc * 640.0, prm.time * 0.001)) * dt;

    var acc = col;
    var trans = 1.0;

    for (var i : f32 = 0.0; i < STEPS; i = i + 1.0) {
      let t = tEnter + i * dt;
      var wp = ro + rd * t;

      // 风偏: 随高度增大的水平位移
      let hN = clamp(wp.y / prm.fieldSize.y, 0.0, 1.0);
      let wind = prm.windSpeed * 18.0 * hN * hN;
      wp.x = wp.x - wind * prm.windDirX;
      wp.z = wp.z - wind * prm.windDirZ;

      // 时间摇曳: 低频空间扭曲(幅度小, 不改变整体形态)
      let flick = sin(wp.y * 0.11 + prm.time * 6.0 + wp.x * 0.05)
                * cos(wp.z * 0.09 - prm.time * 4.3);
      wp.x = wp.x + flick * 1.6 * hN;
      wp.z = wp.z + flick * 1.3 * hN;

      // 世界坐标 → 纹理 uvw (x→u, y→v, z→w)
      let uvw = vec3<f32>(
        clamp((wp.x + hs.x) / prm.fieldSize.x, 0.0, 1.0),
        clamp(wp.y / prm.fieldSize.y, 0.0, 1.0),
        clamp((wp.z + hs.z) / prm.fieldSize.z, 0.0, 1.0),
      );
      let voxel = textureSampleLevel(flameTex, samp, uvw, 0.0);
      // rgba8unorm 采样结果已归一化到 0..1, 不可再除 255
      let density = voxel.a;
      if (density < 0.012) { continue; }

      let inner = voxel.r;
      let outer = voxel.g;
      let sootC = voxel.b;

      // 颜色合成: 内焰锥偏青蓝(化学计量内层), 外焰用主色, 碳粒走橙黄黑体色
      let innerCol = vec3<f32>(0.45, 0.85, 1.0);
      let sootCol = vec3<f32>(1.0, 0.62, 0.16);
      var srcCol = prm.flameCol * (0.35 + outer * 0.9);
      srcCol = mix(srcCol, innerCol, clamp(inner * 0.85, 0.0, 0.8));
      srcCol = mix(srcCol, sootCol, clamp(sootC, 0.0, 0.9));

      // 回火时整体压暗偏红, 离焰时根部碎火闪烁
      if (prm.regime > 2.5) {
        srcCol = srcCol * vec3<f32>(0.85, 0.45, 0.35) + vec3<f32>(0.12, 0.03, 0.0);
      }
      let shimmer = 0.85 + 0.15 * sin(prm.time * 9.0 + i * 1.7 + uvw.x * 20.0);
      srcCol = srcCol * shimmer;

      let a = clamp(density * prm.alphaScale * dt * 0.16, 0.0, 0.85);
      // 加性自发光倾向: 颜色按 (1-内焰暗度) 提亮
      let emit = srcCol * (0.55 + outer * 0.9 + inner * 0.5);
      acc = acc + trans * emit * a * 2.4;
      trans = trans * (1.0 - a);
      if (trans < 0.02) { break; }
    }
    col = acc + trans * 0.0; // acc 已含背景
  }

  // 轻微色调映射 + 输出
  col = col / (col + vec3<f32>(0.55));
  col = pow(col, vec3<f32>(1.0 / 2.2));
  return vec4<f32>(col, 1.0);
}
