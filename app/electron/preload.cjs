'use strict';
const { contextBridge, ipcRenderer } = require('electron');
let nextWatch = 0;
contextBridge.exposeInMainWorld('unleashed', {
  platform: process.platform,
  reportPdf: () => ipcRenderer.invoke('report:pdf'),
  usbStrings: (product, mode) => ipcRenderer.invoke('device:strings', product, mode),
  linkActive: active => ipcRenderer.invoke('link:active', active),
  firmwareActive: active => ipcRenderer.invoke('firmware:active', active),
  running: names => ipcRenderer.invoke('games:running', names),
  watch: (names, callback) => {
    const id = ++nextWatch;
    const onMatch = (_event, received, matches) => {
      if (id === received) callback(matches);
    };
    ipcRenderer.on('games:match', onMatch);
    ipcRenderer.send('games:watch', id, names);
    return () => {
      ipcRenderer.removeListener('games:match', onMatch);
      ipcRenderer.send('games:stop', id);
    };
  },
});
