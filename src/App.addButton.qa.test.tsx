/**
 * QA 独立回归：App 顶部动作栏「＋ 再放一只」按钮 disabled 三态 + 打开选择器（v1.3 UX 调整）。
 *
 * 为排除「测试用 fake-indexeddb 在各测试文件间共享导致宠物数不确定」的干扰，本文件
 * 直接 mock usePets 为固定 2 只宠物（确定性输入），保留真实 useOverlays / App 组件 /
 * 真实 disabled 表达式（pets.pets.length === 0 || pets.pets.length === excludePetIds.length），
 * 验证：
 *  - 有未上屏宠物时可用（enabled）；
 *  - 所有宠物都已上屏时禁用（disabled）；
 *  - 点击打开 PetPicker 且不追加浮层；
 *  - 浮层本身不再含「再放一只」入口按钮（反向断言）。
 *
 * 「无宠物禁用」分支见 App.addButton.disabledNoPet.qa.test.tsx（mock pets=[]）。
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

// 确定性输入：固定 2 只宠物，避免依赖共享 fake-indexeddb 的宠物数。
vi.mock('./hooks/usePets', () => {
  const pets = [
    {
      id: 'pet-a',
      name: 'A',
      schemaVersion: '1.0',
      defaultFps: 12,
      createdAt: '2026-07-16T00:00:00Z',
      updatedAt: '2026-07-16T00:00:00Z',
    },
    {
      id: 'pet-b',
      name: 'B',
      schemaVersion: '1.0',
      defaultFps: 12,
      createdAt: '2026-07-16T00:00:00Z',
      updatedAt: '2026-07-16T00:00:00Z',
    },
  ];
  return {
    usePets: () => ({
      ready: true,
      pets,
      activePetId: 'pet-a',
      activePet: pets[0],
      addPet: vi.fn(async () => ''),
      deletePet: vi.fn(async () => {}),
      updatePet: vi.fn(async () => {}),
      setActive: vi.fn(),
      saveStateFrames: vi.fn(async () => {}),
      loadStateFrames: vi.fn(async () => []),
      loadAllFrames: vi.fn(async () => new Map()),
      refresh: vi.fn(async () => {}),
    }),
  };
});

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

async function waitFor(fn: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('waitFor 超时：' + fn.toString());
}

function findAddButton(): HTMLButtonElement | null {
  return (
    (Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('＋ 再放一只'),
    ) as HTMLButtonElement | undefined) ?? null
  );
}

function clickByText(text: string): void {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes(text),
  );
  if (!btn) throw new Error(`未找到按钮：${text}`);
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

function overlayCount(): number {
  return container.querySelectorAll('.pet-overlay-root').length;
}

function findPickerPetButton(): HTMLButtonElement | null {
  return (
    (Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('🐾'),
    ) as HTMLButtonElement | undefined) ?? null
  );
}

describe('QA：「＋ 再放一只」按钮 disabled 三态 + 打开选择器（固定 2 只宠物）', () => {
  it('有未上屏宠物时按钮可用（enabled）', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!findAddButton());
    expect(findAddButton()!.disabled).toBe(false);
  });

  it('所有宠物都已上屏时按钮禁用（disabled）', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!findAddButton());
    const total = 2;
    for (let i = 1; i <= total; i++) {
      expect(findAddButton()!.disabled).toBe(false); // 仍有未上屏宠物时应可用
      clickByText('＋ 再放一只');
      await waitFor(() => (container.textContent ?? '').includes('再放一只 · 选择宠物'));
      const pickBtn = findPickerPetButton();
      expect(pickBtn, `第 ${i} 轮应存在可选宠物`).toBeDefined();
      act(() => pickBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await waitFor(() => overlayCount() === i);
    }
    // 2 只全部上屏 → pets.pets.length === excludePetIds.length → 禁用
    expect(findAddButton()!.disabled).toBe(true);
  });

  it('点击「＋ 再放一只」打开 PetPicker 且不追加浮层、浮层无该按钮', async () => {
    act(() => root.render(<App />));
    await waitFor(() => !!findAddButton());
    clickByText('＋ 再放一只');
    await waitFor(() => (container.textContent ?? '').includes('再放一只 · 选择宠物'));
    expect(overlayCount()).toBe(0);
    // 浮层本身不再含「再放一只」入口按钮（已上移至主面板）
    expect(container.querySelector('button[title="再放一只"]')).toBeNull();
  });
});
