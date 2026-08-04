/**
 * gifDecoder —— gifuct-js 封装：GIF → 已合成的全帧 HTMLCanvasElement[]。
 *
 * gifuct-js 解析出的每帧是相对整图的 patch（增量），这里做简化合成：
 * 依次把每帧 patch 叠加到完整画布（忽略 dispose 还原，覆盖式合成）。
 * 对普通循环动画足够；复杂 dispose 逻辑的 GIF 在 v1 作为已知限制。
 */
// gifuct-js 可能缺少类型声明，使用 @ts-ignore 兜底
// @ts-ignore
import { parseGIF, decompressFrames } from 'gifuct-js';
import { FRAME_H, FRAME_W } from '../constants/pet';

interface GifFrame {
  dims: { top: number; left: number; width: number; height: number };
  patch: Uint8ClampedArray;
}

/** 解码 GIF 为合成后的全帧画布数组。 */
export async function decodeGif(file: File): Promise<HTMLCanvasElement[]> {
  const buffer = await file.arrayBuffer();
  // @ts-ignore 运行时存在，类型忽略
  const gif = parseGIF(buffer);
  // @ts-ignore 运行时存在，类型忽略
  const rawFrames = decompressFrames(gif, true) as unknown as GifFrame[];

  const lsd = (gif as unknown as { lSD?: { width: number; height: number } })
    .lSD;
  const first = rawFrames[0];
  const fullW = lsd?.width ?? first?.dims.width ?? FRAME_W;
  const fullH = lsd?.height ?? first?.dims.height ?? FRAME_H;

  const out: HTMLCanvasElement[] = [];
  let full: ImageData | null = null;

  for (const raw of rawFrames) {
    const dims = raw.dims;
    const patch = raw.patch;
    const frameImage = new ImageData(
      new Uint8ClampedArray(patch),
      dims.width,
      dims.height,
    );
    const canvas = document.createElement('canvas');
    canvas.width = fullW;
    canvas.height = fullH;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    if (full) ctx.putImageData(full, 0, 0);
    ctx.putImageData(frameImage, dims.left, dims.top);
    full = ctx.getImageData(0, 0, fullW, fullH);
    out.push(canvas);
  }
  return out;
}
