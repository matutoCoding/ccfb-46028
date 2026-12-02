import { startApp } from './app';
import { store } from './state/store';
import { evaluateParams, determinismCheck } from './core/physics';

// 调试/自动化钩子（也便于在控制台复核确定性）
(window as unknown as { __gflab?: unknown }).__gflab = { store, evaluateParams, determinismCheck };

startApp();
