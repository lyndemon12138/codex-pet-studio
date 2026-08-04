/**
 * PetList —— 左侧宠物列表：选中 / 新增 / 删除（CRUD）。
 */
import type { PetMeta } from '../../types';

interface PetListProps {
  pets: PetMeta[];
  activePetId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
}

export function PetList({
  pets,
  activePetId,
  onSelect,
  onAdd,
  onDelete,
}: PetListProps) {
  return (
    <aside className="w-56 shrink-0 border-r border-gray-700 p-3 flex flex-col gap-2 overflow-y-auto">
      <h2 className="text-sm font-semibold text-gray-300 mb-1">宠物列表</h2>
      {pets.length === 0 && (
        <p className="text-xs text-gray-500">暂无宠物，点击下方新建。</p>
      )}
      {pets.map((p) => (
        <div
          key={p.id}
          className={`flex items-center justify-between px-2 py-2 rounded cursor-pointer ${
            p.id === activePetId
              ? 'bg-accent/30 border border-accent'
              : 'bg-panelLight hover:bg-gray-700'
          }`}
          onClick={() => onSelect(p.id)}
        >
          <span className="flex items-center gap-2 text-sm truncate">
            <span>🐾</span>
            <span className="truncate">{p.name}</span>
          </span>
          <button
            className="text-gray-400 hover:text-red-400 text-base leading-none px-1"
            title="删除"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(p.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="mt-2 px-3 py-1.5 bg-accent text-white rounded text-sm hover:bg-accent/80"
        onClick={onAdd}
      >
        + 新建宠物
      </button>
    </aside>
  );
}
