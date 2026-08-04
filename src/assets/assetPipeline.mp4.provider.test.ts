/**
 * 测试：src/assets/AssetPipeline.ts 的 MP4 分支「VideoFrameProvider 注入点」（QA 增强建议）
 *
 * 目标：验证 Mp4Options.provider 可注入点端到端生效——
 *  - 不 vi.mock videoExtractor，直接走真实 extractVideoFrames；
 *  - 通过 Mp4Input.options.provider 注入 MockVideoProvider，
 *    断言 importAsset(mp4) 确实使用注入的 provider（而非新建 DomVideoProvider），
 *    抽帧→normalize→192×208→saveFrames 全程真实代码，provider.disposed 为 true（finally 路径）。
 *
 * 这比「vi.mock extractVideoFrames」更贴合架构 §1.1『VideoFrameProvider 可注入』的测试性目标：
 * 测试可无需桩掉抽帧实现、直接注入 MockVideoProvider 调用 importAsset。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { assetPipeline } from './AssetPipeline';
import { MockVideoProvider } from './videoExtractor';
import { db } from '../storage/db';
import { FRAME_W, FRAME_H, SCHEMA_VERSION, makePetId } from '../constants/pet';
import type { Mp4Input, PetMeta, PetState } from '../types';

function makeMeta(name: string): PetMeta {
  const id = makePetId(name);
  const ts = new Date().toISOString();
  return { id, name, schemaVersion: SCHEMA_VERSION, defaultFps: 12, createdAt: ts, updatedAt: ts };
}

const META_DUR = 4;
const META_W = 640;
const META_H = 480;

beforeEach(() => {
  // fake-indexeddb 为单例；各用例用唯一 pet id（makeMeta 基于 name）隔离存储，无需 teardown。
});

describe('importAsset(mp4) —— Mp4Options.provider 注入点端到端', () => {
  it('注入 MockVideoProvider：真实 extractVideoFrames 用之抽帧→归一化→写库；provider.disposed=true', async () => {
    const meta = makeMeta('注入端到端');
    await db.putPet(meta);
    const state: PetState = 'waving';
    const N = 5;
    const provider = new MockVideoProvider({
      meta: { duration: META_DUR, width: META_W, height: META_H },
    });
    const input: Mp4Input = {
      kind: 'mp4',
      file: new File([], 'v.mp4', { type: 'video/mp4' }),
      state,
      options: { frames: N, mode: 'uniform', provider },
    };

    const frames = await assetPipeline.importAsset(meta.id, input);

    // 1) 注入的 provider 被真实使用：seek/snap 次数 = 帧数
    expect(provider.seeks).toHaveLength(N);
    expect(provider.snaps).toBe(N);
    // 2) finally 中 dispose 执行（证明用的是注入 provider，而非新建 DomVideoProvider）
    expect(provider.disposed).toBe(true);
    // 3) 经真实 normalize 输出恒为 192×208
    expect(frames).toHaveLength(N);
    for (const f of frames) {
      expect(f.width).toBe(FRAME_W);
      expect(f.height).toBe(FRAME_H);
    }
    // 4) 写库可回读
    const got = await db.getFrames(meta.id, state);
    expect(got).toHaveLength(N);
    expect(got[0].width).toBe(FRAME_W);
  });

  it('注入 provider 时 onProgress 仍逐帧递增、末次 (N,N)', async () => {
    const meta = makeMeta('注入进度');
    await db.putPet(meta);
    const provider = new MockVideoProvider({
      meta: { duration: META_DUR, width: META_W, height: META_H },
    });
    const calls: [number, number][] = [];
    const frames = await assetPipeline.importAsset(
      meta.id,
      {
        kind: 'mp4',
        file: new File([], 'v.mp4'),
        state: 'jumping',
        options: { frames: 6, provider },
      },
      (done, total) => calls.push([done, total]),
    );
    expect(frames).toHaveLength(6);
    expect(calls).toHaveLength(6);
    expect(calls[calls.length - 1]).toEqual([6, 6]);
    calls.forEach(([done], i) => expect(done).toBe(i + 1));
  });

  it('注入点 opt-in：仅传入的 provider 被使用/释放，未传入的 provider 不受影响', async () => {
    const meta = makeMeta('注入隔离');
    await db.putPet(meta);
    const providerIn = new MockVideoProvider({
      meta: { duration: META_DUR, width: META_W, height: META_H },
    });
    const providerOut = new MockVideoProvider({
      meta: { duration: META_DUR, width: META_W, height: META_H },
    });

    await assetPipeline.importAsset(meta.id, {
      kind: 'mp4',
      file: new File([], 'v.mp4'),
      state: 'idle',
      options: { frames: 4, provider: providerIn },
    });

    // 注入的 provider 被使用并释放
    expect(providerIn.disposed).toBe(true);
    expect(providerIn.seeks).toHaveLength(4);
    // 未注入的 provider 完全未触碰（证明注入点 opt-in，不误用默认 DomVideoProvider 之外的对象）
    expect(providerOut.disposed).toBe(false);
    expect(providerOut.seeks).toHaveLength(0);
    expect(providerOut.snaps).toBe(0);
  });
});
