/**
 * 测试：src/assets/placeholder.ts
 * mock ../storage/db 避免真实 IndexedDB，验证 generatePlaceholderPet：
 *  - 生成 9 态，每态帧数 > 0（此处为 8）；
 *  - 单帧尺寸 192×208；
 *  - 每帧 blob 非空；
 *  - db.putPet 与每态 db.saveFrames 均被调用。
 */
import { describe, it, expect, vi } from 'vitest';

// 注意：vi.mock 工厂会被提升至文件顶部，因此不能引用其下方用 const 声明的变量。
// 将 vi.fn 定义在工厂内部；测试里再从被 mock 的模块导入 db 来断言。
vi.mock('../storage/db', () => {
  const putPet = vi.fn(async () => {});
  const saveFrames = vi.fn(async () => {});
  return { db: { putPet, saveFrames } };
});

import { generatePlaceholderPet } from './placeholder';
import { db } from '../storage/db';
import { STATE_ORDER, FRAME_W, FRAME_H } from '../constants/pet';

describe('generatePlaceholderPet', () => {
  it('生成 9 态，每态 8 帧，单帧 192×208，blob 非空', async () => {
    const meta = await generatePlaceholderPet();

    expect(meta.name).toBe('占位宠物');
    expect(db.putPet).toHaveBeenCalledTimes(1);

    // saveFrames 被 9 态各调用一次
    expect(db.saveFrames).toHaveBeenCalledTimes(STATE_ORDER.length);

    const savedStates = new Set(db.saveFrames.mock.calls.map((c) => c[1]));
    expect(savedStates.size).toBe(STATE_ORDER.length);
    for (const s of STATE_ORDER) expect(savedStates.has(s)).toBe(true);

    // 每态帧数与尺寸
    for (const call of db.saveFrames.mock.calls) {
      const state = call[1] as string;
      const frames = call[2] as Array<{ width: number; height: number; blob: Blob }>;
      expect(STATE_ORDER).toContain(state);
      expect(frames.length).toBe(8); // PLACEHOLDER_FRAMES
      for (const f of frames) {
        expect(f.width).toBe(FRAME_W);
        expect(f.height).toBe(FRAME_H);
        expect(f.blob).toBeInstanceOf(Blob);
        expect(f.blob.size).toBeGreaterThan(0);
      }
    }
  });
});
