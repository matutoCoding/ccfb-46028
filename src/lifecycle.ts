// 页面级生命周期：页面重渲染前释放 GPU 资源、定时器等
let cleanup: (() => void) | null = null;

export function setPageCleanup(fn: (() => void) | null): void {
  cleanup = fn;
}

export function runPageCleanup(): void {
  if (cleanup) {
    try {
      cleanup();
    } catch (e) {
      console.error('页面清理失败', e);
    }
    cleanup = null;
  }
}
