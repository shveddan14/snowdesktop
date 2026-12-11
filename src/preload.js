const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snow', {
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.send('set-settings', patch),
  resetSettings: () => ipcRenderer.send('reset-settings'),
  closeSettings: () => ipcRenderer.send('close-settings'),
  on: (channel, cb) => {
    const ok = ['init', 'settings', 'windows', 'display', 'shake', 'dock'];
    if (!ok.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  }
});
