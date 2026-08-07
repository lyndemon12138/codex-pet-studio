/**
 * ContextMenu —— 桌宠浮层右键菜单。
 * 列出 9 态切换、自动演示开关、鼠标互动开关、打开管理面板、退出。
 */
import { STATE_LABELS, STATE_ORDER } from '../../constants/pet';
import type { PetState } from '../../constants/pet';

interface ContextMenuProps {
  x: number;
  y: number;
  current: PetState;
  autodemo: boolean;
  mouse: boolean;
  onSelect: (s: PetState) => void;
  onToggleAutodemo: () => void;
  onToggleMouse: () => void;
  onQuit: () => void;
  /** 仅桌面端（Electron 宠物窗）提供：打开独立管理面板窗 */
  onOpenStudio?: () => void;
}

export function ContextMenu({
  x,
  y,
  current,
  autodemo,
  mouse,
  onSelect,
  onToggleAutodemo,
  onToggleMouse,
  onQuit,
  onOpenStudio,
}: ContextMenuProps) {
  return (
    <div
      className="pet-context-menu"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
    >
      {STATE_ORDER.map((s) => (
        <button
          key={s}
          className={s === current ? 'font-semibold' : ''}
          onClick={() => onSelect(s)}
        >
          {STATE_LABELS[s]}
          {s === current ? '  ●' : ''}
        </button>
      ))}
      <div className="menu-divider" />
      <button onClick={onToggleMouse}>
        {mouse ? '■ 停止鼠标互动' : '🖱 鼠标互动'}
      </button>
      <button onClick={onToggleAutodemo}>
        {autodemo ? '■ 停止自动演示' : '▶ 自动演示'}
      </button>
      <div className="menu-divider" />
      {onOpenStudio && (
        <button onClick={onOpenStudio}>⚙ 打开管理面板</button>
      )}
      <div className="menu-divider" />
      <button onClick={onQuit}>⏏ 退出</button>
    </div>
  );
}
