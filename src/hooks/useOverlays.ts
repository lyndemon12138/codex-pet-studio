/**
 * useOverlays —— 多浮层集合状态管理 Hook（v1.3「桌面多宠物同屏」+ 增量：位置记忆）。
 *
 * 作为 `App` 中浮层集合的单一真相源，负责：
 *  - `appendOverlay`：向集合追加一只浮层（异步加载帧、分配唯一 ID、计算错开坐标）；
 *  - `removeOverlay`：按 `instanceId` 仅移除该浮层；
 *  - `collapseAll`：清空全部浮层；
 *  - `excludePetIds`：由当前集合推导「已上屏宠物 id」，供 PetPicker 排除；
 *  - `restoreLayout`：启动期从 localStorage 静默恢复记忆位置（校验已删 petId）；
 *  - `persistPos`：拖拽结束落盘当前实际坐标（纯 mouseup 写，零 debounce）。
 *
 * 设计要点（增量）：拖拽坐标 `pos` 由 `PetOverlay` 本地持有，本 Hook 内部用
 * `posMapRef`（instanceId → 实际 pos 快照）维护落盘所需的「最新坐标」，避免污染
 * `OverlayInstance` 契约。所有落盘点（append / remove / collapse / persistPos）均
 * 立即写 localStorage，保证「集合变更即时落盘」；拖拽仅在 mouseup 写一次。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OverlayInstance, Pos } from '../types';
import { genInstanceId, computeInitialPos } from '../utils/overlay';
import { loadLayout, saveLayout } from '../utils/overlayLayout';
import { db } from '../storage/db';
import type { UsePetsResult } from './usePets';

/** useOverlays 对外暴露的 API。 */
export interface UseOverlaysResult {
  /** 当前所有浮层实例（渲染依据）。 */
  overlays: OverlayInstance[];
  /** 已上屏宠物 id 列表（含重复，供选择器排除）。 */
  excludePetIds: string[];
  /**
   * 追加一只浮层（异步加载帧）。
   * @param petId 宠物 id
   * @param pos 记忆坐标（恢复时传入），缺省用 computeInitialPos 错开
   * @param instanceId 记忆实例 ID（恢复时传入），与现有集合冲突则重新生成
   */
  appendOverlay: (petId: string, pos?: Pos, instanceId?: string) => Promise<void>;
  /** 仅移除指定实例。 */
  removeOverlay: (instanceId: string) => void;
  /** 清空全部浮层。 */
  collapseAll: () => void;
  /** 启动静默恢复（校验已删 petId，逐条 appendOverlay 带记忆 pos）；返回已恢复条目数。 */
  restoreLayout: (pets: UsePetsResult) => Promise<number>;
  /** 拖拽落盘入口：更新实际坐标快照并立即写库。 */
  persistPos: (instanceId: string, pos: Pos) => void;
}

/**
 * 管理多浮层集合 + 位置记忆。
 * @param pets 由 `usePets()` 提供，用于查元数据与加载帧
 */
