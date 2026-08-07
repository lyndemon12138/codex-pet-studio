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
import { MouseAwareStateSource, FAILED_MS } from '../../engine/MouseAwareStateSource';
import { WebBridge, ElectronBridge } from '../../platform/bridge';
import type { DesktopBridge } from '../../types';
import { ContextMenu } from './ContextMenu';
import { db } from '../../storage/db';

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
  const mouseRef = useRef(new MouseAwareStateSource());
  const { start, stop } = usePetEngine();

  // 初始坐标来自实例（App 创建时一次性错开计算），后续拖拽仅存于本地。
  const [pos, setPos] = useState<Pos>(() => ({ ...initialPos }));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [mode, setMode] = useState<'manual' | 'autodemo' | 'mouse'>('mouse');
  const [current, setCurrent] = useState<PetState>('idle');

  // 关闭按钮 hover 显隐：默认隐藏，鼠标移到宠物身上才显示，移开立即消失（瞬间切换，无延时无淡入淡出）
  const [hovering, setHovering] = useState(false);
  const hoveringRef = useRef(false);
  const setHover = (inB: boolean) => {
    if (inB === hoveringRef.current) return; // 仅边界翻转时更新，避免每帧重渲染
    hoveringRef.current = inB;
    setHovering(inB);
  };

  // 全局交互配置（右键「停止鼠标互动」/「打字陪伴」总开关），由主进程广播同步所有宠物窗
  const [globalCfg, setGlobalCfg] = useState<{
    mouseInteraction: boolean;
    typingCompanion: boolean;
  }>({ mouseInteraction: true, typingCompanion: true });
  const globalCfgRef = useRef(globalCfg);
  useEffect(() => {
    globalCfgRef.current = globalCfg;
  }, [globalCfg]);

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
        // look 转头帧与 9 态帧分开存储，此处单独取出并拼入合成精灵图（总行数 +2）。
        const lookFrames = await db.getLookFrames(meta.id);
        if (cancelled) return;
        const sheetBlob = await compose(frames, lookFrames);
        if (cancelled) return;
        const config = buildPetConfig(meta, frames, lookFrames);
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const source = mode === 'autodemo' ? autoRef.current : mouseRef.current;
        source.onChange((s) => setCurrent(s));
        if (mode === 'autodemo') autoRef.current.start();
        if (mode !== 'autodemo') {
          mouseRef.current.setSheetRows(config.spriteSheet.rows);
          // 应用当前全局交互开关（右键「停止鼠标互动」/「打字陪伴」）
          mouseRef.current.setMouseEnabled(globalCfgRef.current.mouseInteraction);
          mouseRef.current.setRunningEnabled(globalCfgRef.current.typingCompanion);
          mouseRef.current.start();
        }
        await start(canvas, config, sheetBlob, source);
        console.log('[PetOverlay] engine started', { petId: meta.id, mode });
      } catch (e) {
        console.error('[PetOverlay] engine start failed', { petId: meta.id, error: e });
      }
    })();
    return () => {
      cancelled = true;
      stop();
      autoRef.current.stop();
      mouseRef.current.stop();
    };
  }, [instance.frames, instance.meta, mode, start, stop]);

  // 拖拽：Electron 下拖整窗（offset 驱动主进程移动窗口）；Web 下 div 跟随鼠标
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return;
      if (useElectron) {
        // Electron 下整窗由主进程拖动，奔跑方向由主进程下发的 pet-drag-dir 决定，这里无需处理
        return;
      }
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
        // 通知"看鼠标大脑"结束拖拽态
        mouseRef.current.setDragging(false);
        dragging.current = false;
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

  // 鼠标互动模式：接驳主进程下发的光标相对信息 / 点击事件（Electron），
  // 或用真实 DOM 鼠标事件兜底（Web 预览）。仅 'mouse' 模式生效。
  useEffect(() => {
    if (mode !== 'mouse') return;
    const src = mouseRef.current;
    const electronApi = (window as any).electron;
    const canvas = canvasRef.current;

    // 上报宠物中心相对窗口偏移（Electron：主进程据此算光标相对位置）
    if (electronApi) {
      electronApi.setPetOffset(instanceId, pos.x + 96, pos.y + 104);
    }

    let removeCursor: (() => void) | undefined;
    let removeClick: (() => void) | undefined;
    let removeDbl: (() => void) | undefined;
    let removeTyping: (() => void) | undefined;
    let removeMoving: (() => void) | undefined;
    let removeReview: (() => void) | undefined;
    const lastMouse = { x: 0, y: 0, t: 0 };

    if (electronApi) {
      removeCursor = electronApi.onPetCursor((info: any) => {
        src.setCursor(info);
        // 主进程下发的光标相对坐标（相对宠物中心）；进入画布范围即视为悬停
        setHover(Math.abs(info?.dx ?? 0) <= 100 && Math.abs(info?.dy ?? 0) <= 110);
      });
      removeClick = electronApi.onPetClick(() => src.triggerClick());
      removeDbl = electronApi.onPetDoubleClick(() => src.triggerFailed());
      // 三连点（主进程判定）→ 审阅：review 播完自动进入 waiting（链）
      removeReview = electronApi.onPetReview(() => src.triggerReview());
      // 打字陪伴（主进程键盘监听下发）：触发 running 态让宠物跑去看你正在用的窗口
      removeTyping = electronApi.onPetTyping?.((p: any) => src.setTyping(!!p?.typing));
      removeMoving = electronApi.onPetMoving?.((p: any) => src.setMoving(!!p?.moving));
      // 拖动方向由主进程按真实窗口位移算好后下发（避免渲染进程用 clientX 抖动误判）
      const removeDragDir = electronApi.onPetDragDir((dir: 'left' | 'right') =>
        src.setDragging(true, dir),
      );
      const prevRemoveCursor = removeCursor;
      removeCursor = () => {
        prevRemoveCursor?.();
        removeDragDir?.();
      };
    } else if (canvas) {
      const onMove = (e: MouseEvent) => {
        const rect = canvas.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const dist = Math.hypot(dx, dy);
        const step = lastMouse.t
          ? Math.hypot(e.clientX - lastMouse.x, e.clientY - lastMouse.y)
          : 0;
        const moving = step > 2;
        const speed = step;
        lastMouse.x = e.clientX;
        lastMouse.y = e.clientY;
        lastMouse.t = Date.now();
        src.setCursor({ dx, dy, dist, moving, speed });
        // Web 兜底：光标进入画布范围视为悬停，离开由 root onMouseLeave 收起
        setHover(Math.abs(dx) <= 100 && Math.abs(dy) <= 110);
      };
      // 连点计数器：与 Electron 主进程一致（单→跳跃 / 双→失败受惊 / 三连→审阅）
      let cc = 0;
      let ccTimer: ReturnType<typeof setTimeout> | null = null;
      const onClick = () => {
        cc += 1;
        if (cc >= 3) {
          if (ccTimer) { clearTimeout(ccTimer); ccTimer = null; }
          cc = 0;
          src.triggerReview();
          return;
        }
        if (ccTimer) clearTimeout(ccTimer);
        ccTimer = setTimeout(() => {
          if (cc === 1) src.triggerClick();
          else if (cc === 2) src.triggerFailed();
          cc = 0;
          ccTimer = null;
        }, 260);
      };
      window.addEventListener('mousemove', onMove);
      canvas.addEventListener('click', onClick);
      removeCursor = () => window.removeEventListener('mousemove', onMove);
      removeClick = () => canvas.removeEventListener('click', onClick);
      removeDbl = () => {};
    }

    return () => {
      removeCursor?.();
      removeClick?.();
      removeDbl?.();
      removeReview?.();
      removeTyping?.();
      removeMoving?.();
    };
  }, [mode, instanceId, pos.x, pos.y]);

  // 全局交互配置：Electron 下监听主进程广播 + 挂载时主动拉取初始值；
  // Web 预览无主进程，applyGlobal 直接 setGlobalCfg 本窗内生效。
  useEffect(() => {
    const electronApi = (window as any).electron;
    if (!electronApi) return;
    let remove: (() => void) | undefined;
    (async () => {
      try {
        const cfg = await electronApi.getGlobalConfig();
        if (cfg) setGlobalCfg(cfg);
      } catch (_) {
        /* 保持默认 */
      }
      remove = electronApi.onGlobalConfig((cfg: any) => {
        if (cfg) setGlobalCfg(cfg);
      });
    })();
    return () => remove?.();
  }, []);

  // 全局开关变化 → 实时门控鼠标大脑（无需重建引擎）
  useEffect(() => {
    mouseRef.current.setMouseEnabled(globalCfg.mouseInteraction);
    mouseRef.current.setRunningEnabled(globalCfg.typingCompanion);
  }, [globalCfg.mouseInteraction, globalCfg.typingCompanion]);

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
      // 通知"看鼠标大脑"进入拖拽态（奔跑方向由主进程下发的 pet-drag-dir 决定）
      dragging.current = true;
      mouseRef.current.setDragging(true);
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

  /** 仅关闭并移除当前这一只浮层。
   *  电子宠物窗（?mode=pet）：红 × 先播 failed 出错挣扎 FAILED_MS，再真正销毁移除；
   *  Web 预览：直接关闭（无桌宠窗口生命周期，不需要挣扎动画）。 */
  const handleClose = () => {
    if (useElectron) {
      mouseRef.current.triggerFailed();
      setTimeout(() => onClose(instanceId), FAILED_MS);
    } else {
      onClose(instanceId);
    }
  };

  const selectState = (s: PetState) => {
    manualRef.current.set(s);
    setCurrent(s);
    setMenu(null);
  };

  // 自动演示保持 per-pet 独立（不受全局「停止鼠标互动」影响）
  const toggleAutodemo = () => {
    setMode((m) => (m === 'autodemo' ? 'mouse' : 'autodemo'));
    setMenu(null);
  };

  // 全局「鼠标互动」总开关：任意一只宠物的菜单改动即影响所有宠物（主进程存盘 + 广播）
  const applyGlobal = (partial: { mouseInteraction?: boolean; typingCompanion?: boolean }) => {
    const electronApi = (window as any).electron;
    if (electronApi) {
      electronApi.setGlobalConfig(partial); // 主进程存盘 + 广播，本窗也会收到回传
    } else {
      setGlobalCfg((prev) => ({ ...prev, ...partial }));
    }
    setMenu(null);
  };

  const openStudio = () => {
    (window as any).electron?.openStudio();
    setMenu(null);
  };

  // 关闭按钮：默认隐藏（opacity 0 + 不接收点击），仅 hover 桌宠时显示；移开立即消失（无延时）。
  // 隐藏时 pointerEvents:none，避免"偷"走画布右上角的单击触发其他态。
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
        opacity: hovering ? 1 : 0,
        pointerEvents: (hovering ? 'auto' : 'none') as 'auto' | 'none',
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
        opacity: hovering ? 1 : 0,
        pointerEvents: (hovering ? 'auto' : 'none') as 'auto' | 'none',
      };

  return (
    <div
      ref={rootRef}
      className="pet-overlay-root"
      style={{ left: pos.x, top: pos.y }}
      onMouseLeave={() => setHover(false)}
    >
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
          mouseInteraction={globalCfg.mouseInteraction}
          typingCompanion={globalCfg.typingCompanion}
          onSelect={selectState}
          onToggleAutodemo={toggleAutodemo}
          onSetGlobalConfig={applyGlobal}
          onQuit={handleClose}
          onOpenStudio={useElectron ? openStudio : undefined}
        />
      )}
    </div>
  );
}
