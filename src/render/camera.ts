// 轨道相机：鼠标拖拽旋转、滚轮缩放
export class OrbitCamera {
  yaw = 0.7;
  pitch = 0.52;
  distance = 185;
  target = { x: 0, y: 36, z: 0 };

  eye(): { x: number; y: number; z: number } {
    const cp = Math.cos(this.pitch);
    return {
      x: this.target.x + this.distance * cp * Math.sin(this.yaw),
      y: this.target.y + this.distance * Math.sin(this.pitch),
      z: this.target.z + this.distance * cp * Math.cos(this.yaw),
    };
  }

  attach(el: HTMLElement): () => void {
    let dragging = false;
    let lx = 0;
    let ly = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      this.yaw -= (e.clientX - lx) * 0.008;
      this.pitch = Math.min(1.35, Math.max(0.08, this.pitch + (e.clientY - ly) * 0.006));
      lx = e.clientX;
      ly = e.clientY;
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.distance = Math.min(420, Math.max(90, this.distance * (1 + Math.sign(e.deltaY) * 0.08)));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }
}
