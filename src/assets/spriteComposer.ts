/**
 * spriteComposer —— 拼合每态有序帧为动态高度精灵图（webp，失败回退 png）。
 *
 * 坐标规则（v1.2 动态行跨度，共享知识 #4）：
 *   startRow 由 computeStateLayout 累计给出；
 *   row = startRow + floor(frameIndex / COLS),  col = frameIndex % COLS
 *   x = col * FRAME_W,  y = row * FRAME_H
 *   画布高度 = totalRows * FRAME_H（动态，不再固定 9 行）
 *
 * 空态兜底（共享知识 #8）：某态 0 帧 → 整行（至多 1 行 / COLS 张）用 idle 帧填充；
 *   若 idle 也无，画灰块（占 1 行，与 spanRows(0)=1 一致）。
 */
import {
  COLS,
  FRAME_H,
  FRAME_W,
  MAX_FRAMES_PER_STATE,
  SHEET_W,
  STATE_ORDER,
} from '../constants/pet';
import type { Frame, PetState } from '../types';
import { blobToImage, canvasToBlob } from '../utils/canvas';
import {
  computeStateLayout,
  spanRows,
  TOTAL_ROWS_WARN,
  type StateLayoutEntry,
} from './sheetLayout';

/** 将每态有序帧拼合为精灵图 Blob（动态高度：totalRows × FRAME_H）。 */
export async function compose(
  perStateFrames: Map<PetState, Frame[]>,
): Promise<Blob> {
  const { layout, totalRows } = computeStateLayout(perStateFrames);

  // P1-02 ①：超大精灵图（超过 Safari 安全阈值）预警（控制台）。
  if (totalRows > TOTAL_ROWS_WARN) {
    const pixelH = totalRows * FRAME_H;
    const megaPixels = ((SHEET_W * pixelH) / 1e6).toFixed(1);
    console.warn(
      `[spriteComposer] 精灵图总行数 ${totalRows} 超过安全阈值 ${TOTAL_ROWS_WARN}` +
        `（约 ${megaPixels}M 像素），Safari 可能无法渲染，导出 / 合成可能较慢。`,
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = SHEET_W;
  canvas.height = totalRows * FRAME_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建精灵图画布上下文');

  const idleFrames = perStateFrames.get('idle') ?? [];

  for (const state of STATE_ORDER) {
    const entry: StateLayoutEntry = layout[state];
    const startRow = entry.startRow;
    let frames = perStateFrames.get(state) ?? [];
    if (frames.length === 0) frames = idleFrames; // 空态回退 idle

    // 实际绘制帧数：不超过单态上限，且不超过该态「分配行数 × COLS」
    // （空态仅分配 1 行，回退 idle 时也只填 1 行，保持与 v1.1 一致）。
    const allocated = spanRows(entry.frameCount) * COLS;
    const count = Math.min(frames.length, MAX_FRAMES_PER_STATE, allocated);

    if (count === 0) {
      // 连 idle 都没有：画占位灰块（占 1 行，与 spanRows(0)=1 一致）
      ctx.fillStyle = '#2a2a3c';
      ctx.fillRect(0, startRow * FRAME_H, SHEET_W, FRAME_H);
      continue;
    }
    for (let i = 0; i < count; i++) {
      const img = await blobToImage(frames[i].blob);
      const row = startRow + Math.floor(i / COLS);
      const col = i % COLS;
      const x = col * FRAME_W;
      const y = row * FRAME_H;
      ctx.drawImage(img, x, y, FRAME_W, FRAME_H);
    }
  }

  let blob = await canvasToBlob(canvas, 'image/webp');
  if (!blob) blob = await canvasToBlob(canvas, 'image/png');
  if (!blob) throw new Error('精灵图导出失败');
  return blob;
}
