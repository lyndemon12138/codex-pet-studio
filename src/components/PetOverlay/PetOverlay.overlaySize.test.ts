/**
 * PetOverlay 浮层尺寸回归测试（v1.3 全局预览浮层尺寸修复 + 多实例 props 契约）。
 *
 * 背景：工程师将 canvas 的 CSS 显示尺寸由 384×416（2×）修正为 192×208（1×），
 * 使其与内部渲染分辨率 FRAME_W×FRAME_H 对齐（1:1 像素显示，避免浮层被错误放大）。
 *
 * v1.3 起 PetOverlay 接收 `instance: OverlayInstance` 而非旧的 `meta/frames`
 * 单例 props；本测试随 props 变更调整，使用 renderToStaticMarkup 仅渲染组件结构
 * （不触发 useEffect 内的引擎/桥接副作用），稳定断言 canvas 尺寸与类名不变量。
 */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PetOverlay } from './PetOverlay';
import { FRAME_W, FRAME_H } from '../../constants/pet';
import type { PetMeta, PetState, Frame, OverlayInstance } from '../../types';

function makeInstance(): OverlayInstance {
  const meta: PetMeta = {
    id: 'regression-pet',
    name: 'Regression Pet',
    schemaVersion: '1.0',
    defaultFps: 12,
    createdAt: new Date('2026-07-16T00:00:00Z').toISOString(),
    updatedAt: new Date('2026-07-16T00:00:00Z').toISOString(),
  };
  const frames = new Map<PetState, Frame[]>();
  return {
    instanceId: 'regression-inst-1',
    petId: meta.id,
    meta,
    frames,
    initialPos: { x: 120, y: 140 },
  };
}

function renderCanvas(): HTMLCanvasElement {
  const markup = renderToStaticMarkup(
    React.createElement(PetOverlay, {
      instance: makeInstance(),
      onClose: () => {},
    }),
  );
  const container = document.createElement('div');
  container.innerHTML = markup;
  const canvas = container.querySelector('canvas.pet-canvas');
  if (!canvas) throw new Error('pet-canvas 未在 PetOverlay 渲染输出中找到');
  return canvas as HTMLCanvasElement;
}

describe('PetOverlay 浮层 canvas CSS 显示尺寸 (v1.3 修复回归)', () => {
  it('canvas 的 CSS 显示尺寸 == 内部帧分辨率 FRAME_W×FRAME_H (192×208)', () => {
    const canvas = renderCanvas();
    expect(canvas.style.width).toBe(`${FRAME_W}px`);
    expect(canvas.style.height).toBe(`${FRAME_H}px`);
    // 与单一真相源常量对齐，1:1 像素显示
    expect(canvas.style.width).toBe('192px');
    expect(canvas.style.height).toBe('208px');
  });

  it('未回归到旧的 2× 放大尺寸 384×416', () => {
    const canvas = renderCanvas();
    expect(canvas.style.width).not.toBe('384px');
    expect(canvas.style.height).not.toBe('416px');
  });

  it('canvas 仍带有 pet-canvas 类名（便于拖拽/右键菜单事件绑定）', () => {
    const canvas = renderCanvas();
    expect(canvas.className).toContain('pet-canvas');
  });

  it('v1.3：浮层不再渲染「再放一只」入口按钮（已上移至 App 主面板）', () => {
    const markup = renderToStaticMarkup(
      React.createElement(PetOverlay, {
        instance: makeInstance(),
        onClose: () => {},
      }),
    );
    const container = document.createElement('div');
    container.innerHTML = markup;
    const addBtn = container.querySelector('button[title="再放一只"]');
    expect(addBtn).toBeNull();
  });
});
