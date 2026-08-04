/**
 * FrameGrid 单测：未配置态 idle 兜底渲染、占位 / 真实角标、URL 缓存复用。
 * 不引入 @testing-library（零新增依赖），使用 react-dom/client + act 渲染。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { FrameGrid } from '../FrameGrid';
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
const createdUrls: string[] = [];
let counter = 0;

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
  createdUrls.length = 0;
  counter = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const u = `blob:fg-${counter++}`;
    createdUrls.push(u);
    return u;
  });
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

describe('FrameGrid', () => {
  it('未配置态且 idle 有帧 → 渲染 idle 兜底网格 + 角标', async () => {
    const loadIdleFrames = vi.fn(async () => [makeFrame('a'), makeFrame('b')]);
    const { container } = await mountAsync(
      <FrameGrid
        frames={[]}
        onDelete={() => {}}
        onReplace={() => {}}
        petId="pet-x"
        state="running-right"
        loadIdleFrames={loadIdleFrames}
      />,
    );
    expect(container.textContent).toContain('idle 兜底');
    expect(container.querySelectorAll('img').length).toBe(2);
  });

  it('未配置态且 idle 空 → 回退虚线提示', async () => {
    const loadIdleFrames = vi.fn(async () => []);
    const { container } = await mountAsync(
      <FrameGrid
        frames={[]}
        onDelete={() => {}}
        onReplace={() => {}}
        petId="pet-y"
        loadIdleFrames={loadIdleFrames}
      />,
    );
    expect(container.textContent).toContain('该状态尚未配置帧');
  });

  it('已配置态 + 占位宠物 → 渲染「示意」角标与琥珀边框', () => {
    const { container } = mount(
      <FrameGrid
        frames={[makeFrame()]}
        onDelete={() => {}}
        onReplace={() => {}}
        petId="pet-z"
        state="idle"
        isPlaceholder={true}
      />,
    );
    expect(container.textContent).toContain('示意');
    expect(container.querySelector('.ring-amber-500')).not.toBeNull();
  });

  it('已配置态 + 真实宠物 → 不渲染「示意」角标', () => {
    const { container } = mount(
      <FrameGrid
        frames={[makeFrame()]}
        onDelete={() => {}}
        onReplace={() => {}}
        petId="pet-w"
        state="idle"
        isPlaceholder={false}
      />,
    );
    expect(container.textContent).not.toContain('示意');
  });

  it('缩略图 URL 走 getFrameUrl 缓存（重渲染不重复创建）', () => {
    const el = (
      <FrameGrid
        frames={[makeFrame('1'), makeFrame('2')]}
        onDelete={() => {}}
        onReplace={() => {}}
        petId="pet-cache"
        state="idle"
      />
    );
    const { root } = mount(el);
    expect(createdUrls.length).toBe(2);
    act(() => {
      root.render(el);
    });
    expect(createdUrls.length).toBe(2);
  });
});
