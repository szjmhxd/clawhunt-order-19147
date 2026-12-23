"use strict";
// Minimal in-process Electron mock for tests (no Electron binary required).

function createElectronMock() {
  const windows = [];
  const ipcHandlers = new Map();
  const ipcCalls = [];
  const externalCalls = [];
  const exposed = {};
  const appEvents = new Map();
  let quitCalls = 0;

  class BrowserWindow {
    constructor(opts) {
      this.opts = opts;
      this.loaded = [];
      windows.push(this);
    }
    loadFile(file) {
      this.loaded.push(file);
    }
    static getAllWindows() {
      return windows;
    }
  }

  const ipcMain = {
    handle(channel, fn) {
      ipcHandlers.set(channel, fn);
    },
    channels() {
      return Array.from(ipcHandlers.keys());
    },
    async invoke(channel, ...args) {
      const fn = ipcHandlers.get(channel);
      if (!fn) throw new Error("no handler for " + channel);
      return fn({}, ...args);
    },
  };

  const ipcRenderer = {
    async invoke(channel, ...args) {
      ipcCalls.push([channel, ...args]);
      const fn = ipcHandlers.get(channel);
      if (!fn) throw new Error("no handler for " + channel);
      return fn({}, ...args);
    },
  };

  const contextBridge = {
    exposeInMainWorld(key, api) {
      exposed[key] = api;
    },
  };

  const shell = {
    async openExternal(url) {
      externalCalls.push(url);
      return true;
    },
  };

  const app = {
    on(event, fn) {
      if (!appEvents.has(event)) appEvents.set(event, []);
      appEvents.get(event).push(fn);
    },
    emit(event, ...args) {
      for (const fn of appEvents.get(event) || []) fn(...args);
    },
    quit() {
      quitCalls += 1;
    },
    quitCalls() {
      return quitCalls;
    },
    getPath(name) {
      return "/mock/" + name;
    },
  };

  const dialog = {
    async showOpenDialog() {
      return { canceled: true, filePaths: [] };
    },
  };

  const Menu = {
    buildFromTemplate(template) {
      return { template };
    },
    setApplicationMenu(menu) {
      this.menu = menu;
    },
  };

  const nativeImage = {
    createFromPath(p) {
      return { path: p, isEmpty: () => false };
    },
  };

  return {
    electron: {
      BrowserWindow,
      ipcMain,
      ipcRenderer,
      contextBridge,
      shell,
      app,
      dialog,
      Menu,
      nativeImage,
    },
    windows,
    exposed,
    externalCalls,
    ipcCalls,
    ipcHandlers,
    appEvents,
    getExposed: () => exposed,
    resetRequireCache(modulePath) {
      delete require.cache[require.resolve(modulePath)];
    },
  };
}

module.exports = { createElectronMock };
