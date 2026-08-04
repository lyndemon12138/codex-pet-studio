/**
 * 多浮层工具函数（v1.3「桌面多宠物同屏」）。
 *
 * 提供浮层实例的唯一 ID 生成，以及按序号错开摆放、并 clamp 在视口内的
 * 初始坐标计算。本期不引入任何新依赖，`crypto.randomUUID` 原生可用，
 * 仅在不支持时回退到时间戳 + 随机串方案。
 */
import type { Pos } from '../types';
import { ANCHOR, OVERLAY_STAGGER } from '../constants/overlay';

/**
 * 生成浮层实例唯一 ID。
 *
 * 优先使用原生 `crypto.randomUUID()`；当环境不支持（极旧运行时）时，
 * 回退到 `ov-${Date.now()}-${随机串}`，保证可作为 React `key` 且集合内唯一。
 *
 * @returns 唯一实例 ID 字符串
 */
export function genInstanceId(): string {
  const c: Crypto | undefined =
    typeof crypto !== 'undefined' ? (crypto as unknown as Crypto) : undefined;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return `ov-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * 计算第 `index` 只浮层的初始坐标。
 *
 * 以 `ANCHOR` 为基准，按 `OVERLAY_STAGGER` 线性错开，并 clamp 在当前视口内，
 * 避免多只浮层完全重叠或溢出屏幕。
 *
 * @param index 浮层在集合中的序号（0 表示第一只）；非有限值按 0 处理
 * @returns 视口内坐标 `{ x, y }`
 */
export function computeInitialPos(index: number): Pos {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const rawX = ANCHOR.x + OVERLAY_STAGGER.dx * i;
  const rawY = ANCHOR.y + OVERLAY_STAGGER.dy * i;

  const maxX =
    typeof window !== 'undefined' ? Math.max(1, window.innerWidth - 1) : Number.MAX_SAFE_INTEGER;
  const maxY =
    typeof window !== 'undefined' ? Math.max(1, window.innerHeight - 1) : Number.MAX_SAFE_INTEGER;

  const x = Math.min(Math.max(rawX, 0), maxX);
  const y = Math.min(Math.max(rawY, 0), maxY);
  return { x, y };
}