export function useOverlays(pets: UsePetsResult): UseOverlaysResult {
  const [overlays, setOverlays] = useState<OverlayInstance[]>([]);
  /** 实际坐标快照：instanceId → 最新 pos（落盘用，零污染 OverlayInstance 契约）。 */
  const posMapRef = useRef<Map<string, Pos>>(new Map());
  /** 与 `overlays` 同步的最新引用，供 `persistPos`（事件回调）读取最新集合。 */
  const overlaysRef = useRef<OverlayInstance[]>([]);
  useEffect(() => {
    overlaysRef.current = overlays;
  }, [overlays]);

  // ---- 跨窗口同步已由主进程 sync-overlays IPC 接管，这里仅保留面板本地状态 ----
  const petsRef = useRef(pets);
  useEffect(() => { petsRef.current = pets; }, [pets]);

  /**
   * 从给定浮层集合推导布局并落盘。
   * pos 优先取 `posMapRef` 中的最新实际坐标，缺省回退 `initialPos`。
   */
  const persistFrom = useCallback((list: OverlayInstance[]): void => {
    const items = list.map((o) => ({
      v: 1 as const,
      instanceId: o.instanceId,
      petId: o.petId,
      pos: posMapRef.current.get(o.instanceId) ?? o.initialPos,
    }));
    saveLayout(items);
  }, []);

  /**
   * 追加一只浮层。
   * - `pos`：记忆坐标（恢复时传入），缺省用 `computeInitialPos` 错开；
   * - `instanceId`：记忆实例 ID（恢复时传入），若与现有集合冲突则重新生成；
   * - 落盘点：append 后即时写（保持幂等）。
   */
  const appendOverlay = useCallback(
    async (petId: string, pos?: Pos, instanceId?: string): Promise<void> => {
      const meta = pets.pets.find((p) => p.id === petId);
      console.log('[useOverlays] appendOverlay', { petId, foundMeta: !!meta, petsCount: pets.pets.length });
      if (!meta) return;
      // 强制从 db 读取最新帧，避免 pets 列表未刷新导致拿到旧缓存。
      const frames = await db.loadFrames(petId);
      console.log('[useOverlays] loadFrames done', { petId, frameStates: frames ? Array.from(frames.keys()) : null });
      if (!frames) return;
      setOverlays((prev) => {
        const index = prev.length;
        const initialPos: Pos = pos ?? computeInitialPos(index);
        const id =
          instanceId && !prev.some((o) => o.instanceId === instanceId)
            ? instanceId
            : genInstanceId();
        const instance: OverlayInstance = {
          instanceId: id,
          petId,
          meta,
          frames,
          initialPos,
        };
        // 记录实际坐标快照（记忆坐标或初始坐标）
        posMapRef.current.set(id, initialPos);
        const next = [...prev, instance];
        // 落盘点：append 后即时写
        persistFrom(next);
        return next;
      });
    },
    [pets, persistFrom],
  );

  /** 仅移除指定 instanceId 的浮层，不影响其他实例；落盘点：剔除后即时写。 */
  const removeOverlay = useCallback(
    (instanceId: string): void => {
      setOverlays((prev) => {
        const next = prev.filter((o) => o.instanceId !== instanceId);
        posMapRef.current.delete(instanceId);
        // 落盘点：remove 后即时写
        persistFrom(next);
        return next;
      });
    },
    [persistFrom],
  );

  /** 清空全部浮层（落盘点：写空集合，持久布局置空，重开为空）。 */
  const collapseAll = useCallback((): void => {
    setOverlays((prev) => {
      for (const o of prev) posMapRef.current.delete(o.instanceId);
      const next: OverlayInstance[] = [];
      // 落盘点：collapse 后写空
      persistFrom(next);
      return next;
    });
  }, [persistFrom]);

  /**
   * 启动静默恢复：读 localStorage，逐条校验 petId 是否仍存在，
   * 存在则 appendOverlay（带记忆 pos、对齐 instanceId），已删则跳过；空布局 no-op。
   *
   * 校验顺序：优先同步校验内存列表 `pets.pets`（已 refresh），
   * 必要时 `db.getPet` 兜底，均不存在则视为已删并跳过（不报错）。
   */
  const restoreLayout = useCallback(
    async (inputPets: UsePetsResult): Promise<number> => {
      const layout = loadLayout();
      if (!layout.items || layout.items.length === 0) return 0; // 空布局 no-op
      for (const item of layout.items) {
        // 优先同步校验内存列表，必要时 db.getPet 兜底
        const existsInList = inputPets.pets.some((p) => p.id === item.petId);
        let exists = existsInList;
        if (!exists) {
          try {
            const found = await db.getPet(item.petId);
            exists = !!found;
          } catch {
            exists = false;
          }
        }
        if (!exists) continue; // 已删则跳过，不报错
        await appendOverlay(item.petId, item.pos, item.instanceId);
      }
      return layout.items.length;
    },
    [appendOverlay],
  );

  /**
   * 拖拽落盘入口：更新实际坐标快照并立即写库。
   * 纯 mouseup 调用，零 debounce；不回写 initialPos。
   */
  const persistPos = useCallback(
    (instanceId: string, pos: Pos): void => {
      posMapRef.current.set(instanceId, pos);
      persistFrom(overlaysRef.current);
    },
    [persistFrom],
  );

  // 说明：多宠物窗口架构下，跨窗口同步统一由主进程 sync-overlays IPC 负责
  // （面板为唯一真相源），不再使用 BroadcastChannel / resyncFromStorage，
  // 避免宠物子窗把自身单只布局写回共享 localStorage 覆盖面板多宠物布局。

  /** 已上屏宠物 id 列表（供 PetPicker 排除）。 */
  const excludePetIds = useMemo(() => overlays.map((o) => o.petId), [overlays]);

  return {
    overlays,
    excludePetIds,
    appendOverlay,
    removeOverlay,
    collapseAll,
    restoreLayout,
    persistPos,
  };
}
