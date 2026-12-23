"use strict";
// Main-process wiring for desknotes.
const { resolveDataDir } = require("./paths");

// Default window size used across all platforms.
const DEFAULT_WIDTH = 1024;
const DEFAULT_HEIGHT = 720;

// IPC channels that the renderer is allowed to invoke (whitelist).
const ALLOWED_CHANNELS = ["notes:list", "notes:save", "notes:delete", "app:info"];

function createWindow(Electron, options = {}) {
  const { BrowserWindow } = Electron;
  // Secure webPreferences: no Node access in the renderer, isolated world,
  // sandboxed renderer, and webSecurity stays enabled (never disabled).
  const win = new BrowserWindow({
    width: options.width || DEFAULT_WIDTH,
    height: options.height || DEFAULT_HEIGHT,
    webPreferences: {
      preload: options.preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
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

// Register only the whitelisted IPC channels; arbitrary file reads are gone.
function registerIpc(ipcMain, store, options = {}) {
  ipcMain.handle("notes:list", async () => store.list());
  ipcMain.handle("notes:save", async (event, payload) => store.save(payload));
  ipcMain.handle("notes:delete", async (event, id) => store.remove(id));
  ipcMain.handle("app:info", async () => ({
    name: "DeskNotes",
    platform: options.platform || process.platform,
  }));
  return ALLOWED_CHANNELS.slice();
}

// Only https: URLs may be handed to the OS shell; everything else throws.
function openExternal(shell, url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Blocked non-https URL: ${url}`);
  }
  return shell.openExternal(url);
}

function buildMenu(platform, options = {}) {
  const send = options.send || (() => {});
  const newNote = { label: "New Note", accelerator: "CommandOrControl+N", click: () => send("new") };
  const save = { label: "Save", accelerator: "CommandOrControl+S", click: () => send("save") };
  const fileSubmenu = [newNote, save];

  if (platform === "darwin") {
    // macOS keeps the app menu and omits Quit from File (Cmd+Q lives in appMenu).
    return [
      { role: "appMenu" },
      { label: "File", submenu: fileSubmenu },
    ];
  }

  // win32 / linux: no leading appMenu, File includes Quit.
  return [
    { label: "File", submenu: [...fileSubmenu, { label: "Quit", role: "quit" }] },
  ];
}

function setupAppLifecycle(app, createMainWindow, options = {}) {
  const platform = options.platform || process.platform;
  app.on("window-all-closed", () => {
    // macOS convention: stay alive until Cmd+Q even with no windows.
    if (platform !== "darwin") {
      app.quit();
    }
  });
  if (typeof app.on === "function") {
    app.on("activate", () => {
      if (typeof createMainWindow === "function") {
        createMainWindow();
      }
    });
  }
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
