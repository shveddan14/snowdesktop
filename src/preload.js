const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snow', {
  platform: process.platform,
  test: process.env.SNOW_TEST === '1',
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.send('set-settings', patch),
  resetSettings: () => ipcRenderer.send('reset-settings'),
  closeSettings: () => ipcRenderer.send('close-settings'),
  setHot: (v) => ipcRenderer.send('hot', !!v),
  fireworks: () => ipcRenderer.send('fireworks'),
  getUpdate: () => ipcRenderer.invoke('update-state'),
  checkUpdate: () => ipcRenderer.send('update-check'),
  installUpdate: () => ipcRenderer.send('update-install'),
  on: (channel, cb) => {
    const ok = ['init', 'settings', 'windows', 'display', 'shake', 'dock', 'cursor', 'fireworks', 'update'];
    if (!ok.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  }
});
