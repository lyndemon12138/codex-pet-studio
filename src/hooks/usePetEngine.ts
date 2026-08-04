/**
 * usePetEngine —— 将 PetEngine 绑定到 canvas ref 并加载状态源的 Hook。
 * 浮层（PetOverlay）与预览组件通过它驱动动画。
 */
import { useCallback, useRef } from 'react';
import { PetEngine } from '../engine/PetEngine';
import type { PetConfig, StateSource } from '../types';
import { blobToImage } from '../utils/canvas';
import { normalizePetConfig } from '../assets/sheetLayout';

export function usePetEngine() {
  const engineRef = useRef<PetEngine | null>(null);

  /**
   * 启动引擎：加载精灵图 → 绑定状态源 → 开始循环。
   * @param canvas 目标画布
   * @param config 宠物配置
   * @param sheetBlob 精灵图 Blob（webp/png）
   * @param source 状态源
   */
  const start = useCallback(
    async (
      canvas: HTMLCanvasElement,
      config: PetConfig,
      sheetBlob: Blob,
      source: StateSource,
    ): Promise<void> => {
      const img = await blobToImage(sheetBlob);
      const engine = new PetEngine(canvas);
      // 防御性回填 startRow（v1.1 数据按 row/index 回填，零迁移）。
      engine.load(normalizePetConfig(config), img);
      engine.setStateSource(source);
      engine.start();
      engineRef.current = engine;
    },
    [],
  );

  /** 停止并释放引擎。 */
  const stop = useCallback((): void => {
    engineRef.current?.stop();
    engineRef.current = null;
  }, []);

  return { start, stop, engineRef };
}
