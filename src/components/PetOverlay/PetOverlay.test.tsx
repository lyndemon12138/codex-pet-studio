/**
 * PetOverlay 多实例测试（v1.3）。
 * 验证：多实例独立渲染、关闭仅移除该实例（回调带正确 instanceId）。
 * 「再放一只」入口已上移至 App 主面板顶部动作栏，浮层本身不再承载该按钮。
 * 通过 mock 掉引擎/桥接/精灵图合成，避免真实 canvas/rAF，聚焦组件契约。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { PetOverlay } from './PetOverlay';
import type { OverlayInstance, PetMeta, PetState, Frame } from '../../types';

vi.mock('../../hooks/usePetEngine', () => ({
  usePetEngine: () => ({
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    engineRef: { current: null },
  }),
}));

vi.mock('../../platform/bridge', () => ({
  WebBridge: class {
    attach() {}
    setAlwaysOnTop() {}
    setClickThrough() {}
    beginDrag() {}
    quit() {}
  },
}));

vi.mock('../../assets/spriteComposer', () => ({
  compose: vi.fn(async () => new Blob(['x'], { type: 'image/webp' })),
}));

function makeInstance(id: string): OverlayInstance {
  const meta: PetMeta = {
    id,
    name: id,
    schemaVersion: '1.0',
    defaultFps: 12,
    createdAt: '2026-07-16T00:00:00Z',
    updatedAt: '2026-07-16T00:00:00Z',
  };
  return {
    instanceId: id,
    petId: id,
    meta,
    frames: new Map<PetState, Frame[]>(),
    initialPos: { x: 10, y: 10 },
  };
}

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

describe('PetOverlay 多实例', () => {
  it('多个实例各自独立渲染（各自的 root 与 canvas）', () => {
    const onClose = vi.fn();
    act(() =>
      root.render(
        <div>
          <PetOverlay instance={makeInstance('a')} onClose={onClose} />
          <PetOverlay instance={makeInstance('b')} onClose={onClose} />
        </div>,
      ),
    );
    expect(container.querySelectorAll('.pet-overlay-root').length).toBe(2);
    expect(container.querySelectorAll('canvas.pet-canvas').length).toBe(2);
  });

  it('关闭按钮仅移除该实例（回调携带正确的 instanceId）', () => {
    const onClose = vi.fn();
    act(() =>
      root.render(
        <div>
          <PetOverlay instance={makeInstance('a')} onClose={onClose} />
          <PetOverlay instance={makeInstance('b')} onClose={onClose} />
        </div>,
      ),
    );
    const closeButtons = container.querySelectorAll('button[title="退出"]');
    expect(closeButtons.length).toBe(2);
    act(() =>
      (closeButtons[0] as HTMLButtonElement).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      ),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('a');
  });

  it('浮层上不再存在「再放一只」按钮（已上移至 App 主面板顶部动作栏）', () => {
    const onClose = vi.fn();
    act(() =>
      root.render(
        <PetOverlay instance={makeInstance('a')} onClose={onClose} />,
      ),
    );
    const addBtn = container.querySelector('button[title="再放一只"]');
    expect(addBtn).toBeNull();
  });
});
