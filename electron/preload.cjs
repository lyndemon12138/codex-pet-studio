// electron/preload.cjs
// 以最小攻击面把主进程能力暴露给渲染进程（contextIsolation 开启）
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  invoke: (channel, data) => ipcRenderer.invoke(channel, data),
  setAlwaysOnTop: (on) => ipcRenderer.invoke('always-on-top', on),
  setClickThrough: (on) => ipcRenderer.invoke('click-through', on),
  setPetOffset: (instanceId, x, y) => ipcRenderer.invoke('set-pet-offset', instanceId, x, y),
  startDrag: (offset) => ipcRenderer.invoke('drag-start', offset),
  endDrag: () => ipcRenderer.invoke('drag-end'),
  onPetCursor: (cb) => {
    const wrapped = (_event, info) => cb(info);
    ipcRenderer.on('pet-cursor', wrapped);
    return () => ipcRenderer.removeListener('pet-cursor', wrapped);
  },
  onPetClick: (cb) => {
    const wrapped = () => cb();
    ipcRenderer.on('pet-click', wrapped);
    return () => ipcRenderer.removeListener('pet-click', wrapped);
  },
  onPetDoubleClick: (cb) => {
    const wrapped = () => cb();
    ipcRenderer.on('pet-dblclick', wrapped);
    return () => ipcRenderer.removeListener('pet-dblclick', wrapped);
  },
  onPetReview: (cb) => {
    const wrapped = () => cb();
    ipcRenderer.on('pet-review', wrapped);
    return () => ipcRenderer.removeListener('pet-review', wrapped);
  },
  onPetDragDir: (cb) => {
    const wrapped = (_event, payload) => cb(payload.dir);
    ipcRenderer.on('pet-drag-dir', wrapped);
    return () => ipcRenderer.removeListener('pet-drag-dir', wrapped);
  },
  onPetTyping: (cb) => {
    const wrapped = (_event, payload) => cb(payload);
    ipcRenderer.on('pet-typing', wrapped);
    return () => ipcRenderer.removeListener('pet-typing', wrapped);
  },
  onPetMoving: (cb) => {
    const wrapped = (_event, payload) => cb(payload);
    ipcRenderer.on('pet-moving', wrapped);
    return () => ipcRenderer.removeListener('pet-moving', wrapped);
  },
  // 全局交互配置（右键「停止鼠标互动」/「打字陪伴」）：onGlobalConfig 接收主进程广播，
  // setGlobalConfig 上报改动（主进程合并→存盘→广播给所有宠物窗）。
  getGlobalConfig: () => ipcRenderer.invoke('get-global-config'),
  setGlobalConfig: (partial) => ipcRenderer.invoke('set-global-config', partial),
  onGlobalConfig: (cb) => {
    const wrapped = (_event, cfg) => cb(cfg);
    ipcRenderer.on('global-config', wrapped);
    return () => ipcRenderer.removeListener('global-config', wrapped);
  },
  openStudio: () => ipcRenderer.invoke('open-studio'),
  quit: () => ipcRenderer.invoke('quit'),
  showPet: () => ipcRenderer.invoke('show-pet'),
  applyPet: (petId) => ipcRenderer.invoke('apply-pet', petId),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onPetSync: (cb) => {
    const wrapped = (_event, ...args) => cb(...args);
    ipcRenderer.on('pet-sync', wrapped);
    return () => ipcRenderer.removeListener('pet-sync', wrapped);
  },
  onApplyPet: (cb) => {
    const wrapped = (_event, petId) => cb(petId);
    ipcRenderer.on('apply-pet', wrapped);
    return () => ipcRenderer.removeListener('apply-pet', wrapped);
  },
  syncOverlays: (layout) => ipcRenderer.invoke('sync-overlays', layout),
  closePetWindow: (instanceId) => ipcRenderer.invoke('close-pet-window', instanceId),
  onOverlayRemoved: (cb) => {
    const wrapped = (_event, instanceId) => cb(instanceId);
    ipcRenderer.on('overlay-removed', wrapped);
    return () => ipcRenderer.removeListener('overlay-removed', wrapped);
  },
  onOverlaysCleared: (cb) => {
    const wrapped = () => cb();
    ipcRenderer.on('overlays-cleared', wrapped);
    return () => ipcRenderer.removeListener('overlays-cleared', wrapped);
  },
});
