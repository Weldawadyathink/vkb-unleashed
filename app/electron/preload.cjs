'use strict';
const { contextBridge, ipcRenderer } = require('electron');
let nextWatch = 0;
const watchers = new Map();
ipcRenderer.on('games:match', (_event, id, matches) => watchers.get(id)?.(matches));
contextBridge.exposeInMainWorld('unleashed', {
  platform: process.platform,
  updates: {
    get: () => ipcRenderer.invoke('updates:get'),
    check: () => ipcRenderer.invoke('updates:check'),
    preferences: (automatic, previews) => ipcRenderer.invoke('updates:preferences', automatic, previews),
    download: () => ipcRenderer.invoke('updates:download'),
    cancel: () => ipcRenderer.invoke('updates:cancel'),
    reveal: () => ipcRenderer.invoke('updates:reveal'),
    notes: () => ipcRenderer.invoke('updates:notes'),
    subscribe(callback, open) {
      const receive = (_event, state) => callback(state);
      const show = () => open();
      ipcRenderer.on('updates:state', receive);
      ipcRenderer.on('updates:show', show);
      return () => {
        ipcRenderer.removeListener('updates:state', receive);
        ipcRenderer.removeListener('updates:show', show);
      };
    },
  },
  reportPdf: () => ipcRenderer.invoke('report:pdf'),
  usbStrings: (product, mode) => ipcRenderer.invoke('device:strings', product, mode),
  linkActive: (active, modifiers = false) => ipcRenderer.invoke('link:active', active, modifiers),
  async modifierInput(port, callback) {
    const id = ++nextWatch;
    const receive = (_event, request, state) => { if (request === id) callback(state); };
    ipcRenderer.on('link:state', receive);
    const stop = () => { ipcRenderer.removeListener('link:state', receive); };
    try { await ipcRenderer.invoke('link:input', id, port); }
    catch (e) { stop(); throw e; }
    return stop;
  },
  firmwareActive: active => ipcRenderer.invoke('firmware:active', active),
  chooseGame: () => ipcRenderer.invoke('games:choose'),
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
