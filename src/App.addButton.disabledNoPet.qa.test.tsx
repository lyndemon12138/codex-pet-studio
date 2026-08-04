/**
 * QA 独立回归：无宠物时「＋ 再放一只」禁用（v1.3 UX 调整）。
 *
 * 通过 mock usePets 返回空宠物列表，隔离验证 disabled 表达式的第一分支
 * （pets.pets.length === 0 → disabled）。usePets 真实实现在空库会播种占位宠物，
 * 难以通过 App 直接达到「0 宠物」状态，故以 mock 控制输入。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import App from './App';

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

vi.mock('./hooks/usePets', () => ({
  usePets: () => ({
    ready: true,
    pets: [],
    activePetId: null,
    activePet: null,
    addPet: vi.fn(async () => ''),
    deletePet: vi.fn(async () => {}),
    updatePet: vi.fn(async () => {}),
    setActive: vi.fn(),
    saveStateFrames: vi.fn(async () => {}),
    loadStateFrames: vi.fn(async () => []),
    loadAllFrames: vi.fn(async () => new Map()),
    refresh: vi.fn(async () => {}),
  }),
}));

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

describe('QA：无宠物时「＋ 再放一只」禁用', () => {
  it('pets 为空 → 按钮 disabled', () => {
    act(() => root.render(<App />));
    const btn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('＋ 再放一只'),
    ) as HTMLButtonElement | undefined;
    expect(btn).toBeDefined();
    expect(btn!.disabled).toBe(true);
  });
});
