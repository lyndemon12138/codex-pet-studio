// electron/main.cjs
// Codex 桌宠 —— Electron 主进程
// 职责：
//  1. 内置本地静态服务托管 dist（避免 file:// 下 IndexedDB 失效）
//  2. 每只宠物一个独立透明窗口（alwaysOnTop / 点击穿透 / 独立拖拽）
//  3. 系统托盘入口（显示/隐藏全部桌宠、打开管理面板、退出）
//  4. 处理渲染进程 IPC：置顶 / 点击穿透 / 拖动当前宠物窗 / 退出 / 打开面板 /
//     浮层集合同步（sync-overlays）/ 单窗关闭 / 全部关闭 / 位置记忆

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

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
  };
  w.webContents.on('did-finish-load', () => {
    w.setIgnoreMouseEvents(false);
    hoverTimer = setInterval(updateHoverIgnore, 80);
  });
  w.on('closed', () => {
    if (hoverTimer) { clearInterval(hoverTimer); hoverTimer = null; }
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
  ipcMain.handle('always-on-top', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.setAlwaysOnTop(!!on, 'screen-saver');
  });

  ipcMain.handle('click-through', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.setIgnoreMouseEvents(!!on, { forward: true });
  });

  // 拖动「当前」宠物窗口（offset = 光标相对窗口左上角偏移）
  ipcMain.handle('drag-start', (e, offset) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || !win.instanceId || !petWindows.has(win.instanceId)) return;
    stopDrag();
    dragInstanceId = win.instanceId; // 暂停该窗 hover 轮询
    win.setIgnoreMouseEvents(false);
    dragTimer = setInterval(() => {
      const cp = screen.getCursorScreenPoint();
      win.setPosition(
        Math.round(cp.x - (offset?.x || 0)),
        Math.round(cp.y - (offset?.y || 0)),
      );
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
  // 自动打开管理面板：面板 ready 后 auto-attach 当前宠物，触发 sync-overlays
  // 由主进程为每只宠物开独立窗口（含首次启动的默认宠物）。
  openStudio();
});

// 保留托盘，不随窗口关闭退出
app.on('window-all-closed', () => { /* keep running */ });
