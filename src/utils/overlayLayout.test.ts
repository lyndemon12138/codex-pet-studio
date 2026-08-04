/**
 * overlayLayout 读写容错测试（v1.3 增量：浮层位置记忆）。
 *
 * 覆盖：
 *  - `loadLayout` 各容错分支（无 key / JSON 损坏 / 顶层非对象 / items 非数组 /
 *    单条缺字段 / pos 含非有限数）；
 *  - `saveLayout` → `loadLayout` 往返还原（含 schema 版本字段）；
 *  - `clearLayout` 移除 key；
 *  - 空数组写入 → 重开为空。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadLayout,
  saveLayout,
  clearLayout,
  LAYOUT_KEY,
  LAYOUT_VERSION,
} from './overlayLayout';
import type { OverlayLayoutItem } from '../types';

describe('overlayLayout', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('loadLayout 容错', () => {
    it('无 key → 返回空布局且 items 为空', () => {
      const layout = loadLayout();
      expect(layout.v).toBe(LAYOUT_VERSION);
      expect(layout.items).toEqual([]);
    });

    it('JSON 损坏 → 回退空布局（不抛错）', () => {
      localStorage.setItem(LAYOUT_KEY, '{ not valid json');
      expect(loadLayout().items).toEqual([]);
    });

    it('顶层非对象 → 回退空布局', () => {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(42));
      expect(loadLayout().items).toEqual([]);
    });

    it('items 非数组 → 回退空布局', () => {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ v: 1, items: 'nope' }));
      expect(loadLayout().items).toEqual([]);
    });

    it('单条缺 instanceId / petId → 该条被过滤，其余保留', () => {
      const bad = [
        { v: 1, instanceId: 'a', petId: 'p', pos: { x: 1, y: 2 } },
        { v: 1, petId: 'p2', pos: { x: 3, y: 4 } }, // 缺 instanceId
        { v: 1, instanceId: 'c', pos: { x: 5, y: 6 } }, // 缺 petId
      ];
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ v: 1, items: bad }));
      const items = loadLayout().items;
      expect(items).toHaveLength(1);
      expect(items[0].instanceId).toBe('a');
    });

    it('pos 含非有限数 → 归一化为 0（不污染布局）', () => {
      const bad = [{ v: 1, instanceId: 'a', petId: 'p', pos: { x: NaN, y: Infinity } }];
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ v: 1, items: bad }));
      const it = loadLayout().items[0];
      expect(Number.isFinite(it.pos.x)).toBe(true);
      expect(Number.isFinite(it.pos.y)).toBe(true);
      expect(it.pos.x).toBe(0);
      expect(it.pos.y).toBe(0);
    });

    it('无 localStorage 环境 → 回退空布局（不抛错）', () => {
      const original = (globalThis as any).localStorage;
      // @ts-expect-error 临时移除以模拟隐私模式
      delete (globalThis as any).localStorage;
      try {
        expect(loadLayout().items).toEqual([]);
      } finally {
        (globalThis as any).localStorage = original;
      }
    });
  });

  describe('saveLayout / clearLayout 往返', () => {
    it('saveLayout 后 loadLayout 可还原条目（含 schema 版本）', () => {
      const items: OverlayLayoutItem[] = [
        { v: 1, instanceId: 'i1', petId: 'p1', pos: { x: 11, y: 22 } },
        { v: 1, instanceId: 'i2', petId: 'p2', pos: { x: 33, y: 44 } },
      ];
      saveLayout(items);
      const layout = loadLayout();
      expect(layout.v).toBe(LAYOUT_VERSION);
      expect(layout.items).toHaveLength(2);
      expect(layout.items[0]).toEqual(items[0]);
      expect(layout.items[1]).toEqual(items[1]);
    });

    it('clearLayout 移除 key → loadLayout 回退空', () => {
      saveLayout([{ v: 1, instanceId: 'i1', petId: 'p1', pos: { x: 1, y: 1 } }]);
      expect(loadLayout().items).toHaveLength(1);
      clearLayout();
      expect(loadLayout().items).toEqual([]);
      expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
    });

    it('空数组写入 → loadLayout 返回空 items（重开为空）', () => {
      saveLayout([]);
      const layout = loadLayout();
      expect(layout.v).toBe(LAYOUT_VERSION);
      expect(layout.items).toEqual([]);
    });
  });
});
