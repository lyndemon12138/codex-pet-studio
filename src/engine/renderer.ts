/**
 * FrameRenderer —— 从精灵图裁剪并绘制单帧。
 *
 * 坐标规则（v1.2 动态行跨度，共享知识 #4）：
 *   startRow 缺省时回退到 STATE_ORDER.indexOf(state)（v1.1 行为，逐像素一致）；
 *   row = startRow + floor(frameIndex / COLS)
 *   col = frameIndex % COLS
 *   x = col * FRAME_W,  y = row * FRAME_H
 */
import { COLS, FRAME_H, FRAME_W, STATE_ORDER } from '../constants/pet';
import type { PetState } from '../constants/pet';
import { startRowOf } from '../assets/sheetLayout';

/**
 * 将精灵图中指定状态的某一帧绘制到 ctx 的目标区域 (0,0,FRAME_W,FRAME_H)。
 * @param ctx 目标 2D 上下文（画布尺寸应为 FRAME_W×FRAME_H）
 * @param sheet 已加载的精灵图（HTMLImageElement / Canvas）
 * @param state 状态
 * @param frameIndex 帧序号（列方向自动按 COLS 取模）
 * @param startRow 可选：该态在精灵图的起始行（v1.2 动态行跨度）。
 *   缺省时回退到 STATE_ORDER.indexOf(state)（v1.1 兼容）。
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  sheet: CanvasImageSource,
  state: PetState,
  frameIndex: number,
  startRow?: number,
): void {
  const baseRow = startRow ?? STATE_ORDER.indexOf(state);
  const row = baseRow + Math.floor(frameIndex / COLS);
  const col = ((frameIndex % COLS) + COLS) % COLS;
  const sx = col * FRAME_W;
  const sy = row * FRAME_H;
  ctx.clearRect(0, 0, FRAME_W, FRAME_H);
  ctx.drawImage(sheet, sx, sy, FRAME_W, FRAME_H, 0, 0, FRAME_W, FRAME_H);
}
