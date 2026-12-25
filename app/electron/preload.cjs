'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  platform: process.platform,
  running: names => ipcRenderer.invoke('games:running', names),
});
