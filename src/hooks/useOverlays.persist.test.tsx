/**
 * useOverlays 位置记忆持久化测试（v1.3 增量）。
 *
 * 通过内部 Harness 直接驱动 `useOverlays`，验证：
 *  - append / remove / collapse → 即时落盘（saveLayoutNow 行为）；
 *  - persistPos → 更新该实例坐标落盘；
 *  - restoreLayout → 跳过已删 petId、复用记忆 instanceId/坐标、空布局 no-op。
 *
 * 不依赖真实 canvas / IndexedDB 引擎，loadAllFrames 由 petsMock 提供空 Map。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useOverlays } from './useOverlays';
import { loadLayout, LAYOUT_KEY } from '../utils/overlayLayout';
import type { PetMeta, Pos } from '../types';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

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
  appendOverlay: (petId: string, pos?: Pos, instanceId?: string) => Promise<void>;
  removeOverlay: (instanceId: string) => void;
  collapseAll: () => void;
  restoreLayout: (pets: unknown) => Promise<void>;
  persistPos: (instanceId: string, pos: Pos) => void;
}

function Harness({
  pets,
  apiRef,
}: {
  pets: unknown;
  apiRef: { current: HarnessApi | null };
}) {
  const api = useOverlays(pets as never);
  apiRef.current = api as unknown as HarnessApi;
  return null;
}

describe('useOverlays 位置记忆持久化', () => {
  it('appendOverlay → 即时落盘一条（petId / instanceId / pos）', async () => {
    const petsMock = {
      pets: [makePet('a', 'A')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.appendOverlay('a');
    });

    const items = loadLayout().items;
    expect(items).toHaveLength(1);
    expect(items[0].petId).toBe('a');
    expect(items[0].v).toBe(1);
    expect(typeof items[0].instanceId).toBe('string');
    expect(items[0].pos).toEqual(apiRef.current!.overlays[0].initialPos);
  });

  it('removeOverlay → 落盘剔除该实例（其余保留）', async () => {
    const petsMock = {
      pets: [makePet('a', 'A'), makePet('b', 'B')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.appendOverlay('a');
    });
    await act(async () => {
      await apiRef.current!.appendOverlay('b');
    });

    const firstId = apiRef.current!.overlays[0].instanceId;
    act(() => apiRef.current!.removeOverlay(firstId));

    const items = loadLayout().items;
    expect(items).toHaveLength(1);
    expect(items[0].petId).toBe('b');
  });

  it('collapseAll → 落盘空集合（重开为空）', async () => {
    const petsMock = {
      pets: [makePet('a', 'A')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.appendOverlay('a');
    });
    expect(loadLayout().items).toHaveLength(1);

    act(() => apiRef.current!.collapseAll());
    expect(loadLayout().items).toEqual([]);
  });

  it('persistPos → 更新该实例坐标落盘', async () => {
    const petsMock = {
      pets: [makePet('a', 'A')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.appendOverlay('a');
    });
    const id = apiRef.current!.overlays[0].instanceId;
    const newPos: Pos = { x: 999, y: 888 };
    act(() => apiRef.current!.persistPos(id, newPos));

    const item = loadLayout().items.find((it) => it.instanceId === id);
    expect(item?.pos).toEqual(newPos);
  });

  it('restoreLayout → 跳过已删 petId；复用记忆 instanceId 与坐标恢复现存 pet', async () => {
    const saved = {
      v: 1,
      items: [
        { v: 1, instanceId: 'gone-1', petId: 'deleted', pos: { x: 1, y: 1 } },
        { v: 1, instanceId: 'keep-1', petId: 'a', pos: { x: 222, y: 333 } },
      ],
    };
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(saved));

    const petsMock = {
      pets: [makePet('a', 'A')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.restoreLayout(petsMock);
    });

    // 已删 pet 被跳过 → 仅 1 个浮层
    expect(apiRef.current!.overlays).toHaveLength(1);
    const ov = apiRef.current!.overlays[0];
    expect(ov.petId).toBe('a');
    expect(ov.instanceId).toBe('keep-1'); // 记忆 instanceId 复用
    expect(ov.initialPos).toEqual({ x: 222, y: 333 }); // 记忆坐标恢复
  });

  it('restoreLayout → 空布局 no-op（不渲染任何浮层）', async () => {
    localStorage.clear();
    const petsMock = {
      pets: [makePet('a', 'A')],
      loadAllFrames: vi.fn(async () => new Map()),
    };
    const apiRef: { current: HarnessApi | null } = { current: null };
    act(() => root.render(<Harness pets={petsMock} apiRef={apiRef} />));

    await act(async () => {
      await apiRef.current!.restoreLayout(petsMock);
    });
    expect(apiRef.current!.overlays).toHaveLength(0);
  });
});
