/**
 * 素材归一化：三种输入统一产出「每态一组有序帧（192×208）」。
 *
 *  - normalizePngSequence：单帧 PNG 序列（按文件名排序）
 *  - normalizeStrip：横向动画条（按帧数等分裁切）
 *  - normalizeRawFrames：原始帧（来自 GIF 解码，已是整帧）
 *
 * 尺寸处理（共享知识 #9）：单帧非 192×208 时，等比缩放 + 居中裁剪到 192×208，
 * 不静默失败（提示由 UI 层给出）。
 */
import { FRAME_H, FRAME_W } from '../constants/pet';
import type { Frame, PetState } from '../types';
import { canvasToBlob, fileToImage } from '../utils/canvas';

/** 读取 CanvasImageSource 的尺寸。 */
function sourceSize(src: CanvasImageSource): [number, number] {
  if (src instanceof HTMLCanvasElement) return [src.width, src.height];
  if (src instanceof HTMLImageElement)
    return [src.naturalWidth, src.naturalHeight];
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap)
    return [src.width, src.height];
  return [FRAME_W, FRAME_H];
}

/** 将源图像的某个区域 cover 缩放 + 居中裁剪到 192×208，导出为 Frame。 */
async function regionToFrame(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): Promise<Frame> {
  const canvas = document.createElement('canvas');
  canvas.width = FRAME_W;
  canvas.height = FRAME_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 画布上下文');
  // cover 等比缩放 + 居中裁剪
  const scale = Math.max(FRAME_W / sw, FRAME_H / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (FRAME_W - dw) / 2;
  const dy = (FRAME_H - dh) / 2;
  ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
  let blob = await canvasToBlob(canvas, 'image/webp');
  if (!blob) blob = await canvasToBlob(canvas, 'image/png');
  if (!blob) throw new Error('帧导出失败（canvas.toBlob 返回 null）');
  return { width: FRAME_W, height: FRAME_H, blob };
}

/** 单帧 PNG 序列 → 有序帧（按文件名排序）。 */
export async function normalizePngSequence(
  files: File[],
  _state: PetState,
): Promise<Frame[]> {
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
  const frames: Frame[] = [];
  for (const f of sorted) {
    const img = await fileToImage(f);
    const [w, h] = sourceSize(img);
    frames.push(await regionToFrame(img, 0, 0, w, h));
  }
  return frames;
}

/** 横向动画条 → 按 frames 等分裁切为有序帧。 */
export async function normalizeStrip(
  file: File,
  frames: number,
  _state: PetState,
): Promise<Frame[]> {
  const n = Math.max(1, Math.floor(frames));
  const img = await fileToImage(file);
  const totalW = img.naturalWidth;
  const cellW = totalW / n;
  const h = img.naturalHeight;
  const out: Frame[] = [];
  for (let i = 0; i < n; i++) {
    const sx = i * cellW;
    out.push(await regionToFrame(img, sx, 0, cellW, h));
  }
  return out;
}

/** 原始帧（来自 GIF 解码，已是整帧）→ 有序帧。 */
export async function normalizeRawFrames(
  images: CanvasImageSource[],
  _state: PetState,
): Promise<Frame[]> {
  const out: Frame[] = [];
  for (const img of images) {
    const [w, h] = sourceSize(img);
    out.push(await regionToFrame(img, 0, 0, w, h));
  }
  return out;
}
