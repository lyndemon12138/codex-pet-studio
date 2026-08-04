/**
 * 测试：src/assets/AssetPipeline.ts 的 MP4 分支端到端接入（增量 v1.1 补强）
 *
 * 手法（同 v1 db.test.ts）：
 *  - 全局 fake-indexeddb（vitest.setup.ts 已 `import 'fake-indexeddb/auto'`）用于 saveFrames/loadFrames 往返。
 *  - 视频解码属「浏览器 <video>」边界，在 Node/jsdom 下不可真实执行；用 vi.mock 将
 *    videoExtractor.extractVideoFrames 替换为桩，桩内用已导出的 MockVideoProvider 产出原尺寸 canvas
 *    （与架构「VideoFrameProvider 可注入」的测试性目标一致），其余（importAsset 的 mp4 分支 →
 *    normalizeRawFrames → regionToFrame cover 缩放到 192×208 → db.saveFrames → loadFrames）走真实代码。
 *
 * 覆盖：
 *  ① importAsset(mp4) 内部走 extractVideoFrames 并经 normalize 输出 Frame 均为 192×208；
 *  ② 该 state 帧经 saveFrames 写入、loadFrames 可回读；
 *  ③ 不影响其余 8 态；
 *  ④ onProgress 进度回调逐帧递增、末次 (N,N)；
 *  ⑤ 错误路径：extractVideoFrames 抛 ExtractError 时透传至 UI catch，取 userMessage；
 *  ⑥ ExtractError 5 个错误码均携带中文 userMessage（UI 兜底链契约）；
 *  ⑦ MP4 UI 参数校验用到的导出常量（.mov 拒识 / 帧数上限=8 / 默认 uniform / accept）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// 仅替换 extractVideoFrames 为桩，其余（MockVideoProvider / ExtractError / 纯函数）保持真实。
vi.mock('./videoExtractor', async () => {
  const actual = await vi.importActual<typeof import('./videoExtractor')>('./videoExtractor');
  return { ...actual, extractVideoFrames: vi.fn() };
});

import { assetPipeline } from './AssetPipeline';
import { extractVideoFrames, MockVideoProvider, ExtractError } from './videoExtractor';
import { db } from '../storage/db';
import {
  STATE_ORDER,
  FRAME_W,
  FRAME_H,
  MAX_FRAMES_PER_STATE,
  MP4_MAX_FRAMES,
  MP4_DEFAULT_FRAMES,
  MP4_DEFAULT_MODE,
  MP4_UNSUPPORTED_TYPES,
  MP4_ACCEPT,
  SCHEMA_VERSION,
  makePetId,
} from '../constants/pet';
import type { PetMeta, PetState, Mp4Input } from '../types';

const mockedExtract = vi.mocked(extractVideoFrames);

/** 用 MockVideoProvider 产出 n 张原尺寸 canvas（模拟真实抽帧结果）。 */
function canvasesFromProvider(n: number): HTMLCanvasElement[] {
  const provider = new MockVideoProvider({ meta: { duration: 4, width: 640, height: 480 } });
  return Array.from({ length: n }, () => provider.snap());
}

/** 让桩按「输入参数（缺省 MP4_MAX_FRAMES=64 帧）」产出 canvas，并透传 onProgress（模拟逐帧抽帧进度）。 */
function mockExtractByOptions(): void {
  mockedExtract.mockImplementation(async (_file, opts, onProgress) => {
    const n = opts?.frames ?? MP4_MAX_FRAMES; // 与真实 extractVideoFrames 默认 64 帧一致
    const canvases = canvasesFromProvider(n);
    canvases.forEach((_, i) => onProgress?.(i + 1, canvases.length));
    return canvases;
  });
}

function makeMeta(name: string): PetMeta {
  const id = makePetId(name);
  const ts = new Date().toISOString();
  return {
    id,
    name,
    schemaVersion: SCHEMA_VERSION,
    defaultFps: 12,
    createdAt: ts,
    updatedAt: ts,
  };
}

beforeEach(() => {
  mockedExtract.mockReset();
  mockExtractByOptions();
});

