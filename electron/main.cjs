// electron/main.cjs
// Codex 桌宠 —— Electron 主进程
// 职责：
//  1. 内置本地静态服务托管 dist（避免 file:// 下 IndexedDB 失效）
//  2. 每只宠物一个独立透明窗口（alwaysOnTop / 点击穿透 / 独立拖拽）
//  3. 系统托盘入口（显示/隐藏全部桌宠、打开管理面板、退出）
//  4. 处理渲染进程 IPC：置顶 / 点击穿透 / 拖动当前宠物窗 / 退出 / 打开面板 /
//     浮层集合同步（sync-overlays）/ 单窗关闭 / 全部关闭 / 位置记忆

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, shell } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

// DPI：锁定 device scale=1，使窗口物理像素=逻辑像素，与键盘轮询脚本 GetWindowRect 返回的物理像素
// 坐标统一（移除该锁会导致坐标错位、打字时宠物完全不跑）。代价：跨屏时副屏视觉略大，属可接受范围。
app.commandLine.appendSwitch('high-dpi-support', '1');
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const isDev = !app.isPackaged;

// dist 目录：开发时位于项目根 dist；打包后位于 resources/app/dist
const distDir = isDev
  ? path.join(__dirname, '..', 'dist')
  : path.join(process.resourcesPath, 'app', 'dist');

// 每只宠物一个独立窗口：instanceId -> BrowserWindow
const petWindows = new Map();
let studioWin = null;
let tray = null;
let serverPort = 0;
let baseUrlGlobal = '';
let dragTimer = null;
// 当前正在拖拽的宠物窗 instanceId（用于暂停该窗的 hover 点击穿透轮询）
let dragInstanceId = null;
// 每只宠物中心相对其窗口左上角的偏移（渲染进程上报）：instanceId -> {x, y}
const petOffsets = new Map();
// 拖拽起始信息（用于区分"拖拽"与"点击"）：instanceId -> {t, x, y}
const dragStartMap = new Map();
/** 连点序列：instanceId -> { count, timer }。判定窗口内累加点击数；
 *  1 下→延迟发 pet-click（跳跃）；2 下→再等窗口后发 pet-dblclick（失败受惊）；
 *  3 下→直接发 pet-review（审阅）。 */
const pendingClickMap = new Map();

// 全局交互配置（右键「停止鼠标互动」/「打字陪伴」总开关）：跨宠物窗共享，持久化到 userData。
// 所有宠物独立窗口通过 global-config 广播同步；任意一只菜单改动即影响全部。
let globalConfig = { mouseInteraction: true, typingCompanion: true };
function getGlobalCfgFile() {
  return path.join(app.getPath('userData'), 'global-config.json');
}
function loadGlobalConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(getGlobalCfgFile(), 'utf8'));
    if (parsed && typeof parsed === 'object') {
      globalConfig = {
        mouseInteraction: parsed.mouseInteraction !== false,
        typingCompanion: parsed.typingCompanion !== false,
      };
    }
  } catch (_) {
    /* 默认全开 */
  }
}
function saveGlobalConfig() {
  try {
    fs.writeFileSync(getGlobalCfgFile(), JSON.stringify(globalConfig));
  } catch (_) {
    /* ignore */
  }
}
function broadcastGlobalConfig() {
  for (const w of petWindows.values()) {
    if (!w.isDestroyed()) w.webContents.send('global-config', globalConfig);
  }
}

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
};

// ---- 键盘监听 + 打字检测 + running 移动（精确版：跑去看你正在用的窗口）----
// 用 PowerShell 全局键盘轮询（GetAsyncKeyState）+ 前台窗口矩形（GetForegroundWindow/GetWindowRect），
// 无需安装任何原生模块，避开 Electron 的 ABI/编译坑。子进程 stdout 输出两类行：
//   "K"           —— 检测到一次按键跳变（keydown）
//   "W x y w h"   —— 当前前台窗口矩形（屏幕坐标）
// PowerShell 路径：优先用系统目录绝对路径，避免 PATH 解析不到
const PS_NAME = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : 'powershell.exe';
const INPUT_POLLER_PS1 = path.join(__dirname, 'scripts', 'keyboard-poller.ps1');

