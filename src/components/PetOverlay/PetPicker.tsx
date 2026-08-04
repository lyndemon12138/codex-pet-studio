/**
 * PetPicker —— 轻量宠物选择器（v1.3「再放一只」入口）。
 *
 * 受控弹层：由 `App` 统一渲染与管控，保证「排除已上屏」逻辑单一来源。
 * 复用 `ImportPreviewModal` 同款居中风格（fixed inset-0 + bg-black/60 + 居中卡片）。
 *
 * 契约：
 *  - `pets`：全部宠物（`usePets().pets`）；
 *  - `excludePetIds`：已上屏宠物 id（由 App/useOverlays 推导）；
 *  - `onPick(petId)`：点选某宠物，追加一只浮层；
 *  - `onClose()`：取消，关闭弹层。
 */
import type { PetMeta } from '../../types';

interface PetPickerProps {
  /** 全部宠物列表。 */
  pets: PetMeta[];
  /** 已上屏宠物 id（将被排除，不可重复上屏）。 */
  excludePetIds: string[];
  /** 点选某宠物时回调，追加一只浮层。 */
  onPick: (petId: string) => void;
  /** 取消 / 关闭弹层。 */
  onClose: () => void;
}

export function PetPicker({ pets, excludePetIds, onPick, onClose }: PetPickerProps) {
  const excludeSet = new Set(excludePetIds);
  const available = pets.filter((p) => !excludeSet.has(p.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="w-[420px] max-h-[80vh] overflow-y-auto bg-panel border border-gray-700 rounded-xl p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-semibold mb-1">再放一只 · 选择宠物</h3>
        <p className="text-sm text-gray-300 mb-3">
          已上屏的宠物不会出现在列表中。点选即可在桌面追加一只。
        </p>

        {available.length === 0 ? (
          <p className="text-sm text-gray-400">
            没有可添加的宠物（全部已在桌面上，或尚未创建宠物）。
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {available.map((p) => (
              <li key={p.id}>
                <button
                  className="w-full text-left px-3 py-2 rounded bg-panelLight hover:bg-gray-700"
                  onClick={() => onPick(p.id)}
                >
                  🐾 {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex justify-end mt-4">
          <button
            className="px-3 py-1.5 rounded text-sm bg-panelLight hover:bg-gray-700"
            onClick={onClose}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