describe('importAsset(mp4) 端到端接入', () => {
  it('① 抽帧→归一化→写库，输出 Frame 全 192×208，loadFrames 可回读', async () => {
    const meta = makeMeta('MP4端到端');
    await db.putPet(meta);
    const state: PetState = 'waving';
    const N = 5;
    const file = new File([], 'v.mp4', { type: 'video/mp4' });
    const input: Mp4Input = { kind: 'mp4', file, state, options: { frames: N, mode: 'uniform' } };

    const frames = await assetPipeline.importAsset(meta.id, input);

    // 内部确实走了 extractVideoFrames
    expect(mockedExtract).toHaveBeenCalledTimes(1);
    expect(mockedExtract.mock.calls[0][0]).toBe(file);
    const passedOpts = mockedExtract.mock.calls[0][1] as any;
    expect(passedOpts.frames).toBe(N);
    expect(passedOpts.mode).toBe('uniform');
    expect(passedOpts.start).toBeUndefined();
    expect(passedOpts.end).toBeUndefined();
    // provider 注入点默认未设置（走默认 DomVideoProvider）
    expect(passedOpts.provider).toBeUndefined();

    // ② 经 normalize 输出恒为 192×208
    expect(frames).toHaveLength(N);
    for (const f of frames) {
      expect(f.width).toBe(FRAME_W);
      expect(f.height).toBe(FRAME_H);
    }

    // ③ saveFrames 已写入、loadFrames 可回读
    const got = await db.getFrames(meta.id, state);
    expect(got).toHaveLength(N);
    expect(got[0].width).toBe(FRAME_W);
    expect(got[0].height).toBe(FRAME_H);
    const map = await db.loadFrames(meta.id);
    expect(map.get(state)!).toHaveLength(N);
  });

  it('② 仅写入目标态，其余 8 态保持空（隔离性）', async () => {
    const meta = makeMeta('MP4隔离');
    await db.putPet(meta);
    const state: PetState = 'running-right';
    const input: Mp4Input = {
      kind: 'mp4',
      file: new File([], 'v.mp4'),
      state,
      options: { frames: 4 },
    };

    await assetPipeline.importAsset(meta.id, input);

    const map = await db.loadFrames(meta.id);
    expect(map.size).toBe(9); // 9 态齐全
    for (const s of STATE_ORDER) {
      if (s === state) expect(map.get(s)!).toHaveLength(4);
      else expect(map.get(s)!).toHaveLength(0); // 其余态不受影响
    }
  });

  it('无 options 时默认抽满 MP4_MAX_FRAMES=64 帧', async () => {
    const meta = makeMeta('MP4默认');
    await db.putPet(meta);
    const input: Mp4Input = { kind: 'mp4', file: new File([], 'v.mp4'), state: 'idle' };

    const frames = await assetPipeline.importAsset(meta.id, input);

    expect(frames).toHaveLength(MP4_MAX_FRAMES); // 64
    const passedOpts = mockedExtract.mock.calls[0][1] as any;
    expect(passedOpts.frames).toBeUndefined();
    expect(passedOpts.mode).toBeUndefined();
  });

  it('④ onProgress 逐帧递增，末次为 (N,N)', async () => {
    const meta = makeMeta('MP4进度');
    await db.putPet(meta);
    const calls: [number, number][] = [];
    const frames = await assetPipeline.importAsset(
      meta.id,
      { kind: 'mp4', file: new File([], 'v.mp4'), state: 'jumping', options: { frames: 6 } },
      (done, total) => calls.push([done, total]),
    );
    expect(frames).toHaveLength(6);
    expect(calls).toHaveLength(6);
    expect(calls[calls.length - 1]).toEqual([6, 6]);
    calls.forEach(([done], i) => expect(done).toBe(i + 1));
  });
});

describe('错误路径：extractVideoFrames 抛 ExtractError → 透传至 UI catch', () => {
  it('⑤ UNSUPPORTED_CODEC 透传；StateEditor 兜底链取 userMessage；该态不写入', async () => {
    const meta = makeMeta('MP4错误');
    await db.putPet(meta);
    const err = new ExtractError(
      'UNSUPPORTED_CODEC',
      '当前浏览器无法解码该视频，请转码为 MP4/H.264 后重试',
    );
    mockedExtract.mockRejectedValue(err);

    let caught: unknown;
    try {
      await assetPipeline.importAsset(meta.id, {
        kind: 'mp4',
        file: new File([], 'v.mp4'),
        state: 'failed',
      });
    } catch (e) {
      caught = e;
    }

    // importAsset 不捕获，直接透传
    expect(caught).toBeInstanceOf(ExtractError);
    // 复现 StateEditor.handleImportMp4 的 catch 链：取 userMessage 兜底展示
    const msg = caught instanceof ExtractError ? caught.userMessage : 'MP4 抽帧失败，请重试或换用 MP4(H.264)';
    expect(msg).toContain('MP4');
    expect(msg).toContain('H.264');
    // 出错不应写入该态
    expect(await db.getFrames(meta.id, 'failed')).toHaveLength(0);
  });
});

describe('ExtractError 错误码 + 中文 userMessage（UI 兜底链契约）', () => {
  const cases: [ExtractError['code'], string][] = [
    ['UNSUPPORTED_CODEC', '当前浏览器无法解码'],
    ['INVALID_DURATION', '时长'],
    ['SEEK_FAILED', '定位'],
    ['BLANK_FRAME', '空白'],
    ['CANVAS_CTX', '画布'],
  ];
  for (const [code, hint] of cases) {
    it(`code=${code}：instanceof ExtractError 且 userMessage 为中文非空`, () => {
      const e = new ExtractError(code, `${hint}测试兜底`);
      expect(e).toBeInstanceOf(ExtractError);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBe(code);
      expect(typeof e.userMessage).toBe('string');
      expect(e.userMessage.length).toBeGreaterThan(0);
      // 中文兜底文案应含 CJK 字符
      expect(/[一-鿿]/.test(e.userMessage)).toBe(true);
      // 与 StateEditor 兜底链契约一致：instanceof 命中则取 userMessage
      const shown = e instanceof ExtractError ? e.userMessage : '兜底';
      expect(shown).toBe(e.userMessage);
    });
  }
});

describe('MP4 UI 参数校验（导出常量层）', () => {
  it('MP4_UNSUPPORTED_TYPES 含 video/quicktime（.mov 拒识）', () => {
    expect(MP4_UNSUPPORTED_TYPES).toContain('video/quicktime');
  });

  it('MP4_MAX_FRAMES = MAX_FRAMES_PER_STATE = 64（帧数硬上限，对应 UI clamp 上界）', () => {
    expect(MP4_MAX_FRAMES).toBe(64);
    expect(MP4_MAX_FRAMES).toBe(MAX_FRAMES_PER_STATE);
  });

  it('MP4_DEFAULT_FRAMES = 8，MP4_DEFAULT_MODE = uniform（UI 默认值）', () => {
    expect(MP4_DEFAULT_FRAMES).toBe(8);
    expect(MP4_DEFAULT_MODE).toBe('uniform');
  });

  it('MP4_ACCEPT 含 video/mp4（文件选择器 accept）', () => {
    expect(MP4_ACCEPT).toContain('video/mp4');
  });
});
