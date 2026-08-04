/**
 * PetOverlay —— 桌宠浮层（v1.3 支持被多次渲染，每只独立）。
 *
 * 职责：固定定位的 canvas 渲染当前宠物动画 + 鼠标拖拽 + 右键菜单 + 平台桥接。
 * 通过 usePetEngine 绑定各自独立的 PetEngine，每个实例 rAF 相互独立。
 *
 * 契约（v1.3）：接收 `instance: OverlayInstance`（含 meta/frames/initialPos/
 * instanceId）与回调 `onClose(instanceId)`。「再放一只」入口已上移至 App 主面板
 * 顶部动作栏，浮层本身不再承载该按钮。坐标 `pos` 仅在本地由
 * `instance.initialPos` 初始化，拖拽不回传 App，避免集合级重渲染。
 *
 * 桌面化（Electron）：当处于 `?mode=pet` 且存在 `window.electron` 时，使用
 * ElectronBridge —— 拖拽改为拖动整个透明窗口，点击穿透/置顶由主进程控制。
 */
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { OverlayInstance, Pos, PetState } from '../../types';
import { compose } from '../../assets/spriteComposer';
import { buildPetConfig } from '../../assets/AssetPipeline';
import { usePetEngine } from '../../hooks/usePetEngine';
import { ManualStateSource } from '../../engine/ManualStateSource';
import { AutoDemoStateSource } from '../../engine/AutoDemoStateSource';
import { WebBridge, ElectronBridge } from '../../platform/bridge';
import type { DesktopBridge } from '../../types';
import { ContextMenu } from './ContextMenu';

interface PetOverlayProps {
  /** 浮层实例（含 meta / frames / initialPos / instanceId）。 */
  instance: OverlayInstance;
  /** 仅移除该浮层（传入其 instanceId）。 */
  onClose: (instanceId: string) => void;
  /** 拖拽落盘回调（mouseup 且有实际拖拽时调用，携带最新坐标）。可选。 */
  onPersistPos?: (instanceId: string, pos: Pos) => void;
}

/** 是否处于 Electron 宠物窗（?mode=pet）。只有此模式才启用窗口级桌面行为。 */
function isElectronPetWindow(): boolean {
  if (typeof window === 'undefined') return false;
  const petMode = new URLSearchParams(window.location.search).get('mode') === 'pet';
  const hasElectron = !!(window as any).electron;
  return petMode && hasElectron;
}