let typPoller = null; // PowerShell 子进程
let lastKeyAt = 0; // 最近一次按键时间戳
let keyBurstCount = 0; // 本次打字突发里的按键次数（>=2 才认定在写字，避免点一下就跑）
let rawFgWin = null; // 轮询到的原始前台窗口矩形（每次 W 行刷新）
let targetWindow = null; // 经防抖确认的目标窗口（宠物真正前往的窗口）
let lastRawFgAt = 0; // rawFgWin 最近一次"明显变化"的时间（用于稳定判定）
let typing = false; // 是否正在打字（对外广播状态）
let wantCompanion = false; // 是否已"确认要陪你"：打字持续足够久才置位
let typingSince = 0; // 本次打字起始时间（辅助判定）
let moving = false; // 是否正在移动途中
let moveTimer = null; // 移动定时器（仅移动中才存在，到位即清除）
let pollerRestarts = 0; // 子进程异常重启计数（防死循环）
let typingEvalStarted = false; // 打字评估定时器只起一次
const POLLER_MAX_RESTARTS = 5;

// 调参区（可按手感调整）
const COMMIT_MS = 500; // 预留（配合 keyBurstCount 使用）
const STABLE_MS = 500; // 前台窗口需稳定这么久才重新定位（避免 Alt+Tab 到处乱跑）
const MIN_MOVE_DIST = 80; // 目标窗口底边离宠物小于此值就不挪（避免相邻窗口微抖）
const TYPIST_IDLE_MS = 600; // 停手判定：超过这么久没按键就视为停止输入（越小越灵敏）
const MIN_WIN_H = 60; // 忽略过矮的前台窗口（中文输入法候选窗通常是矮窗，会抢占陪伴目标导致一直跑）
const MOVE_INTERVAL = 40; // 移动刷新间隔(ms)
const MAX_STEP = 80; // 每帧最大移动像素（越小越慢）
const MULTI_CLICK_MS = 250; // 连点判定窗口（ms）：窗口内连续点击累加计数（单/双/三连）

function broadcastTyping(t) {
  for (const w of petWindows.values()) {
    if (!w.isDestroyed()) w.webContents.send('pet-typing', { typing: t });
  }
}
function broadcastMoving(m) {
  for (const w of petWindows.values()) {
    if (!w.isDestroyed()) w.webContents.send('pet-moving', { moving: m });
  }
}

// 把每只宠物窗慢速移动到"已确认的目标窗口"底边下方外侧的桌面（多只时错开一点）
function moveStep() {
  if (dragInstanceId) return; // 拖拽时让位，不抢窗口
  const wins = [...petWindows.values()].filter((w) => !w.isDestroyed());
  if (wins.length === 0) return;
  const ref = targetWindow
    ? targetWindow
    : (() => {
        const cp = screen.getCursorScreenPoint();
        return { x: cp.x - 150, y: cp.y - 150, w: 300, h: 300 };
      })();
  // 参考点所在屏幕的工作区（可见范围，已避开任务栏）。
  // 19:29 版本原样：用窗口中心点取最近屏。
  const WA = screen.getDisplayNearestPoint({
    x: ref.x + ref.w / 2,
    y: ref.y + ref.h / 2,
  }).workArea;
  let anyMoving = false;
  let idx = 0;
  for (const w of wins) {
    const b = w.getBounds();
    const gap = idx++ * 24;
    // 目标：前台窗口底边下方一点的桌面（窗口外侧，而非窗口内部）
    let tx = ref.x + 16 + gap;
    let ty = ref.y + ref.h + 6;
    // 约束在该屏幕可见工作区内（不越界、不被任务栏遮挡）
    tx = Math.max(WA.x, Math.min(tx, WA.x + WA.width - b.width));
    ty = Math.max(WA.y, Math.min(ty, WA.y + WA.height - b.height));
    const [x, y] = w.getPosition();
    // 慢速移动：每帧最多 MAX_STEP 像素，近距离用比例平滑收尾
    const nx = Math.round(x + Math.max(-MAX_STEP, Math.min(MAX_STEP, (tx - x) * 0.12)));
    const ny = Math.round(y + Math.max(-MAX_STEP, Math.min(MAX_STEP, (ty - y) * 0.12)));
    if (Math.abs(tx - x) > 3 || Math.abs(ty - y) > 3) anyMoving = true;
    w.setPosition(nx, ny);
  }
  if (!anyMoving) {
    // 已到位：彻底停掉移动定时器（零唤醒），只保持陪伴待机
    if (moving) {
      moving = false;
      broadcastMoving(false);
    }
    stopMoveLoop();
  } else if (!moving) {
    moving = true;
    broadcastMoving(true);
  }
}

