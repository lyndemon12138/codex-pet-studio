/**
 * PreviewPanel 单测：未配置态 idle 兜底动画渲染、占位宠物琥珀边框、「无帧可预览」兜底。
 * 验证 v1.4「真实帧缩略图 / 未配置态回退播放真实 idle 帧动画」关键不变量。
 * 零新增依赖：react-dom/client + act 渲染；URL 走 getFrameUrl（断言 src 以 blob: 开头）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { PreviewPanel } from '../PreviewPanel';
import type { Frame } from '../../../types';
import { revokeAll } from '../../../utils/objectUrlCache';

// 告知 React 进入 act 测试环境，避免告警。
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function makeFrame(seed = 'x'): Frame {
  return { width: 192, height: 208, blob: new Blob([seed], { type: 'image/webp' }) };
}

interface Mounted {
  container: HTMLDivElement;
  root: Root;
}

let current: Mounted | null = null;

function mount(el: ReactElement): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(el);
  });
  current = { container, root };
  return current;
}

async function mountAsync(el: ReactElement): Promise<Mounted> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(el);
  });
  current = { container, root };
  return current;
}

beforeEach(() => {
  revokeAll();
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  if (current) {
    act(() => current!.root.unmount());
    if (current.container.parentNode) {
      current.container.parentNode.removeChild(current.container);
    }
    current = null;
  }
  vi.restoreAllMocks();
});

describe('PreviewPanel', () => {
  it('未配置态 + idle 有帧 → 回退播放真实 idle 帧动画（含「idle 兜底 ·」角标与 blob 图）', async () => {
    const loadIdleFrames = vi.fn(async () => [makeFrame('a'), makeFrame('b')]);
    const { container } = await mountAsync(
      <PreviewPanel
        frames={[]}
        fps={8}
        petId="pet-prev"
        state="running-right"
        loadIdleFrames={loadIdleFrames}
      />,
    );
    // 异步取帧后渲染
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('idle 兜底 ·');
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect((img as HTMLImageElement).getAttribute('src') ?? '').toMatch(/^blob:/);
  });

  it('未配置态 + idle 空 → 渲染「无帧可预览（未配置）」兜底', async () => {
    const loadIdleFrames = vi.fn(async () => []);
    const { container } = await mountAsync(
      <PreviewPanel
        frames={[]}
        fps={8}
        petId="pet-prev-empty"
        loadIdleFrames={loadIdleFrames}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('无帧可预览（未配置）');
  });

  it('已配置态 + 占位宠物 → 琥珀边框(ring-amber-500)区分示意', () => {
    const { container } = mount(
      <PreviewPanel
        frames={[makeFrame('1'), makeFrame('2')]}
        fps={8}
        petId="pet-ph"
        state="idle"
        isPlaceholder={true}
      />,
    );
    expect(container.querySelector('.ring-amber-500')).not.toBeNull();
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect((img as HTMLImageElement).getAttribute('src') ?? '').toMatch(/^blob:/);
  });

  it('已配置态 + 真实宠物 → 无琥珀边框', () => {
    const { container } = mount(
      <PreviewPanel
        frames={[makeFrame('1')]}
        fps={8}
        petId="pet-real"
        state="idle"
        isPlaceholder={false}
      />,
    );
    expect(container.querySelector('.ring-amber-500')).toBeNull();
  });
});
