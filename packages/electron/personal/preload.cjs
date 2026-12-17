const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('personal', {
  action: (name, data) => ipcRenderer.invoke('personal:action', name, data),
  listen: callback => {
    const receive = (_, item) => callback(item);
    ipcRenderer.on('personal:event', receive);
    return () => ipcRenderer.removeListener('personal:event', receive);
  },
});