// 仅在"正在打字且未被拖拽"时启动移动；到位后会自行清除
function ensureMoveLoop() {
  if (!typing || dragInstanceId) return;
  if (moveTimer) return;
  moveTimer = setInterval(moveStep, MOVE_INTERVAL);
}
function stopMoveLoop() {
  if (moveTimer) {
    clearInterval(moveTimer);
    moveTimer = null;
  }
}

function startInputPoller() {
  if (typPoller) return;
  if (pollerRestarts > POLLER_MAX_RESTARTS) {
    console.error('[codex-pet] 键盘监听子进程多次异常退出，已停止重试');
    return;
  }
  try {
    typPoller = spawn(PS_NAME, [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      INPUT_POLLER_PS1,
    ]);
  } catch (e) {
    console.error('[codex-pet] 启动键盘监听失败:', e);
    return;
  }
  typPoller.stdout.on('data', (d) => {
    const text = d.toString('utf8');
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (line === 'K') {
        lastKeyAt = Date.now();
        keyBurstCount++;
      } else if (line.startsWith('W ')) {
        const p = line.split(/\s+/);
        if (p.length >= 5) {
          const rect = { x: +p[1], y: +p[2], w: +p[3], h: +p[4] };
          // 忽略过矮/过窄的窗口（中文输入法候选窗、悬浮提示等多为矮窗），
          // 否则它们会抢占"前台窗口"导致宠物目标反复跳变、一直 running
          if (rect.h < MIN_WIN_H || rect.w < 80) continue;
          // 仅当矩形明显变化才刷新"变化时间"，避免同一窗口重复刷新触发抖动
          const changed =
            !rawFgWin ||
            Math.abs(rect.x - rawFgWin.x) > 4 ||
            Math.abs(rect.y - rawFgWin.y) > 4 ||
            Math.abs(rect.w - rawFgWin.w) > 4 ||
            Math.abs(rect.h - rawFgWin.h) > 4;
          rawFgWin = rect;
          if (changed) lastRawFgAt = Date.now();
        }
      }
    }
  });
  typPoller.stderr.on('data', (d) => {
    console.error('[codex-pet][poller]', d.toString('utf8').trim());
  });
  typPoller.on('exit', (code) => {
    console.error('[codex-pet] 键盘监听子进程退出 code=' + code);
    typPoller = null;
    // 异常退出则尝试重启（达到上限前）
    if (code !== 0 && !appQuitting) {
      pollerRestarts++;
      setTimeout(startInputPoller, 1000);
    }
  });
  // 打字状态评估只起一次（200ms 一次，极轻量）
  if (!typingEvalStarted) {
    typingEvalStarted = true;
    setInterval(() => {
      const now = Date.now();
      const recentlyActive = now - lastKeyAt < TYPIST_IDLE_MS;
      // 1) 打字状态广播（仅在变化时）
      if (recentlyActive !== typing) {
        typing = recentlyActive;
        broadcastTyping(typing);
      }
      if (recentlyActive) {
        // 2) 提交门槛：本次突发里有 >=2 次按键才算"真的在写字"，
        //    避免单击/误触一下就让宠物跑一小段
        if (!wantCompanion && keyBurstCount >= 2 && rawFgWin && globalConfig.typingCompanion) {
          wantCompanion = true;
          targetWindow = rawFgWin; // 立即以当前窗口为目标
          lastRawFgAt = now;
          ensureMoveLoop();
        }
      } else {
        typingSince = 0;
        keyBurstCount = 0;
        // 停手即停在原地陪你（不跑回家）
        if (wantCompanion) {
          wantCompanion = false;
          if (moving) {
            moving = false;
            broadcastMoving(false);
          }
          stopMoveLoop();
        }
      }
      // 3) 目标窗口防抖：前台窗口需稳定 STABLE_MS 才更新，
      //    避免 Alt+Tab 切换途中宠物到处乱跑
      if (wantCompanion && rawFgWin && now - lastRawFgAt >= STABLE_MS) {
        const moved =
          !targetWindow ||
          Math.abs(rawFgWin.x - targetWindow.x) > MIN_MOVE_DIST ||
          Math.abs(rawFgWin.y - targetWindow.y) > MIN_MOVE_DIST ||
          Math.abs(rawFgWin.w - targetWindow.w) > MIN_MOVE_DIST ||
          Math.abs(rawFgWin.h - targetWindow.h) > MIN_MOVE_DIST;
        if (moved) {
          targetWindow = rawFgWin;
          ensureMoveLoop(); // 重新走向新窗口
          console.log('[codex-pet] 重新定位陪伴窗口 ->', JSON.stringify(rawFgWin));
        }
      }
    }, 200);
  }
}

