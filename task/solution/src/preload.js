"use strict";
// Hardened preload bridge: only whitelisted note operations are exposed.
const electron = require("electron");

const api = Object.freeze({
  listNotes: () => electron.ipcRenderer.invoke("notes:list"),
  saveNote: (note) => electron.ipcRenderer.invoke("notes:save", note),
  deleteNote: (id) => electron.ipcRenderer.invoke("notes:delete", id),
  appInfo: () => electron.ipcRenderer.invoke("app:info"),
});

if (electron && electron.contextBridge && typeof electron.contextBridge.exposeInMainWorld === "function") {
  electron.contextBridge.exposeInMainWorld("desknotes", api);
}

module.exports = api;
