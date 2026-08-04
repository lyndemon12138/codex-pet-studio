/**
 * sheetLayout —— 布局单一真相源（v1.2 动态行跨度）。
 *
 * 所有布局数学收敛于本模块；spriteComposer（写）与 renderer / buildPetConfig（读）
 * 共用 computeStateLayout 的结果，确保「拼合坐标」与「渲染坐标」永不脱节。
 *
 * 关键不变量（共享知识 #2 / #3 / #5）：
 *   spanRows(n)   = n <= 0 ? 1 : ceil(min(n, MAX_FRAMES_PER_STATE) / COLS)
 *   startRow[i]   = Σ_{j<i} spanRows(frameCount[j])
 *   totalRows     = Σ_i spanRows(frameCount[i])
 *   row           = startRow + floor(frameIndex / COLS)
 *   col           = frameIndex % COLS
 *   startRowOf    = mapping.startRow ?? mapping.row ?? index   （v1.1 零迁移回填）
 */
import { COLS, MAX_FRAMES_PER_STATE, STATE_ORDER } from '../constants/pet';
import type { PetState, StateMapping, PetConfig } from '../types';

/** 单态布局条目（computeStateLayout 产出，renderer / buildPetConfig 共用）。 */
export interface StateLayoutEntry {
  startRow: number;
  frameCount: number;
}

/** 每态布局（StateLayout 子集，纯数据）。 */
export type StateLayout = Record<PetState, StateLayoutEntry>;

/**
 * P1-02：超大精灵图预警阈值（行）。
 * 约对应 Safari 16.7M 像素上限（36 行 × 208px ≈ 7488px → 1536 × 7488 ≈ 11.5M px²）。
 * 超过该阈值时 compose 阶段 console.warn，面板 / 导出处在 UI 给出可见提示。
 */
export const TOTAL_ROWS_WARN = 36;

/**
 * 单态行跨度：该态在精灵图占用的行数。
 * - 0 帧态仍占 1 行（空态兜底，与 v1.1 一致）；
 * - 帧数夹到 [0, MAX_FRAMES_PER_STATE]，故最高 8 行（64 帧）。
 */
export function spanRows(n: number): number {
  const clamped = Math.min(Math.max(0, Math.floor(n)), MAX_FRAMES_PER_STATE);
  if (clamped <= 0) return 1;
  return Math.ceil(clamped / COLS);
}

/**
 * 由每态原始帧数组计算布局（单一真相源）。
 * @param perStateFrames 每态帧数组（仅需 .length；Frame[] / 任意 ArrayLike 均可）
 * @returns 每态 { startRow, frameCount } 与精灵图总行数 totalRows
 */
export function computeStateLayout(
  perStateFrames: ReadonlyMap<PetState, ReadonlyArray<unknown>>,
): { layout: StateLayout; totalRows: number } {
  const layout = {} as StateLayout;
  let cursor = 0;
  for (const state of STATE_ORDER) {
    const frames = perStateFrames.get(state) ?? [];
    const frameCount = Math.min(frames.length, MAX_FRAMES_PER_STATE);
    layout[state] = { startRow: cursor, frameCount };
    cursor += spanRows(frameCount);
  }
  return { layout, totalRows: cursor };
}

/**
 * 取某状态的起始行（含 v1.1 回填）。
 * 规则（共享知识 #5）：startRow ?? row ?? index
 *  - v1.2 写入的 pet.json 直接读 startRow；
 *  - v1.1 的 pet.json（只有 row）按 row 回填 → 零迁移、逐像素一致；
 *  - 极端缺字段时按状态序号 index 兜底。
 */
export function startRowOf(mapping: StateMapping, index: number): number {
  if (typeof mapping.startRow === 'number' && isFinite(mapping.startRow)) {
    return mapping.startRow;
  }
  if (typeof mapping.row === 'number' && isFinite(mapping.row)) {
    return mapping.row;
  }
  return index;
}

/**
 * 防御性回填 pet.json：为每态补全 startRow（v1.1 数据按 row / index 回填），
 * 不改变 frameCount / fps 等业务值。StateMapping 缺失时按空态兜底。
 */
export function normalizePetConfig(config: PetConfig): PetConfig {
  if (!config || !config.states) return config;
  const states = {} as Record<PetState, StateMapping>;
  STATE_ORDER.forEach((state, index) => {
    const m = config.states[state];
    if (!m) {
      states[state] = {
        startRow: index,
        frameCount: 0,
        fps: config.defaultFps,
      };
      return;
    }
    states[state] = {
      ...m,
      startRow: startRowOf(m, index),
    };
  });
  return { ...config, states };
}
