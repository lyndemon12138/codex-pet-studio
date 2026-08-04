/**
 * PetOverlay 拖拽落盘测试（v1.3 增量：P0 浮层位置记忆）。
 *
 * 验证 `onPersistPos` 仅在「确有拖拽（mousedown + mousemove + mouseup）」时触发，
 * 且回调携带的是拖拽结束时的「最新坐标」（posRef 规避闭包旧值）；
 * 纯 mousedown + mouseup（无位移）不触发落盘（零 debounce、mousemove 不写库）。
 *
 * 通过 mock 重引擎 / 桥接 / 精灵图合成，避免真实 canvas / rAF。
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

function makeInstance(id: string, initialPos = { x: 10, y: 10 }): OverlayInstance {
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
    initialPos,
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

/** 在 canvas 上按下并拖拽到 (toX,toY)，最后松开（全部在 window 上派发 move/up）。 */
function drag(canvas: HTMLElement, fromX: number, fromY: number, toX: number, toY: number): void {
  act(() => {
    canvas.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, clientX: fromX, clientY: fromY }),
    );
  });
  act(() => {
    window.dispatchEvent(
      new MouseEvent('mousemove', { clientX: toX, clientY: toY }),
    );
  });
  act(() => {
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: toX, clientY: toY }));
  });
}

describe('PetOverlay 拖拽落盘（onPersistPos）', () => {
  it('拖拽（mousedown+move+mouseup）后回调 onPersistPos 且坐标为最新', () => {
    const onPersistPos = vi.fn();
    act(() =>
      root.render(<PetOverlay instance={makeInstance('a')} onClose={vi.fn()} onPersistPos={onPersistPos} />),
    );
    const canvas = container.querySelector('canvas.pet-canvas') as HTMLCanvasElement;

    // 初始 pos {x:10,y:10}；在 (100,100) 按下 → offset = {90,90}
    // 拖到 (200,200) → 实际 pos = {200-90, 200-90} = {110,110}
    drag(canvas, 100, 100, 200, 200);

    expect(onPersistPos).toHaveBeenCalledTimes(1);
    expect(onPersistPos).toHaveBeenCalledWith('a', { x: 110, y: 110 });
  });

  it('多次 mousemove → 回调携带最后一次坐标（非中间值、非初始值）', () => {
    const onPersistPos = vi.fn();
    act(() =>
      root.render(<PetOverlay instance={makeInstance('a')} onClose={vi.fn()} onPersistPos={onPersistPos} />),
    );
    const canvas = container.querySelector('canvas.pet-canvas') as HTMLCanvasElement;

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100 }));
    });
    act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 200 })));
    act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 300 })));
    act(() => window.dispatchEvent(new MouseEvent('mouseup', { clientX: 300, clientY: 300 })));

    expect(onPersistPos).toHaveBeenCalledTimes(1);
    // offset = {90,90}；末次 (300,300) → {210,210}
    expect(onPersistPos).toHaveBeenCalledWith('a', { x: 210, y: 210 });
  });

  it('纯 mousedown + mouseup（无位移）不落盘（零 debounce）', () => {
    const onPersistPos = vi.fn();
    act(() =>
      root.render(<PetOverlay instance={makeInstance('a')} onClose={vi.fn()} onPersistPos={onPersistPos} />),
    );
    const canvas = container.querySelector('canvas.pet-canvas') as HTMLCanvasElement;

    act(() => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 100 }));
    });

    expect(onPersistPos).not.toHaveBeenCalled();
  });

  it('不传 onPersistPos 也不抛错（可选 prop）', () => {
    act(() => root.render(<PetOverlay instance={makeInstance('a')} onClose={vi.fn()} />));
    const canvas = container.querySelector('canvas.pet-canvas') as HTMLCanvasElement;
    expect(() => drag(canvas, 100, 100, 200, 200)).not.toThrow();
  });
});