export function PetOverlay({ instance, onClose, onPersistPos }: PetOverlayProps) {
  const { meta, frames, initialPos, instanceId } = instance;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const manualRef = useRef(new ManualStateSource());
  const autoRef = useRef(new AutoDemoStateSource());
  const { start, stop } = usePetEngine();

  // 初始坐标来自实例（App 创建时一次性错开计算），后续拖拽仅存于本地。
  const [pos, setPos] = useState<Pos>(() => ({ ...initialPos }));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [mode, setMode] = useState<'manual' | 'autodemo'>('manual');
  const [current, setCurrent] = useState<PetState>('idle');

  const dragging = useRef(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  // 最新坐标快照（规避 React 闭包旧值，确保 mouseup 落盘拿到拖拽结束坐标）。
  const posRef = useRef<Pos>(pos);
  // 本次是否有实际拖拽（坐标变化），用于 mouseup 落盘判断。
  const movedRef = useRef(false);
  // 避免 onPersistPos 闭包旧值。
  const onPersistPosRef = useRef(onPersistPos);
  useEffect(() => {
    onPersistPosRef.current = onPersistPos;
  }, [onPersistPos]);
  useEffect(() => {
    posRef.current = pos;
  }, [pos]);

  // 运行环境：Electron 宠物窗用 ElectronBridge（真实透明窗），否则 WebBridge（DOM 模拟）
  const useElectron = isElectronPetWindow();
  const bridgeRef = useRef<DesktopBridge | null>(null);
  useEffect(() => {
    const bridge: DesktopBridge = useElectron ? new ElectronBridge() : new WebBridge();
    bridgeRef.current = bridge;
    if (!useElectron && rootRef.current) bridge.attach(rootRef.current);
    bridge.setAlwaysOnTop(true);
    bridge.setClickThrough(true);
  }, [useElectron]);

  // 启动 / 重建引擎（frames / meta / mode 变化时）
  useEffect(() => {
    console.log('[PetOverlay] engine effect', { petId: meta.id, petName: meta.name, frameStates: Array.from(frames.keys()), frameCounts: Array.from(frames.values()).map((f) => f.length) });
    let cancelled = false;
    (async () => {
      try {
        const sheetBlob = await compose(frames);
        if (cancelled) return;
        const config = buildPetConfig(meta, frames);
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const source = mode === 'autodemo' ? autoRef.current : manualRef.current;
        source.onChange((s) => setCurrent(s));
        if (mode === 'autodemo') autoRef.current.start();
        await start(canvas, config, sheetBlob, source);
        console.log('[PetOverlay] engine started', { petId: meta.id });
      } catch (e) {
        console.error('[PetOverlay] engine start failed', { petId: meta.id, error: e });
      }
    })();
    return () => {
      cancelled = true;
      stop();
      autoRef.current.stop();
    };
  }, [instance.frames, instance.meta, mode, start, stop]);

  // 拖拽：Electron 下拖整窗（offset 驱动主进程移动窗口）；Web 下 div 跟随鼠标
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      const next: Pos = {
        x: e.clientX - dragOffset.current.x,
        y: e.clientY - dragOffset.current.y,
      };
      posRef.current = next;
      movedRef.current = true;
      setPos(next);
    };
    const onUp = () => {
      if (useElectron) {
        // Electron 下拖拽由主进程驱动整窗，这里仅结束拖拽
        bridgeRef.current?.endDrag();
        return;
      }
      // 仅在确有拖拽（dragging 且坐标变化）时落盘一次；纯 mouseup 写，零 debounce。
      if (dragging.current && movedRef.current) {
        onPersistPosRef.current?.(instanceId, posRef.current);
      }
      dragging.current = false;
      movedRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [instanceId, useElectron]);

  // 点击空白处关闭菜单
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  const onCanvasMouseDown = (e: ReactMouseEvent) => {
    if (useElectron) {
      // 拖整窗：offset = 光标相对窗口左上角（宠物窗视口即窗口本身）
      bridgeRef.current?.beginDrag({ x: e.clientX, y: e.clientY });
      return;
    }
    dragging.current = true;
    dragOffset.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
  };

  const onCanvasContextMenu = (e: ReactMouseEvent) => {
    e.preventDefault();
    // 宠物窗较窄，菜单 x 夹紧避免右侧溢出被裁切
    const maxX = (typeof window !== 'undefined' ? window.innerWidth : 240) - 156;
    setMenu({ x: Math.max(4, Math.min(e.clientX, maxX)), y: e.clientY });
  };

  /** 仅关闭并移除当前这一只浮层。 */
  const handleClose = () => onClose(instanceId);

  const selectState = (s: PetState) => {
    manualRef.current.set(s);
    setCurrent(s);
    setMenu(null);
  };

  const toggleAutodemo = () => {
    setMode((m) => (m === 'autodemo' ? 'manual' : 'autodemo'));
    setMenu(null);
  };

  const openStudio = () => {
    (window as any).electron?.openStudio();
    setMenu(null);
  };

  // 关闭按钮：Electron 宠物窗内移到窗内可见位置（原 -10 会超出小窗不可点）
  const closeBtnStyle = useElectron
    ? {
        position: 'absolute' as const,
        top: 6,
        right: 6,
        width: 22,
        height: 22,
        borderRadius: '50%',
        background: '#ef476f',
        color: '#fff',
        border: 'none',
        fontSize: 12,
        lineHeight: '22px',
        textAlign: 'center' as const,
        cursor: 'pointer',
        pointerEvents: 'auto' as const,
      }
    : {
        position: 'absolute' as const,
        top: -10,
        right: -10,
        width: 22,
        height: 22,
        borderRadius: '50%',
        background: '#ef476f',
        color: '#fff',
        border: 'none',
        fontSize: 12,
        lineHeight: '22px',
        textAlign: 'center' as const,
        cursor: 'pointer',
        pointerEvents: 'auto' as const,
      };

  return (
    <div ref={rootRef} className="pet-overlay-root" style={{ left: pos.x, top: pos.y }}>
      <canvas
        ref={canvasRef}
        className="pet-canvas"
        style={{ width: 192, height: 208 }}
        onMouseDown={onCanvasMouseDown}
        onContextMenu={onCanvasContextMenu}
      />
      <button
        style={closeBtnStyle}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={handleClose}
        title="退出"
      >
        ×
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          current={current}
          autodemo={mode === 'autodemo'}
          onSelect={selectState}
          onToggleAutodemo={toggleAutodemo}
          onQuit={handleClose}
          onOpenStudio={useElectron ? openStudio : undefined}
        />
      )}
    </div>
  );
}
