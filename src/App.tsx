/**
 * App —— 根组件：组装「管理面板」与「桌宠浮层」视图。
 * 布局：顶部动作栏 + 左侧宠物列表 + 中间 9 态编辑区 + 右侧属性/导出区。
 *
 * v1.3「桌面多宠物同屏」：单例 `overlay` 升级为集合 `overlays`，
 * 由 `useOverlays` 统一管理增删/清空/已上屏推导；并新增「收起全部桌宠」
 * 与「再放一只」选择器（PetPicker）。
 */
import { useCallback, useState, useEffect, useRef, type DragEvent, Component, type ReactNode } from 'react';
import { usePets } from './hooks/usePets';
import { useOverlays } from './hooks/useOverlays';
import { PetList } from './components/Panel/PetList';
import { StateEditor } from './components/Panel/StateEditor';
import { ExportPanel } from './components/Panel/ExportPanel';
import { PetOverlay } from './components/PetOverlay/PetOverlay';
import { PetPicker } from './components/PetOverlay/PetPicker';
import { OnboardingModal } from './components/Onboarding/OnboardingModal';
import { hasOnboarded, markOnboarded } from './utils/onboarding';
import { revokeAll } from './utils/objectUrlCache';
import type { Frame, PetConfig, PetMeta, PetState, OverlayInstance } from './types';
import {
  buildPetJsonBlob,
  buildSpriteSheet,
  downloadBlob,
  exportZip,
  downsampleForCodex,
  type ExportOptions,
} from './export/exporter';
import { computeStateLayout, TOTAL_ROWS_WARN } from './assets/sheetLayout';
import { STATE_LABELS, STATE_ORDER } from './constants/pet';
import {
  importPetZipDetailed,
  saveImportedPet,
  type ImportedPet,
  ImportError,
} from './assets/petImporter';
import { ToastProvider, useToast } from './components/Toast';
import { WebBridge, ElectronBridge } from './platform/bridge';
import { db } from './storage/db';
import { invalidatePet } from './utils/objectUrlCache';

// 平台桥接：Electron 下可通过它主动显示/置顶宠物窗
const bridge =
  typeof window !== 'undefined' && (window as any).electron
    ? new ElectronBridge()
    : new WebBridge();

// 是否运行在 Electron（面板窗与宠物窗均为独立渲染进程，localStorage 不共享）。
// 用于决定「应用到桌宠」走 IPC 直连（Electron）还是本地 appendOverlay（Web）。
const isElectron =
  typeof window !== 'undefined' && !!(window as any).electron;

/**
 * 桌面宠物子窗内容：纯渲染当前 URL（?instanceId&petId）指定的单只宠物。
 * 关键约束：只读共享 IndexedDB，绝不调用 useOverlays / 不写 localStorage /
 * 不触发 BroadcastChannel，避免把自身单只布局覆盖面板的多宠物布局。
 */
