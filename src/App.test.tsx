/**
 * App 集成测试（v1.3 桌面多宠物同屏）。
 *
 * 覆盖：
 *  - 「▶ 全局预览」追加一只浮层（overlays 集合增加）；
 *  - active 已上屏时「全局预览」改为打开 PetPicker（不再重复追加）；
 *  - 「收起全部桌宠」清空全部浮层（collapseAll）；
 *  - 浮层关闭按钮仅移除该实例；
 *  - useOverlays 集合语义：增删 / 清空 / 已上屏排除推导（多实例独立移除）。
 *
 * 通过 mock 掉引擎/桥接/精灵图合成，避免真实 canvas/rAF，聚焦状态编排。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import App from './App';
import { useOverlays } from './hooks/useOverlays';
import type { PetMeta, Pos } from './types';

// ---- mock 重引擎/桥接/精灵图合成（与 PetOverlay 实际 import 解析为同一模块）----
vi.mock('./hooks/usePetEngine', () => ({
  usePetEngine: () => ({
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    engineRef: { current: null },
  }),
}));

vi.mock('./platform/bridge', () => ({
  WebBridge: class {
    attach() {}
    setAlwaysOnTop() {}
    setClickThrough() {}
    beginDrag() {}
    quit() {}
  },
}));

vi.mock('./assets/spriteComposer', () => ({
  compose: vi.fn(async () => new Blob(['x'], { type: 'image/webp' })),
}));

// ---------------------------------------------------------------------------
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

// 等待条件成立（轮询 DOM，兼容异步状态更新）。
async function waitFor(fn: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('waitFor 超时：' + fn.toString());
}

function clickButtonByText(text: string): void {
  const buttons = Array.from(container.querySelectorAll('button')) as HTMLButtonElement[];
  const btn = buttons.find((b) => (b.textContent ?? '').includes(text));
  if (!btn) throw new Error(`未找到按钮：${text}`);
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

function overlayCount(): number {
  return container.querySelectorAll('.pet-overlay-root').length;
}

// ============================ App 集成 ============================
describe('App 多浮层编排（UI 驱动）', () => {
  it('「▶ 全局预览」追加一只浮层', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('▶ 全局预览')));
    clickButtonByText('▶ 全局预览');
    await waitFor(() => overlayCount() === 1);
    expect(overlayCount()).toBe(1);
  });

  it('active 已上屏时「▶ 全局预览」改为打开选择器（不重复追加）', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('▶ 全局预览')));
    clickButtonByText('▶ 全局预览');
    await waitFor(() => overlayCount() === 1);
    // 再次点击：active 已在屏 → 应打开 PetPicker，而非再追加
    clickButtonByText('▶ 全局预览');
    await waitFor(() => (container.textContent ?? '').includes('再放一只 · 选择宠物'));
    expect(overlayCount()).toBe(1);
  });

  it('「收起全部桌宠」清空全部浮层', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('▶ 全局预览')));
    clickButtonByText('▶ 全局预览');
    await waitFor(() => overlayCount() === 1);
    clickButtonByText('收起全部桌宠');
    await waitFor(() => overlayCount() === 0);
    expect(overlayCount()).toBe(0);
  });

  it('浮层关闭按钮仅移除该实例', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('▶ 全局预览')));
    clickButtonByText('▶ 全局预览');
    await waitFor(() => overlayCount() === 1);
    const closeBtn = container.querySelector('button[title="退出"]') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    closeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitFor(() => overlayCount() === 0);
    expect(overlayCount()).toBe(0);
  });

  it('顶部动作栏「＋ 再放一只」按钮打开 PetPicker 选择器（浮层不重复追加）', async () => {
    act(() => root.render(<App />));
    await waitFor(() =>
      !!Array.from(container.querySelectorAll('button')).find((b) =>
        (b.textContent ?? '').includes('＋ 再放一只'),
      ),
    );
    // 点击顶部动作栏的「＋ 再放一只」按钮
    clickButtonByText('＋ 再放一只');
    await waitFor(() => (container.textContent ?? '').includes('再放一只 · 选择宠物'));
    // 「再放一只」入口已上移至主面板，浮层本身不再含该按钮
    expect(container.querySelector('button[title="再放一只"]')).toBeNull();
    expect(overlayCount()).toBe(0); // 仅打开选择器，不追加浮层
  });

  it('「应用到桌宠 ▶」已上屏时改为打开选择器、不重复 append', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!Array.from(container.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('▶ 全局预览')));
    // 先把 active 宠物上屏
    clickButtonByText('▶ 全局预览');
    await waitFor(() => overlayCount() === 1);
    // StateEditor 面板随 active 宠物一并渲染，其「应用到桌宠 ▶」按钮即 onApplyToPet
    const applyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('应用到桌宠'),
    ) as HTMLButtonElement | undefined;
    expect(applyBtn).toBeDefined();
    // 点击：active 已上屏 → 应打开 PetPicker，而非再追加一只重复浮层
    act(() => applyBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await waitFor(() => (container.textContent ?? '').includes('再放一只 · 选择宠物'));
    expect(overlayCount()).toBe(1); // 去重：浮层数量不变，未重复 append
  });
});

// ============================ useOverlays 集合语义 ============================
function makePet(id: string, name: string): PetMeta {
  return {
    id,
    name,
    schemaVersion: '1.0',
    defaultFps: 12,
    createdAt: '2026-07-16T00:00:00Z',
    updatedAt: '2026-07-16T00:00:00Z',
  };
}

interface HarnessApi {
  overlays: { instanceId: string; petId: string; initialPos: Pos }[];
  excludePetIds: string[];
  appendOverlay: (petId: string) => Promise<void>;
  removeOverlay: (instanceId: string) => void;
  collapseAll: () => void;
}

function Harness({
  pets,
  apiRef,
}: {
  pets: { pets: PetMeta[]; loadAllFrames: (id: string) => Promise<Map<unknown, unknown[]>> };
  apiRef: { current: HarnessApi | null };
}) {
  const api = useOverlays(pets as any);
  apiRef.current = api as unknown as HarnessApi;
  return null;
}

describe('useOverlays 集合增删 / 清空 / 排除推导', () => {
  it('追加两只 → 各自独立；移除其一仅删该实例；清空全部', async () => {
    const petsMock = {
      pets: [makePet('a', 'A'), makePet('b', 'B')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock as any} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.appendOverlay('a');
    });
    await act(async () => {
      await apiRef.current!.appendOverlay('b');
    });

    expect(apiRef.current!.overlays.length).toBe(2);
    expect(apiRef.current!.excludePetIds).toEqual(['a', 'b']);

    // 移除第一只，应仅删该实例
    const firstId = apiRef.current!.overlays[0].instanceId;
    act(() => apiRef.current!.removeOverlay(firstId));
    expect(apiRef.current!.overlays.length).toBe(1);
    expect(apiRef.current!.overlays[0].petId).toBe('b');
    expect(apiRef.current!.excludePetIds).toEqual(['b']);

    // 清空全部
    act(() => apiRef.current!.collapseAll());
    expect(apiRef.current!.overlays.length).toBe(0);
  });

  it('并发追加两只 → 函数式更新下错开序号正确且 id 唯一', async () => {
    const petsMock = {
      pets: [makePet('a', 'A'), makePet('b', 'B')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock as any} apiRef={apiRef} />));

    // 真正并发：两路同时进入 loadAllFrames 后再进入 setOverlays 函数式更新
    await act(async () => {
      const p1 = apiRef.current!.appendOverlay('a');
      const p2 = apiRef.current!.appendOverlay('b');
      await Promise.all([p1, p2]);
    });

    const ov = apiRef.current!.overlays;
    expect(ov.length).toBe(2);

    // id 唯一（集合内不可重复，作为 React key）
    const ids = new Set(ov.map((o) => o.instanceId));
    expect(ids.size).toBe(2);

    // 函数式更新以 prev.length 推导序号 → 两只坐标错开、不重叠
    expect(ov[0].initialPos.x).not.toBe(ov[1].initialPos.x);
    expect(ov[0].initialPos.y).not.toBe(ov[1].initialPos.y);

    // 已上屏推导包含两者
    expect(apiRef.current!.excludePetIds).toEqual(['a', 'b']);
  });
});
