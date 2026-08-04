/**
 * StateEditor 单测：删除单帧后必须按态失效帧 URL 缓存（invalidateState）。
 * 验证 v1.4「导入 / 删 / 替换后 invalidateState」关键接线（含 useCallback 修复后的 loadIdleFrames 透传）。
 * 零新增依赖：react-dom/client + act 渲染；直接 spy 模块级 objectUrlCache.invalidateState。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { StateEditor } from '../StateEditor';
import * as objectUrlCache from '../../../utils/objectUrlCache';
import type { Frame, PetMeta } from '../../../types';
import { revokeAll } from '../../../utils/objectUrlCache';

// 告知 React 进入 act 测试环境，避免告警。
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function makeFrame(seed = 'x'): Frame {
  return { width: 192, height: 208, blob: new Blob([seed], { type: 'image/webp' }) };
}

function makeMeta(isPlaceholder = false): PetMeta {
  return {
    id: 'pet-s',
    name: '测试宠物',
    schemaVersion: '1.0',
    defaultFps: 8,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isPlaceholder,
  };
}

interface Mounted {
  container: HTMLDivElement;
  root: Root;
}

let current: Mounted | null = null;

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

describe('StateEditor', () => {
  it('删除单帧 → 调用 invalidateState(petId, currentState) 回收该态帧 URL 缓存', async () => {
    const frames = [makeFrame('1'), makeFrame('2')];
    const loadStateFrames = vi.fn(async () => frames);
    const saveStateFrames = vi.fn(async () => {});
    const invalidateSpy = vi
      .spyOn(objectUrlCache, 'invalidateState')
      .mockImplementation(() => {});

    const { container } = await mountAsync(
      <StateEditor
        petId="pet-s"
        meta={makeMeta()}
        fps={8}
        loadStateFrames={loadStateFrames}
        saveStateFrames={saveStateFrames}
        onApplyToPet={() => {}}
      />,
    );

    // 等帧加载（useEffect → loadStateFrames → setFrames）
    await act(async () => {
      await Promise.resolve();
    });
    expect(loadStateFrames).toHaveBeenCalled();

    // 真实宠物不显示「示意」角标
    expect(container.textContent).not.toContain('示意');

    // 找到删除按钮（title="删除"）并点击
    const delBtn = container.querySelector(
      'button[title="删除"]',
    ) as HTMLButtonElement | null;
    expect(delBtn).not.toBeNull();

    await act(async () => {
      delBtn!.click();
      await Promise.resolve();
    });

    // 关键接线：删帧后必须按态失效缓存（current 默认 idle）
    expect(invalidateSpy).toHaveBeenCalledWith('pet-s', 'idle');
    expect(saveStateFrames).toHaveBeenCalled();
  });

  it('占位宠物 → 编辑区透传 isPlaceholder，FrameGrid 显示「示意」角标', async () => {
    const loadStateFrames = vi.fn(async () => [makeFrame('1'), makeFrame('2')]);
    const { container } = await mountAsync(
      <StateEditor
        petId="pet-ph"
        meta={makeMeta(true)}
        fps={8}
        loadStateFrames={loadStateFrames}
        saveStateFrames={vi.fn(async () => {})}
        onApplyToPet={() => {}}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('示意');
  });
});