function PetWindowContent() {
  const [instance, setInstance] = useState<OverlayInstance | null>(null);

  // 透明窗体样式
  useEffect(() => {
    document.body.classList.add('pet-mode');
    return () => document.body.classList.remove('pet-mode');
  }, []);

  // 按 URL 参数加载该宠物（meta + frames 均来自共享 IndexedDB，跨窗口安全）
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const instanceId = params.get('instanceId');
    const petId = params.get('petId');
    if (!instanceId || !petId) return;
    let cancelled = false;
    (async () => {
      const meta = await db.getPet(petId);
      const frames = await db.loadFrames(petId);
      if (cancelled || !meta || !frames) return;
      setInstance({ instanceId, petId, meta, frames, initialPos: { x: 0, y: 0 } });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!instance) return null;
  return <PetOverlay instance={instance} onClose={(id) => bridge.closePetWindow(id)} />;
}

function App() {
  const pets = usePets();
  // ---- v1.3：多浮层集合状态（单一真相源）----
  const {
    overlays,
    excludePetIds,
    appendOverlay,
    removeOverlay,
    collapseAll,
    restoreLayout,
    persistPos,
  } = useOverlays(pets);
  // 是否运行在 Electron 宠物窗（?mode=pet）
  const isPetMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'pet';
  // 宠物子窗由下方 PetWindowContent 纯渲染（仅从共享 IndexedDB 读、只渲染自身），
  // 不再在此处挂载浮层，避免子窗把自身单只布局写回共享 localStorage 覆盖面板多宠物布局。
  // 应用内 Toast（替换 3 处 window.alert）
  const toast = useToast();

  // 启动静默恢复：pets.ready 后读取 localStorage 记忆布局，逐条恢复（带记忆 pos）。
  // 用 ref 守卫确保仅恢复一次（兼容 StrictMode 双调用：同一 fiber，ref 保留）。
  // 若本地没有任何桌宠记忆，则自动把默认（当前）宠物挂到桌面，满足「打开即见 Shinchan」。
  const restoredRef = useRef(false);
  useEffect(() => {
    if (isPetMode) return; // 子窗只挂载自己那只，不恢复全部
    if (pets.ready && !restoredRef.current) {
      restoredRef.current = true;
      void (async () => {
        const restored = await restoreLayout(pets);
        if (restored === 0) {
          const id = pets.activePetId;
          if (id) await appendOverlay(id);
        }
      })();
    }
  }, [pets.ready, restoreLayout, pets.activePetId, appendOverlay, isPetMode]);

  // v1.4：首次引导浮层（一次性检测，pets.ready 后才判定，避免阻断主面板生命周期）。
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const onboardingCheckedRef = useRef(false);
  useEffect(() => {
    if (pets.ready && !onboardingCheckedRef.current) {
      onboardingCheckedRef.current = true;
      if (!hasOnboarded()) setShowOnboarding(true);
    }
  }, [pets.ready]);

  // v1.4：页面卸载时回收全部帧 object URL（缓存生命周期收口）。
  useEffect(() => {
    const onUnload = () => revokeAll();
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  // 宠物窗模式：body 透明，露出桌面背景（由 PetWindowContent 内部处理）
  // 面板窗 → 主进程：同步桌宠浮层集合（每只宠物一个独立窗口，面板为唯一真相源）。
  // overlays 的增删（新增/再放一只/应用到桌宠/收起全部/删除宠物）都会触发本 effect，
  // 主进程据此为每个 instanceId 开/关独立窗口。子窗不执行（避免重复同步）。
  useEffect(() => {
    if (!isElectron || isPetMode) return;
    const layout = overlays.map((o) => ({ instanceId: o.instanceId, petId: o.petId }));
    bridge.syncOverlays(layout);
  }, [overlays, isElectron, isPetMode]);

  // 面板窗：监听主进程通知（子窗关闭 / 收起全部），同步本地浮层集合。
  useEffect(() => {
    if (!isElectron || isPetMode) return;
    const electron = (window as any).electron;
    if (!electron?.onOverlayRemoved) return;
    const remover1 = electron.onOverlayRemoved((instanceId: string) =>
      removeOverlay(instanceId),
    );
    const remover2 = electron.onOverlaysCleared
      ? electron.onOverlaysCleared(() => collapseAll())
      : undefined;
    return () => {
      if (typeof remover1 === 'function') remover1();
      if (typeof remover2 === 'function') remover2();
    };
  }, [isElectron, isPetMode, removeOverlay, collapseAll]);

  // 当宠物从左侧列表删除时，自动清理所有已上屏的该宠物浮层（面板窗 + 宠物窗同步）。
  useEffect(() => {
    overlays.forEach((o) => {
      if (!pets.pets.some((p) => p.id === o.petId)) {
        removeOverlay(o.instanceId);
      }
    });
  }, [overlays, pets.pets, removeOverlay]);

  /** 关闭引导浮层：标记已引导并隐藏（重看入口仅 setShowOnboarding(true)，不写 key）。 */
  const handleCloseOnboarding = useCallback(() => {
    markOnboarded();
    setShowOnboarding(false);
  }, []);

  const [pickerOpen, setPickerOpen] = useState<boolean>(false);

  const openPicker = useCallback(() => setPickerOpen(true), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);

  // v1.4：Electron 中 window.prompt 被禁用，新增宠物改为内联输入框。
  const [isAddingPet, setIsAddingPet] = useState<boolean>(false);
  const [newPetName, setNewPetName] = useState<string>('');
  const handleAdd = useCallback(() => {
    setNewPetName('我的宠物');
    setIsAddingPet(true);
  }, []);
  const handleConfirmAdd = useCallback(async () => {
    const name = newPetName.trim();
    if (!name) return;
    await pets.addPet(name);
    setIsAddingPet(false);
    setNewPetName('');
  }, [newPetName, pets]);
  const handleCancelAdd = useCallback(() => {
    setIsAddingPet(false);
    setNewPetName('');
  }, []);

  const [exportInfo, setExportInfo] = useState<string | null>(null);
  /** P1：导入预览（宠物名 + 每态帧数），确认后再写入。 */
  const [importPreview, setImportPreview] = useState<ImportedPet | null>(null);
  const [importBusy, setImportBusy] = useState<boolean>(false);

  /**
   * 「▶ 全局预览」行为（UNCLEAR-1 决策）：
   *  - 若当前 active 宠物已上屏 → 改为打开选择器（PetPicker），避免意外重复；
   *  - 否则直接追加该 active 浮层。
   */
  const handleGlobalPreview = useCallback(() => {
    const id = pets.activePetId;
    if (!id) return;
    // 统一走 appendOverlay：加入浮层集合后由 sync-overlays 触发主进程开独立窗口
    if (excludePetIds.includes(id)) {
      openPicker();
    } else {
      void appendOverlay(id);
    }
  }, [pets.activePetId, excludePetIds, openPicker, appendOverlay]);

  /**
   * 导出后推导用户可见提示：
   *  - Codex 兼容且发生降采样 → "已降采样"；
   *  - 非兼容但总行数超过 Safari 安全阈值 → 大精灵图性能预警（P1-02②）。
   */
  const deriveExportInfo = useCallback(
    (frames: Map<PetState, Frame[]>, opts: ExportOptions): string | null => {
      const { totalRows } = computeStateLayout(frames);
      if (opts.codexCompat) {
        const { changed } = downsampleForCodex(frames);
        return changed
          ? '已对超过 8 帧的状态降采样到 8 帧，以兼容 Codex 格式。'
          : null;
      }
      if (totalRows > TOTAL_ROWS_WARN) {
        return `注意：精灵图共 ${totalRows} 行，可能超过部分浏览器（如 Safari）渲染上限，导出 / 合成可能较慢。`;
      }
      return null;
    },
    [],
  );

  // ---- 导入宠物包（P0 主流程 + P1 预览）----
  const handleImportZip = useCallback(
    async (file: File) => {
      setImportBusy(true);
      try {
        const imported = await importPetZipDetailed(file);
        setImportPreview(imported);
      } catch (e) {
        const msg =
          e instanceof ImportError
            ? e.message
            : '宠物包导入失败，请确认文件格式是否正确';
        toast.error(msg);
      } finally {
        setImportBusy(false);
      }
    },
    [],
  );

  const confirmImport = useCallback(async () => {
    if (!importPreview) return;
    setImportBusy(true);
    try {
      const petId = await saveImportedPet(
        importPreview.config,
        importPreview.frames,
        importPreview.lookFrames,
      );
      // 先设置 active，再 refresh，避免 refresh 时读到旧的 active 导致界面抖动回旧宠物。
      db.setActivePet(petId);
      invalidatePet(petId);
      // Electron 跨窗口共享 IndexedDB，事务刚提交时另一窗口可能未立即可见；短暂等待兜底。
      await new Promise((r) => setTimeout(r, 150));
      await pets.refresh();
      setImportPreview(null);
      toast.success(
        `已成功导入宠物「${importPreview.config.name}」，已切换至该宠物。`,
      );
    } catch (e) {
      const msg =
        e instanceof ImportError
          ? e.message
          : '写入数据库失败，请重试';
      toast.error(msg);
    } finally {
      setImportBusy(false);
    }
  }, [importPreview, pets]);

  const cancelImport = useCallback(() => setImportPreview(null), []);

  // ---- P1：拖拽 zip 到面板区域直接导入 ----
  const handleDragOver = useCallback((e: DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      const file = Array.from(e.dataTransfer.files).find(
        (f) => f.name.toLowerCase().endsWith('.zip') || f.type === 'application/zip',
      );
      if (file) void handleImportZip(file);
    },
    [handleImportZip],
  );

  // ⚠️ 所有 Hook 必须在任何 early return 之前调用完毕。
  if (!pets.ready) {
    return isPetMode ? null : (
      <div className="h-full flex items-center justify-center text-gray-400">
        加载中…
      </div>
    );
  }

  // 宠物窗模式：只渲染由 URL 指定的单只宠物（透明窗），不渲染管理面板 chrome
  if (isPetMode) {
    return <PetWindowContent />;
  }

  const handleExportJson = async (opts: ExportOptions = {}) => {
    const meta = pets.activePet;
    if (!meta) return;
    const frames = await pets.loadAllFrames(meta.id);
    const lookFrames = await db.getLookFrames(meta.id);
    const blob = await buildPetJsonBlob(meta, frames, opts, lookFrames);
    downloadBlob(blob, `${meta.id}.pet.json`);
    setExportInfo(deriveExportInfo(frames, opts));
  };

  const handleExportSheet = async (opts: ExportOptions = {}) => {
    const meta = pets.activePet;
    if (!meta) return;
    const frames = await pets.loadAllFrames(meta.id);
    const lookFrames = await db.getLookFrames(meta.id);
    const blob = await buildSpriteSheet(frames, opts, lookFrames);
    downloadBlob(blob, `${meta.id}.spritesheet.webp`);
    setExportInfo(deriveExportInfo(frames, opts));
  };

  const handleExportZip = async (opts: ExportOptions = {}) => {
    const meta = pets.activePet;
    if (!meta) return;
    const frames = await pets.loadAllFrames(meta.id);
    const lookFrames = await db.getLookFrames(meta.id);
    const blob = await exportZip(meta, frames, opts, lookFrames);
    downloadBlob(blob, `${meta.id}.zip`);
    setExportInfo(deriveExportInfo(frames, opts));
  };

  const active = pets.activePet;

  return (
    <div className="h-full flex flex-col">
      <header className="h-12 shrink-0 flex items-center gap-3 px-4 border-b border-gray-700 bg-panel">
        <span className="font-semibold">🐾 Codex Pet Studio</span>
        <span className="text-xs text-gray-400">桌宠管理面板 v1.3</span>
        <div className="flex-1" />
        {isAddingPet ? (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newPetName}
              onChange={(e) => setNewPetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmAdd();
                if (e.key === 'Escape') handleCancelAdd();
              }}
              className="px-2 py-1 w-32 rounded text-sm bg-gray-800 border border-gray-600 text-white focus:outline-none focus:border-accent"
              autoFocus
              placeholder="宠物名称"
            />
            <button
              className="px-2 py-1 bg-accent text-white rounded text-sm hover:bg-accent/80"
              onClick={() => void handleConfirmAdd()}
            >
              确认
            </button>
            <button
              className="px-2 py-1 bg-panelLight hover:bg-gray-700 rounded text-sm"
              onClick={handleCancelAdd}
            >
              取消
            </button>
          </div>
        ) : (
          <button
            className="px-3 py-1.5 bg-panelLight hover:bg-gray-700 rounded text-sm"
            onClick={handleAdd}
          >
            + 新增宠物
          </button>
        )}
        <button
          className="px-3 py-1.5 bg-panelLight hover:bg-gray-700 rounded text-sm disabled:opacity-40"
          disabled={overlays.length === 0}
          onClick={() => collapseAll()}
        >
          ⏬ 收起全部桌宠
        </button>
        <button
          className="px-3 py-1.5 bg-accent text-white rounded text-sm disabled:opacity-40"
          disabled={!active}
          onClick={handleGlobalPreview}
        >
          ▶ 全局预览
        </button>
        <button
          className="px-3 py-1.5 bg-accent text-white rounded text-sm disabled:opacity-40"
          disabled={pets.pets.length === 0 || pets.pets.length === excludePetIds.length}
          onClick={openPicker}
        >
          ＋ 再放一只
        </button>
        <button
          className="px-3 py-1.5 bg-panelLight hover:bg-gray-700 rounded text-sm"
          onClick={() => setShowOnboarding(true)}
          title="重新查看新手引导"
        >
          ？ 引导
        </button>
      </header>

      <div
        className="flex-1 flex min-h-0"
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <PetList
          pets={pets.pets}
          activePetId={pets.activePetId}
          onSelect={pets.setActive}
          onAdd={handleAdd}
          onDelete={pets.deletePet}
        />

        {active ? (
          <StateEditor
            key={active.id}
            petId={active.id}
            meta={active}
            fps={active.defaultFps}
            loadStateFrames={pets.loadStateFrames}
            saveStateFrames={pets.saveStateFrames}
          onApplyToPet={() => {
            if (!active) return;
            if (excludePetIds.includes(active.id)) {
              openPicker();
            } else {
              void appendOverlay(active.id);
            }
          }}
            onImportZip={handleImportZip}
          />
        ) : (
          <main className="flex-1 flex items-center justify-center text-gray-500">
            请先在左侧新建或选择宠物
          </main>
        )}

        {active && (
          <ExportPanel
            meta={active}
            onFpsChange={(fps) => pets.updatePet(active.id, { defaultFps: fps })}
            onExportJson={handleExportJson}
            onExportSheet={handleExportSheet}
            onExportZip={handleExportZip}
            info={exportInfo}
            onOpenMarket={() => bridge.openExternal('https://petdex.dev/zh')}
          />
        )}
      </div>

      {/* Electron 下宠物由独立透明窗口承载，面板内不再内嵌渲染；Web 模式仍就地渲染浮层 */}
      {!isElectron &&
        overlays.map((o) => (
          <PetOverlay
            key={o.instanceId}
            instance={o}
            onClose={removeOverlay}
            onPersistPos={persistPos}
          />
        ))}

      {pickerOpen && (
        <PetPicker
          pets={pets.pets}
          excludePetIds={excludePetIds}
          onPick={(petId) => {
            void appendOverlay(petId);
            closePicker();
          }}
          onClose={closePicker}
        />
      )}

      {importPreview && (
        <ImportPreviewModal
          config={importPreview.config}
          onConfirm={confirmImport}
          onCancel={cancelImport}
          busy={importBusy}
        />
      )}

      {showOnboarding && <OnboardingModal onClose={handleCloseOnboarding} />}
    </div>
  );
}

/**
 * 错误边界：捕获子树渲染错误，避免整个应用白屏。
 */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, color: '#f87171', background: '#1f2937', whiteSpace: 'pre-wrap' }}>
          <h2>渲染出错</h2>
          <p>{this.state.error.message}</p>
          <pre>{this.state.error.stack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * 导入预览弹窗（P1）：展示宠物名与每态检测到的帧数，用户确认后再写入 IndexedDB。
 */
function ImportPreviewModal({
  config,
  onConfirm,
  onCancel,
  busy,
}: {
  config: PetConfig;
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-[420px] max-h-[80vh] overflow-y-auto bg-panel border border-gray-700 rounded-xl p-5 shadow-xl">
        <h3 className="text-base font-semibold mb-1">导入预览</h3>
        <p className="text-sm text-gray-300 mb-3">
          即将导入宠物「<span className="text-accent">{config.name}</span>
          」，请确认各状态帧数后写入。
        </p>
        <ul className="text-xs text-gray-300 grid grid-cols-3 gap-x-4 gap-y-1 mb-4">
          {STATE_ORDER.map((s) => (
            <li key={s} className="flex justify-between">
              <span>{STATE_LABELS[s]}</span>
              <span className="text-gray-500">
                {config.states[s]?.frameCount ?? 0} 帧
              </span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <button
            className="px-3 py-1.5 rounded text-sm bg-panelLight hover:bg-gray-700"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
          <button
            className="px-3 py-1.5 rounded text-sm bg-green-600 hover:bg-green-500 text-white disabled:opacity-50"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? '写入中…' : '确认导入'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function WrappedApp() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ErrorBoundary>
  );
}
