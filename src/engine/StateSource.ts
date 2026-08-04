/**
 * 状态源接口 + 注册表（registerStateSource）。
 *
 * 引擎（PetEngine）只依赖 `StateSource` 接口，不关心具体实现。
 * v1 内置 ManualStateSource / AutoDemoStateSource，经本注册表注入，
 * 新增状态源（如未来真实的 AI 状态源）无需改动引擎核心。
 */
import type { PetState } from '../constants/pet';
import type { StateSource } from '../types';

export type { StateSource };

/** 状态源注册表：管理一组可插拔状态源。 */
export class StateSourceRegistry {
  private sources = new Map<string, StateSource>();

  /** 注册一个状态源。 */
  register(type: string, source: StateSource): void {
    this.sources.set(type, source);
  }

  /** 注销一个状态源。 */
  unregister(type: string): void {
    this.sources.delete(type);
  }

  /** 按类型获取状态源。 */
  get(type: string): StateSource | undefined {
    return this.sources.get(type);
  }

  /** 列出已注册类型。 */
  list(): string[] {
    return Array.from(this.sources.keys());
  }
}

/** 全局注册表单例。 */
export const stateSourceRegistry = new StateSourceRegistry();

/**
 * 可插拔入口：注册一个状态源供引擎消费。
 * @param type 状态源类型（见 STATE_SOURCE_MANUAL / STATE_SOURCE_AUTODEMO）
 * @param source 实现 StateSource 的实例
 */
export function registerStateSource(type: string, source: StateSource): void {
  stateSourceRegistry.register(type, source);
}

/** 仅用于类型推导：确保 PetState 被引用（避免 unused 告警）。 */
export type _StateRef = PetState;
