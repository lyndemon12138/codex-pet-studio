/**
 * objectUrlCache —— 帧缩略图 object URL 模块级缓存。
 *
 * 目标：9 态 Tab 切换 / 重渲染时复用同一 URL，避免重复解码；
 * 仅在帧变更（删 / 替换 / 导入）时按态失效、宠物删除时整宠失效、页面卸载时全清。
 * Tab 切换（无编辑）不回收（满足「复用、仅 unmount 回收」）。
 */
import type { PetState } from '../constants/pet';

/** 键格式：`petId::state::index`。内容假定对该键稳定。 */
function keyOf(petId: string, state: PetState, index: number): string {
  return `${petId}::${state}::${index}`;
}

const cache = new Map<string, string>();

/**
 * 获取某帧的 object URL，按 `${petId}::${state}::${index}` 复用已建 URL。
 * 内容假定对该键稳定；如需刷新某态，调用 `invalidateState`。
 * @param petId 宠物 id
 * @param state 状态
 * @param index 帧下标
 * @param blob 该帧的 Blob（用于首次创建 URL）
 * @returns 可复用的 object URL 字符串
 */
export function getFrameUrl(
  petId: string,
  state: PetState,
  index: number,
  blob: Blob,
): string {
  const k = keyOf(petId, state, index);
  const existing = cache.get(k);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  cache.set(k, url);
  return url;
}

/**
 * 失效某宠物某状态的全部 URL（删 / 替换 / 导入该态后调用）。
 * 回收对应 object URL 并清除缓存条目。
 * @param petId 宠物 id
 * @param state 状态
 */
export function invalidateState(petId: string, state: PetState): void {
  const prefix = `${petId}::${state}::`;
  for (const k of Array.from(cache.keys())) {
    if (k.startsWith(prefix)) {
      const url = cache.get(k);
      if (url) URL.revokeObjectURL(url);
      cache.delete(k);
    }
  }
}

/**
 * 失效某宠物全部 URL（删除宠物时调用）。
 * @param petId 宠物 id
 */
export function invalidatePet(petId: string): void {
  const prefix = `${petId}::`;
  for (const k of Array.from(cache.keys())) {
    if (k.startsWith(prefix)) {
      const url = cache.get(k);
      if (url) URL.revokeObjectURL(url);
      cache.delete(k);
    }
  }
}

/**
 * 回收全部 URL（页面卸载时调用）。
 */
export function revokeAll(): void {
  for (const url of cache.values()) URL.revokeObjectURL(url);
  cache.clear();
}
