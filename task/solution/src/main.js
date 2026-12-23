"use strict";
// Hardened main-process wiring for desknotes.
const fs = require("node:fs");
const path = require("node:path");
const { resolveDataDir } = require("./paths");

function createWindow(Electron, options = {}) {
  const { BrowserWindow } = Electron;
  const win = new BrowserWindow({
    width: options.width || 1024,
    height: options.height || 720,
    webPreferences: {
      preload: options.preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  if (options.loadFile) {
    const target = path.join(options.loadDir || "", options.loadFile);
    if (fs.existsSync(target)) {
      win.loadFile(target);
    }
  }
  return win;
}

function registerIpc(ipcMain, store, options = {}) {
  const platform = options.platform || process.platform;
  ipcMain.handle("notes:list", async () => store.list());
  ipcMain.handle("notes:save", async (event, payload) => store.save(payload));
  ipcMain.handle("notes:delete", async (event, id) => store.remove(id));
  ipcMain.handle("app:info", async () => ({ name: "DeskNotes", platform }));
}

function openExternal(shell, url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (err) {
    throw new Error("blocked external url");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("blocked external url: " + url);
  }
  return shell.openExternal(url);
}

function buildMenu(platform, options = {}) {
  const send = options.send || (() => {});
  const fileItems = [
    { label: "New Note", accelerator: "CommandOrControl+N", click: () => send("new") },
    { label: "Save", accelerator: "CommandOrControl+S", click: () => send("save") },
  ];
  if (platform !== "darwin") {
    fileItems.push({ label: "Quit", role: "quit" });
  }
  const template = [];
  if (platform === "darwin") {
    template.push({ role: "appMenu" });
  }
  template.push({ label: "File", submenu: fileItems });
  return template;
}

function setupAppLifecycle(app, createMainWindow, options = {}) {
  const platform = options.platform || process.platform;
  app.on("window-all-closed", () => {
    if (platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    createMainWindow();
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
