/**
 * ExportPanel —— 右侧属性 / 导出区。
 * 帧率设置、导出 pet.json / spritesheet / ZIP 宠物包。
 *
 * v1.2 变更（T07 / P1-02②）：
 *  - 新增「Codex 兼容」开关：勾选后超 8 帧状态在导出时降采样回 8 帧（保证外部 Codex Pet 可加载）。
 *  - 导出后由父组件传入 info 提示（如「已降采样」或大精灵图性能预警）。
 */
import { useState } from 'react';
import type { PetMeta } from '../../types';
import type { ExportOptions } from '../../export/exporter';

interface ExportPanelProps {
  meta: PetMeta;
  onFpsChange: (fps: number) => void;
  onExportJson: (opts: ExportOptions) => void;
  onExportSheet: (opts: ExportOptions) => void;
  onExportZip: (opts: ExportOptions) => void;
  /** 导出后提示（如「已降采样」/ 大精灵图预警）。 */
  info?: string | null;
  /** 点击跳转到宠物市场（社区获取更多宠物包）。 */
  onOpenMarket?: () => void;
}

export function ExportPanel({
  meta,
  onFpsChange,
  onExportJson,
  onExportSheet,
  onExportZip,
  info,
  onOpenMarket,
}: ExportPanelProps) {
  const [codexCompat, setCodexCompat] = useState(false);

  return (
    <aside className="w-64 shrink-0 border-l border-gray-700 p-3 flex flex-col gap-3 overflow-y-auto">
      <h2 className="text-sm font-semibold text-gray-300">属性 / 导出</h2>

      <div>
        <label className="text-xs text-gray-400">当前宠物</label>
        <div className="text-sm font-medium truncate">{meta.name}</div>
      </div>

      <div>
        <label className="text-xs text-gray-400">默认帧率 (fps)</label>
        <input
          type="number"
          min={1}
          max={60}
          value={meta.defaultFps}
          onChange={(e) => onFpsChange(Number(e.target.value) || 1)}
          className="w-full mt-1 bg-panelLight rounded px-2 py-1 text-white"
        />
      </div>

      <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
        <input
          type="checkbox"
          checked={codexCompat}
          onChange={(e) => setCodexCompat(e.target.checked)}
        />
        Codex 兼容（超 8 帧降采样到 8）
      </label>

      <div className="flex flex-col gap-2 mt-2">
        <button
          className="px-3 py-2 bg-panelLight hover:bg-gray-700 rounded text-sm"
          onClick={() => onExportJson({ codexCompat })}
        >
          导出 pet.json
        </button>
        <button
          className="px-3 py-2 bg-panelLight hover:bg-gray-700 rounded text-sm"
          onClick={() => onExportSheet({ codexCompat })}
        >
          导出 spritesheet
        </button>
        <button
          className="px-3 py-2 bg-accent text-white rounded text-sm font-medium hover:bg-accent/80"
          onClick={() => onExportZip({ codexCompat })}
        >
          导出 ZIP 宠物包
        </button>
      </div>

      {info && (
        <p className="text-[11px] text-yellow-400 leading-relaxed border border-yellow-700/50 bg-yellow-900/20 rounded px-2 py-1">
          {info}
        </p>
      )}

      {onOpenMarket && (
        <button
          className="px-3 py-2 bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white rounded text-sm font-medium hover:opacity-90 flex items-center justify-center gap-1"
          onClick={onOpenMarket}
          title="在浏览器中打开 petdex.dev 宠物社区，下载更多宠物包后导入本应用"
        >
          去宠物市场逛逛 →
        </button>
      )}

      <p className="text-[11px] text-gray-500 leading-relaxed mt-auto">
        zip 结构：
        <br />
        {`pets/{pet-id}/pet.json`}
        <br />
        {`pets/{pet-id}/spritesheet.webp`}
      </p>
    </aside>
  );
}
