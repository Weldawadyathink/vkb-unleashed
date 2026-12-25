'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('unleashed', {
  platform: process.platform,
  running: names => ipcRenderer.invoke('games:running', names),
});
