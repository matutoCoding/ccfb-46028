// ============================================================
// 轨道相机：Canvas2D 炉头场景投影与 WGSL 光线步进共用同一套
// 相机参数，保证 WebGPU 火焰体积与 2D 炉头几何严格对齐。
// 世界单位 = mm；Y 轴向上；火孔平面 y=0；锅底/炉头关于 Y 轴对称。
// ============================================================

export interface CameraState {
  /** 绕 Y 轴偏航角 rad（0 = 相机在 +Z 方向正视） */
  yaw: number;
  /** 俯仰角 rad（正值俯视） */
  pitch: number;
  /** 相机到目标点距离 mm */
  dist: number;
  /** 注视点高度 mm */
  targetY: number;
  /** 垂直视场角 deg */
  fovDeg: number;
}

export const DEFAULT_CAMERA: CameraState = {
  yaw: 0.55,
  pitch: 0.32,
  dist: 460,
  targetY: 52,
  fovDeg: 42,
};

export interface CameraBasis {
  eye: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  forward: [number, number, number];
  tanHalfFov: number;
}

const sub = (a: number[], b: number[]): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: number[]): [number, number, number] => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function cameraBasis(cam: CameraState): CameraBasis {
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const target: [number, number, number] = [0, cam.targetY, 0];
  const eye: [number, number, number] = [
    target[0] + cam.dist * cp * Math.sin(cam.yaw),
    target[1] + cam.dist * sp,
    target[2] + cam.dist * cp * Math.cos(cam.yaw),
  ];
  const forward = norm(sub(target, eye));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = norm(cross(right, forward));
  return { eye, right, up, forward, tanHalfFov: Math.tan((cam.fovDeg * Math.PI) / 360) };
}

export interface Projected {
  x: number;
  y: number;
  /** 相机空间深度（>0 在相机前方） */
  depth: number;
  /** 像素 / mm */
  scale: number;
  visible: boolean;
}

/** 透视投影到画布像素坐标（y 向下） */
export function projectPoint(
  p: [number, number, number],
  cam: CameraState,
  W: number,
  H: number,
  basis?: CameraBasis,
): Projected {
  const b = basis ?? cameraBasis(cam);
  const v = sub(p, [0, cam.targetY, 0]);
  // 相机空间深度：注视点在相机前方 cam.dist 处，故相对目标的深度需加 dist
  const depth = dot(v, b.forward) + cam.dist;
  const camX = dot(v, b.right);
  const camY = dot(v, b.up);
  const focal = H / 2 / b.tanHalfFov;
  if (depth <= 1) return { x: 0, y: 0, depth, scale: 0, visible: false };
  const scale = focal / depth;
  return {
    x: W / 2 + camX * scale,
    y: H / 2 - camY * scale,
    depth,
    scale,
    visible: true,
  };
}

/** 指针拖拽调整相机（返回新状态） */
export function orbitCamera(cam: CameraState, dxPx: number, dyPx: number, canvasH: number): CameraState {
  const k = 1.6 / Math.max(canvasH, 300);
  return {
    ...cam,
    yaw: cam.yaw - dxPx * k,
    pitch: Math.min(1.15, Math.max(-0.15, cam.pitch + dyPx * k * 0.9)),
  };
}

export function zoomCamera(cam: CameraState, deltaY: number): CameraState {
  return { ...cam, dist: Math.min(900, Math.max(220, cam.dist * (1 + deltaY * 0.0011))) };
}
