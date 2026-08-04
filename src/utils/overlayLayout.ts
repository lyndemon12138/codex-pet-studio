/**
 * overlayLayout —— 浮层布局 localStorage 读写封装（v1.3 增量：位置记忆）。
 *
 * 仅负责「位置」的序列化 / 反序列化，与帧 blob 无关。提供：
 *  - `loadLayout`：同步读取并做 JSON 容错（损坏 / 缺字段 / 无 localStorage → 空布局）；
 *  - `saveLayout`：写入 `{ v:1, items }`，try/catch 容错；
 *  - `clearLayout`：移除 key。
 *
 * key 常量 `LAYOUT_KEY`、schema 版本 `LAYOUT_VERSION` 供测试与跨模块复用。
 * 该模块与 `overlay.ts`（运行时工具）解耦，便于单测。
 */
import type { OverlayLayout, OverlayLayoutItem, Pos } from '../types';

/** localStorage key（与现有 `codex-pet-active` 存储同机制）。 */
export const LAYOUT_KEY = 'codex_pet_overlay_layout_v1';

/** schema 版本号。 */
export const LAYOUT_VERSION = 1;

/** 空布局（桌面为空，等同首次升级）。 */
const EMPTY_LAYOUT: OverlayLayout = { v: LAYOUT_VERSION, items: [] };

/** 判断是否为「有 localStorage 环境」（SSR / 隐私模式可能缺失）。 */
function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

/** 校验单条 item 是否具备落盘所需的最小字段（instanceId / petId 为 string）。 */
function isValidItem(it: unknown): it is Partial<OverlayLayoutItem> {
  if (!it || typeof it !== 'object') return false;
  const rec = it as Record<string, unknown>;
  return typeof rec.instanceId === 'string' && typeof rec.petId === 'string';
}

/** 归一化坐标（非有限数回退 0，避免 NaN 污染布局）。 */
function normalizePos(p: unknown): Pos {
  const x = (p as { x?: unknown } | null)?.x;
  const y = (p as { y?: unknown } | null)?.y;
  return {
    x: typeof x === 'number' && Number.isFinite(x) ? x : 0,
    y: typeof y === 'number' && Number.isFinite(y) ? y : 0,
  };
}

/**
 * 读取布局（同步、容错）。
 *
 * 以下情形均回退空布局：
 *  - 无 localStorage 环境（SSR / 隐私模式）；
 *  - key 不存在；
 *  - JSON 解析失败；
 *  - 结构缺字段（非对象 / items 非数组 / 单条缺字段）。
 *
 * @returns 解析后的 `OverlayLayout`，始终含 `v` 与 `items`
 */
export function loadLayout(): OverlayLayout {
  if (!hasLocalStorage()) return { ...EMPTY_LAYOUT };
  const raw = localStorage.getItem(LAYOUT_KEY);
  if (!raw) return { ...EMPTY_LAYOUT };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_LAYOUT };
    const itemsRaw = (parsed as { items?: unknown }).items;
    if (!Array.isArray(itemsRaw)) return { ...EMPTY_LAYOUT };
    const items: OverlayLayoutItem[] = itemsRaw
      .filter(isValidItem)
      .map((it) => ({
        v: LAYOUT_VERSION,
        instanceId: it.instanceId as string,
        petId: it.petId as string,
        pos: normalizePos((it as { pos?: unknown }).pos),
      }));
    return { v: LAYOUT_VERSION, items };
  } catch {
    return { ...EMPTY_LAYOUT };
  }
}

/**
 * 写入布局（容错）。
 *
 * @param items 浮层位置条目集合（由 `useOverlays` 推导）
 */
export function saveLayout(items: OverlayLayoutItem[]): void {
  if (!hasLocalStorage()) return;
  const layout: OverlayLayout = { v: LAYOUT_VERSION, items };
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // 容错：隐私模式 / 配额超限 / 序列化异常 —— 静默忽略，不阻断主流程
  }
}

/** 移除布局 key（清空持久记忆）。 */
export function clearLayout(): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(LAYOUT_KEY);
  } catch {
    // 容错
  }
}
