/** 轨道相机（毫米坐标系，Y 向上） */
export interface CameraView {
  pos: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  fwd: [number, number, number];
  tanHalf: number;
}

export class OrbitCamera {
  yaw = 0.6;
  pitch = 0.42;
  distance = 240;
  target: [number, number, number] = [0, 42, 0];
  fovDeg = 42;

  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.006;
    this.pitch = Math.min(1.45, Math.max(0.08, this.pitch - dy * 0.006));
  }

  zoom(delta: number): void {
    this.distance = Math.min(560, Math.max(90, this.distance * (1 + delta * 0.0012)));
  }

  reset(): void {
    this.yaw = 0.6;
    this.pitch = 0.42;
    this.distance = 240;
    this.target = [0, 42, 0];
  }

  view(): CameraView {
    const cp = Math.cos(this.pitch);
    const dir: [number, number, number] = [
      Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cp,
    ];
    const pos: [number, number, number] = [
      this.target[0] + dir[0] * this.distance,
      this.target[1] + dir[1] * this.distance,
      this.target[2] + dir[2] * this.distance,
    ];
    // fwd = -dir（看向目标）
    const fwd: [number, number, number] = [-dir[0], -dir[1], -dir[2]];
    const worldUp: [number, number, number] = [0, 1, 0];
    const right = norm(cross(fwd, worldUp));
    const up = norm(cross(right, fwd));
    return {
      pos,
      right,
      up,
      fwd,
      tanHalf: Math.tan((this.fovDeg * Math.PI) / 180 / 2),
    };
  }
}

function cross(a: number[], b: number[]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function norm(v: number[]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
