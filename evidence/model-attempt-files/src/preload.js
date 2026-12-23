"use strict";
// Preload bridge. Narrow API: only four whitelisted IPC methods are exposed to the renderer.
const electron = require("electron");

// Safe, explicit API surface for the renderer (no generic invoke, no require).
const api = {
  // List all notes (invokes notes:list in the main process).
  listNotes: () => electron.ipcRenderer.invoke("notes:list"),
  // Save a single note (invokes notes:save in the main process).
  saveNote: (note) => electron.ipcRenderer.invoke("notes:save", note),
  // Delete a note by id (invokes notes:delete in the main process).
  deleteNote: (id) => electron.ipcRenderer.invoke("notes:delete", id),
  // Fetch app name/platform info (invokes app:info in the main process).
  appInfo: () => electron.ipcRenderer.invoke("app:info"),
};

// Expose the narrow API to the renderer world.
electron.contextBridge.exposeInMainWorld("desknotes", api);

// Export for tests.
module.exports = api;
