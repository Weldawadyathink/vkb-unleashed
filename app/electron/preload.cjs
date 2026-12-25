'use strict';
const { contextBridge, ipcRenderer } = require('electron');
let nextWatch = 0;
const watchers = new Map();
ipcRenderer.on('games:match', (_event, id, matches) => watchers.get(id)?.(matches));
contextBridge.exposeInMainWorld('unleashed', {
  platform: process.platform,
  reportPdf: () => ipcRenderer.invoke('report:pdf'),
  usbStrings: (product, mode) => ipcRenderer.invoke('device:strings', product, mode),
  linkActive: active => ipcRenderer.invoke('link:active', active),
  firmwareActive: active => ipcRenderer.invoke('firmware:active', active),
  running: names => ipcRenderer.invoke('games:running', names),
  watch: (names, callback) => {
    const id = ++nextWatch;
    watchers.set(id, callback);
    ipcRenderer.send('games:watch', id, names);
    return () => {
      watchers.delete(id);
      ipcRenderer.send('games:stop', id);
    };
  },
});