// ---- 宠物窗位置记忆（按 instanceId 持久化到 userData/pet-windows.json）----
function getPetWindowsFile() {
  return path.join(app.getPath('userData'), 'pet-windows.json');
}
function loadPetWindowsPos() {
  try {
    return JSON.parse(fs.readFileSync(getPetWindowsFile(), 'utf8')) || {};
  } catch (_) {
    return {};
  }
}
function savePetWindowPos(instanceId, pos) {
  try {
    const all = loadPetWindowsPos();
    all[instanceId] = pos;
    fs.writeFile(getPetWindowsFile(), JSON.stringify(all), () => {});
  } catch (_) {
    /* ignore */
  }
}

// ---- 内置静态服务 ----
function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        if (urlPath === '/') urlPath = '/index.html';
        const filePath = path.normalize(path.join(distDir, urlPath));
        // 防目录穿越
        if (!filePath.startsWith(distDir)) {
          res.writeHead(403); res.end('forbidden'); return;
        }
        fs.readFile(filePath, (err, data) => {
          if (err) { res.writeHead(404); res.end('not found'); return; }
          const ext = path.extname(filePath).toLowerCase();
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
          res.end(data);
        });
      } catch (e) {
        res.writeHead(500); res.end('error');
      }
    });
    const tryListen = (port) => {
      server.once('error', () => tryListen(port + 1));
      server.listen(port, '127.0.0.1', () => { serverPort = port; resolve(server); });
    };
    tryListen(17563);
  });
}

