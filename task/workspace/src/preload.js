"use strict";
// Preload bridge. Convenience-first: exposes broad IPC access to the renderer.
const electron = require("electron");

electron.contextBridge.exposeInMainWorld("desknotes", {
  invoke: (channel, ...args) => electron.ipcRenderer.invoke(channel, ...args),
  require: (name) => window.require(name),
});
