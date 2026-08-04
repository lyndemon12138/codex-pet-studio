/**
 * 共享 Canvas 工具：导出 Blob、Blob/File → HTMLImageElement。
 * 被素材归一化、精灵图合成、占位宠物、引擎 Hook 共同使用。
 */

/** 将 canvas 导出为 Blob（优先 webp，失败回退 png）。 */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string = 'image/webp',
  quality: number = 0.92,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), type, quality);
  });
}

/** 将 Blob（图片）加载为 HTMLImageElement。 */
export function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

/** 将 File 加载为 HTMLImageElement。 */
export function fileToImage(file: File): Promise<HTMLImageElement> {
  return blobToImage(file);
}