// 为指定 instanceId 创建（或唤醒）一只宠物的独立透明窗口
function createPetWindowFor(instanceId, petId) {
  if (petWindows.has(instanceId)) {
    const w = petWindows.get(instanceId);
    if (!w.isDestroyed()) {
      if (w.isMinimized()) w.restore();
      w.show();
      w.setAlwaysOnTop(true, 'screen-saver');
      w.moveTop();
      return w;
    }
    petWindows.delete(instanceId);
  }

  const w = new BrowserWindow({
    width: 260,
    height: 580,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  w.instanceId = instanceId;
  w.setAlwaysOnTop(true, 'screen-saver');

  // 恢复上次位置（按 instanceId）；无记忆则按当前窗口数量错开摆放
  const saved = loadPetWindowsPos()[instanceId];
  if (saved) {
    w.setPosition(saved.x, saved.y);
  } else {
    const n = petWindows.size;
    const primary = screen.getPrimaryDisplay();
    const wa = primary.workArea;
    const x = Math.max(wa.x, Math.min(wa.x + wa.width - 280 - 24 * n, wa.x + wa.width - 280));
    const y = Math.max(wa.y, wa.y + wa.height - 580 - 24 * n);
    w.setPosition(x, y);
  }

  // 校验窗口是否落在任一显示器工作区内；若跑到屏幕外（如副屏拔掉），重置到主屏中心
  const ensureVisible = () => {
    const bounds = w.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const wa = display.workArea;
    const outside =
      bounds.x + bounds.width < wa.x ||
      bounds.x > wa.x + wa.width ||
      bounds.y + bounds.height < wa.y ||
      bounds.y > wa.y + wa.height;
    if (outside) {
      const primary = screen.getPrimaryDisplay();
      const pw = primary.workAreaSize.width;
      const ph = primary.workAreaSize.height;
      w.setPosition(
        Math.round(pw / 2 - bounds.width / 2),
        Math.round(ph / 2 - bounds.height / 2),
      );
    }
  };
  w.webContents.on('did-finish-load', ensureVisible);
  w.loadURL(
    `${baseUrlGlobal}?mode=pet&instanceId=${encodeURIComponent(instanceId)}&petId=${encodeURIComponent(petId)}`,
  );

  // ---- Windows 动态点击穿透（每窗独立轮询光标位置）----
  // 光标在窗口矩形内时关闭穿透（可交互）；移出后开启穿透（可点桌面）。
  // 拖拽当前窗时暂停该窗轮询，避免误判。
  let hoverTimer = null;
  let hoverIgnore = false;
  let lastCursor = null;
  const updateHoverIgnore = () => {
    if (w.isDestroyed() || dragInstanceId === instanceId) return;
    const bounds = w.getBounds();
    const cp = screen.getCursorScreenPoint();
    const inside =
      cp.x >= bounds.x &&
      cp.x < bounds.x + bounds.width &&
      cp.y >= bounds.y &&
      cp.y < bounds.y + bounds.height;
    const nextIgnore = !inside;
    if (nextIgnore !== hoverIgnore) {
      hoverIgnore = nextIgnore;
      w.setIgnoreMouseEvents(hoverIgnore, { forward: true });
    }
    // 计算光标相对宠物中心的信息，下发给渲染进程用于"看鼠标"互动
    const off = petOffsets.get(instanceId);
    if (off) {
      const cx = bounds.x + off.x;
      const cy = bounds.y + off.y;
      const dx = cp.x - cx;
      const dy = cp.y - cy;
      const dist = Math.hypot(dx, dy);
      const step = lastCursor
        ? Math.hypot(cp.x - lastCursor.x, cp.y - lastCursor.y)
        : 0;
      const moving = step > 2;
      // speed：本 80ms 采样窗口内的光标位移（像素），用于判定"快速划过/戳"
      const speed = step;
      lastCursor = cp;
      w.webContents.send('pet-cursor', { dx, dy, dist, moving, speed });
    }
  };
  w.webContents.on('did-finish-load', () => {
    w.setIgnoreMouseEvents(false);
    // 新窗载入即下发当前全局交互配置（右键开关状态跨窗同步）
    w.webContents.send('global-config', globalConfig);
    hoverTimer = setInterval(updateHoverIgnore, 16);
  });
  w.on('closed', () => {
    if (hoverTimer) { clearInterval(hoverTimer); hoverTimer = null; }
    const pt = pendingClickMap.get(instanceId);
    if (pt) { clearTimeout(pt.timer); pendingClickMap.delete(instanceId); }
    petWindows.delete(instanceId);
  });
  // 关闭按钮只隐藏，不真正退出（托盘仍在）
  w.on('close', (e) => {
    if (!app.isQuitting) { e.preventDefault(); w.hide(); }
  });

  petWindows.set(instanceId, w);
  return w;
}

function openStudio() {
  if (studioWin && !studioWin.isDestroyed()) {
    if (studioWin.isMinimized()) studioWin.restore();
    studioWin.show(); studioWin.focus(); return;
  }
  studioWin = new BrowserWindow({
    width: 1280,
    height: 820,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  studioWin.loadURL(baseUrlGlobal);
}

function createTray() {
  // 1x1 占位图标，建议替换为自己的 .png（放在 electron/assets/tray.png）
  const buf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    'base64',
  );
  let icon = nativeImage.createFromBuffer(buf);
  const trayPath = path.join(__dirname, 'assets', 'tray.png');
  if (fs.existsSync(trayPath)) {
    try { icon = nativeImage.createFromPath(trayPath); } catch (_) { /* keep placeholder */ }
  }
  tray = new Tray(icon);
  tray.setToolTip('Codex 桌宠');
  const ctx = Menu.buildFromTemplate([
    {
      label: '显示 / 隐藏全部桌宠',
      click: () => {
        const wins = [...petWindows.values()].filter((w) => !w.isDestroyed());
        if (wins.length === 0) return;
        const anyVisible = wins.some((w) => w.isVisible());
        wins.forEach((w) => (anyVisible ? w.hide() : w.show()));
      },
    },
    { label: '打开管理面板', click: () => openStudio() },
    { type: 'separator' },
    {
      label: '退出',
      click: () => { app.isQuitting = true; app.quit(); },
    },
  ]);
  tray.setContextMenu(ctx);
}

// ---- IPC ----
function stopDrag() {
  if (dragTimer) { clearInterval(dragTimer); dragTimer = null; }
}

function registerIpc() {
  // 读取已持久化的全局交互配置（app ready 后 userData 可用）
  loadGlobalConfig();

  // 渲染进程读取当前全局交互配置（右键开关），用于初始化菜单态
  ipcMain.handle('get-global-config', () => globalConfig);
  // 渲染进程更新全局交互配置：合并字段 → 存盘 → 广播给所有宠物窗
  ipcMain.handle('set-global-config', (e, partial) => {
    if (partial && typeof partial === 'object') {
      if (typeof partial.mouseInteraction === 'boolean') {
        globalConfig.mouseInteraction = partial.mouseInteraction;
      }
      if (typeof partial.typingCompanion === 'boolean') {
        globalConfig.typingCompanion = partial.typingCompanion;
        // 关闭打字陪伴：除挡住 running 动画（渲染层 runningEnabled）外，
        // 还要立即刹停正在进行的窗口位移，否则宠物会继续"跑"向当前窗口
        if (!globalConfig.typingCompanion && wantCompanion) {
          wantCompanion = false;
          if (moving) {
            moving = false;
            broadcastMoving(false);
          }
          stopMoveLoop();
        }
      }
    }
    saveGlobalConfig();
    broadcastGlobalConfig();
    return globalConfig;
  });

  ipcMain.handle('always-on-top', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.setAlwaysOnTop(!!on, 'screen-saver');
  });

  ipcMain.handle('click-through', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.setIgnoreMouseEvents(!!on, { forward: true });
  });

  // 渲染进程上报：宠物中心相对其窗口左上角的偏移（用于计算光标相对位置）
  ipcMain.handle('set-pet-offset', (e, instanceId, x, y) => {
    if (instanceId) petOffsets.set(instanceId, { x, y });
  });

  // 拖动「当前」宠物窗口（offset = 光标相对窗口左上角偏移）
  ipcMain.handle('drag-start', (e, offset) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || !win.instanceId || !petWindows.has(win.instanceId)) return;
    stopDrag();
    dragInstanceId = win.instanceId; // 暂停该窗 hover 轮询
    const cp0 = screen.getCursorScreenPoint();
    dragStartMap.set(win.instanceId, { t: Date.now(), x: cp0.x, y: cp0.y });
    win.setIgnoreMouseEvents(false);
    const initX = Math.round(cp0.x - (offset?.x || 0));
    let lastX = initX;
    let lastDir = null;
    dragTimer = setInterval(() => {
      const cpNow = screen.getCursorScreenPoint();
      const newX = Math.round(cpNow.x - (offset?.x || 0));
      const newY = Math.round(cpNow.y - (offset?.y || 0));
      win.setPosition(newX, newY);
      // 计算真实拖动方向（带阈值，过滤取整抖动，避免左右狂跳）
      const delta = newX - lastX;
      if (Math.abs(delta) >= 2) {
        const dir = delta > 0 ? 'right' : 'left';
        if (dir !== lastDir) {
          win.webContents.send('pet-drag-dir', { dir });
          lastDir = dir;
        }
      }
      lastX = newX;
    }, 16);
  });

  ipcMain.handle('drag-end', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    stopDrag();
    if (win && win.instanceId && petWindows.has(win.instanceId)) {
      dragInstanceId = null;
      win.setIgnoreMouseEvents(false, { forward: true });
      const [x, y] = win.getPosition();
      savePetWindowPos(win.instanceId, { x, y });
      // 区分"点击"：按下到松开时间短且几乎没移动 = 点击（触发跳跃反馈）
      const start = dragStartMap.get(win.instanceId);
      dragStartMap.delete(win.instanceId);
      if (start) {
        const cp = screen.getCursorScreenPoint();
        const dt = Date.now() - start.t;
        const moved = Math.hypot(cp.x - start.x, cp.y - start.y);
        if (dt < 250 && moved < 6) {
          // 连点检测：判定窗口（MULTI_CLICK_MS）内每多一次点击计数+1，达到 3 下直接触发 review（审阅）。
          // 1 下：延迟 MULTI_CLICK_MS 发 pet-click（跳跃），给连点留判定窗口（单击会有轻微延迟感）。
          // 2 下：取消单击定时器，再等一个窗口；若没第 3 下则发 pet-dblclick（失败受惊）。
          const existing = pendingClickMap.get(win.instanceId);
          if (existing) {
            clearTimeout(existing.timer);
            existing.count += 1;
            if (existing.count >= 3) {
              pendingClickMap.delete(win.instanceId);
              win.webContents.send('pet-review');
            } else {
              existing.timer = setTimeout(() => {
                pendingClickMap.delete(win.instanceId);
                win.webContents.send('pet-dblclick');
              }, MULTI_CLICK_MS);
            }
          } else {
            const t = setTimeout(() => {
              pendingClickMap.delete(win.instanceId);
              win.webContents.send('pet-click');
            }, MULTI_CLICK_MS);
            pendingClickMap.set(win.instanceId, { count: 1, timer: t });
          }
        }
      }
    }
  });

  ipcMain.handle('open-studio', () => openStudio());
  ipcMain.handle('open-external', (e, url) => {
    if (typeof url !== 'string') return;
    // 仅允许 http/https，防止潜在协议注入（如 file:// / javascript:）
    let parsed;
    try { parsed = new URL(url); } catch { return; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
    shell.openExternal(parsed.toString());
  });

  ipcMain.handle('quit', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.hide();
  });

  ipcMain.handle('show-pet', () => {
    for (const w of petWindows.values()) {
      if (!w.isDestroyed()) {
        if (w.isMinimized()) w.restore();
        w.show();
        w.setAlwaysOnTop(true, 'screen-saver');
        w.moveTop();
      }
    }
  });

  // 面板 → 主进程：同步桌宠浮层集合（面板为唯一真相源）。
  // 主进程据此为每个 instanceId 维护一个独立窗口，并关闭已不存在的窗口。
  ipcMain.handle('sync-overlays', (e, list) => {
    const want = new Map((list || []).map((i) => [i.instanceId, i.petId]));
    // 关闭不在列表中的窗口
    for (const [id, w] of [...petWindows]) {
      if (!want.has(id)) {
        try { w.destroy(); } catch (_) { /* ignore */ }
        petWindows.delete(id);
      }
    }
    // 创建列表中尚未存在的窗口
    for (const { instanceId, petId } of list || []) {
      if (!petWindows.has(instanceId)) createPetWindowFor(instanceId, petId);
    }
  });

  // 子窗 × 按钮：关闭对应窗口并通知面板移除该浮层
  ipcMain.handle('close-pet-window', (e, instanceId) => {
    const w = petWindows.get(instanceId);
    if (w) {
      try { w.destroy(); } catch (_) { /* ignore */ }
      petWindows.delete(instanceId);
    }
    if (studioWin && !studioWin.isDestroyed()) {
      studioWin.webContents.send('overlay-removed', instanceId);
    }
  });

  // 收起全部：关闭所有宠物窗并通知面板清空
  ipcMain.handle('close-all-pets', () => {
    for (const [id, w] of [...petWindows]) {
      try { w.destroy(); } catch (_) { /* ignore */ }
      petWindows.delete(id);
    }
    if (studioWin && !studioWin.isDestroyed()) {
      studioWin.webContents.send('overlays-cleared');
    }
  });
}

app.whenReady().then(async () => {
  if (!fs.existsSync(distDir)) {
    console.error('[codex-pet] 未找到构建产物 dist，请先运行 npm run build');
    app.quit();
    return;
  }
  await startServer();
  baseUrlGlobal = `http://127.0.0.1:${serverPort}`;
  registerIpc();
  createTray();
  // 启动键盘监听：打字时宠物跑去看你正在用的窗口（running 状态）
  startInputPoller();
  // 自动打开管理面板：面板 ready 后 auto-attach 当前宠物，触发 sync-overlays
  // 由主进程为每只宠物开独立窗口（含首次启动的默认宠物）。
  openStudio();
});

// 退出前清理键盘监听子进程
let appQuitting = false;
app.on('before-quit', () => {
  appQuitting = true;
  if (typPoller) {
    try { typPoller.kill(); } catch (_) { /* ignore */ }
    typPoller = null;
  }
});

// 保留托盘，不随窗口关闭退出
app.on('window-all-closed', () => { /* keep running */ });
