/**
 * Toast —— 自研极简应用内提示组件（v1.3 增量：替换 3 处 window.alert）。
 *
 * 设计约束（来自架构设计）：
 *  - 零依赖：原生 React Context + Provider + useToast hook；
 *  - 两态：success（绿 bg-green-600）/ error（红 bg-red-600），白色文字；
 *  - 右上角 fixed（top-4 right-4），层级 z-40（高于面板、低于 ImportPreviewModal 的 z-50）；
 *  - 不进入 `pet-overlay-root`（该 root 有点击穿透 / 置顶），容器 pointer-events-none
 *    避免遮挡下层点击 / 拖拽；
 *  - 3s 自动消失（常量 TOAST_DURATION_MS），可手动关闭（× 按钮）。
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/** 自动消失时长（毫秒）。 */
export const TOAST_DURATION_MS = 3000;

/** Toast 类型。 */
type ToastType = 'success' | 'error';

/** 单条 Toast 数据。 */
interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

/** 对外暴露的 Toast API。 */
export interface ToastApi {
  /** 成功提示（绿）。 */
  success: (msg: string) => void;
  /** 错误提示（红）。 */
  error: (msg: string) => void;
}

interface ToastContextValue {
  toast: ToastApi;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** 生成 Toast 唯一 id（原生 crypto.randomUUID，缺失则回退）。 */
function genToastId(): string {
  const c: Crypto | undefined =
    typeof crypto !== 'undefined' ? (crypto as unknown as Crypto) : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * 单条 Toast 卡片：自带 3s 自动消失定时器（卸载时清理）。
 */
function ToastCard({
  item,
  onClose,
}: {
  item: ToastItem;
  onClose: (id: string) => void;
}) {
  useEffect(() => {
    const t = setTimeout(() => onClose(item.id), TOAST_DURATION_MS);
    return () => clearTimeout(t);
  }, [item.id, onClose]);

  const bg = item.type === 'success' ? 'bg-green-600' : 'bg-red-600';
  return (
    <div
      className={`${bg} text-white px-4 py-2 rounded shadow-lg flex items-center gap-3 min-w-[200px] max-w-[320px]`}
      role="status"
    >
      <span className="flex-1 text-sm break-words">{item.message}</span>
      <button
        type="button"
        aria-label="关闭"
        className="text-white/80 hover:text-white text-lg leading-none shrink-0"
        onClick={() => onClose(item.id)}
      >
        ×
      </button>
    </div>
  );
}

/**
 * Toast 提供者：包裹 App 子树，暴露 `useToast()`。
 * 渲染视口固定于右上角，容器 pointer-events-none 避免遮挡下层交互。
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((type: ToastType, message: string) => {
    const id = genToastId();
    setItems((prev) => [...prev, { id, type, message }]);
  }, []);

  const toast = useMemo<ToastApi>(
    () => ({
      success: (msg: string) => push('success', msg),
      error: (msg: string) => push('error', msg),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed top-4 right-4 z-40 flex flex-col gap-2 pointer-events-none">
        {items.map((it) => (
          <div key={it.id} className="pointer-events-auto">
            <ToastCard item={it} onClose={remove} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/**
 * 获取 Toast API。必须在 `<ToastProvider>` 内使用。
 * @throws 若不在 Provider 内
 */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast 必须在 <ToastProvider> 内使用');
  }
  return ctx.toast;
}
