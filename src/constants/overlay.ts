/**
 * 多浮层错开摆放相关常量（v1.3「桌面多宠物同屏」）。
 *
 * 单一真相源：错开步长与锚点，供 `src/utils/overlay.ts` 的
 * `computeInitialPos` 使用，避免多只浮层完全重叠。
 */
import type { Pos } from '../types';

/**
 * 每只新浮层相对上一只的错开偏移（像素）。
 * 第 index 只浮层 = ANCHOR + index * OVERLAY_STAGGER。
 */
export const OVERLAY_STAGGER: Readonly<{ dx: number; dy: number }> = {
  dx: 28,
  dy: 28,
};

/**
 * 首只浮层的锚点（默认贴右下角，沿用旧单例浮层初始位置）。
 * 在模块加载时按当前视口计算；本期不监听 resize，运行时视口变化沿用首值。
 */
export const ANCHOR: Readonly<Pos> = {
  x: typeof window !== 'undefined' ? Math.max(0, window.innerWidth - 260) : 1024 - 260,
  y: typeof window !== 'undefined' ? Math.max(0, window.innerHeight - 300) : 768 - 300,
};
