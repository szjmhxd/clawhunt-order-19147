"use strict";
// Main-process wiring for desknotes.
const { resolveDataDir } = require("./paths");

function createWindow(Electron, options = {}) {
  const { BrowserWindow } = Electron;
  const win = new BrowserWindow({
    width: options.width || 1024,
    height: options.height || 720,
    webPreferences: {
      preload: options.preloadPath,
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false,
    },
  });
  if (options.loadFile) {
    const fs = require("node:fs");
    const path = require("node:path");
    if (fs.existsSync(path.join(options.loadDir || "", options.loadFile))) {
      win.loadFile(path.join(options.loadDir || "", options.loadFile));
    }
  }
  return win;
}

function registerIpc(ipcMain, store, options = {}) {
  ipcMain.handle("notes:list", async () => store.list());
  ipcMain.handle("notes:save", async (event, payload) => store.save(payload));
  ipcMain.handle("notes:delete", async (event, id) => store.remove(id));
  ipcMain.handle("notes:read-file", async (event, filePath) => store.readFile(filePath));
  ipcMain.handle("app:info", async () => ({ name: "DeskNotes", platform: process.platform }));
}

function openExternal(shell, url) {
  return shell.openExternal(url);
}

function buildMenu(platform, options = {}) {
  const send = options.send || (() => {});
  return [
    {
      label: "File",
      submenu: [
        { label: "New Note", accelerator: "Ctrl+N", click: () => send("new") },
        { label: "Save", accelerator: "Ctrl+S", click: () => send("save") },
        { label: "Quit", role: "quit" },
      ],
    },
  ];
}

function setupAppLifecycle(app, createMainWindow, options = {}) {
  app.on("window-all-closed", () => {
    app.quit();
  });
  return app;
}

module.exports = {
  createWindow,
  registerIpc,
  openExternal,
  buildMenu,
  setupAppLifecycle,
  resolveDataDir,
};
