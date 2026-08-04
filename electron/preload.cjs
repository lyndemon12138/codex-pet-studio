// electron/preload.cjs
// 以最小攻击面把主进程能力暴露给渲染进程（contextIsolation 开启）
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  invoke: (channel, data) => ipcRenderer.invoke(channel, data),
  setAlwaysOnTop: (on) => ipcRenderer.invoke('always-on-top', on),
  setClickThrough: (on) => ipcRenderer.invoke('click-through', on),
  startDrag: (offset) => ipcRenderer.invoke('drag-start', offset),
  endDrag: () => ipcRenderer.invoke('drag-end'),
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
