"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const { createElectronMock } = require("./helpers/mock-electron");
const { NotesStore } = require("../src/store");
const paths = require("../src/paths");
const main = require("../src/main");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "desknotes-adapt-"));
}

function loadPreload(electronMock) {
  const file = path.join(__dirname, "..", "src", "preload.js");
  const original = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === "electron") return electronMock;
    return original.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(file)];
    return require(file);
  } finally {
    Module._load = original;
  }
}

test("paths: darwin uses Library/Application Support", () => {
  assert.equal(
    paths.resolveDataDir("darwin", { HOME: "/Users/amy" }, {}),
    "/Users/amy/Library/Application Support/DeskNotes"
  );
  assert.equal(
    paths.resolveConfigFile("darwin", { HOME: "/Users/amy" }, {}),
    "/Users/amy/Library/Application Support/DeskNotes/config.json"
  );
});

test("paths: linux honors XDG variables with fallbacks", () => {
  assert.equal(
    paths.resolveDataDir("linux", { HOME: "/home/amy" }, {}),
    "/home/amy/.local/share/desknotes"
  );
  assert.equal(
    paths.resolveDataDir("linux", { HOME: "/home/amy", XDG_DATA_HOME: "/data" }, {}),
    "/data/desknotes"
  );
  assert.equal(
    paths.resolveConfigFile("linux", { HOME: "/home/amy", XDG_CONFIG_HOME: "/cfg" }, {}),
    "/cfg/desknotes/config.json"
  );
  assert.equal(
    paths.resolveLogFile("linux", { HOME: "/home/amy" }, {}),
    "/home/amy/.local/share/desknotes/logs/desknotes.log"
  );
});

test("paths: win32 uses APPDATA with backslashes", () => {
  assert.equal(
    paths.resolveDataDir("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {}),
    "C:\\Users\\amy\\AppData\\Roaming\\DeskNotes"
  );
  assert.equal(
    paths.resolveLogFile("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {}),
    "C:\\Users\\amy\\AppData\\Roaming\\DeskNotes\\logs\\desknotes.log"
  );
  assert.throws(() => paths.resolveDataDir("plan9", { HOME: "/x" }, {}));
});

test("store rejects traversal ids and oversized notes", () => {
  const base = tmpDir();
  const dir = path.join(base, "store");
  const store = new NotesStore(dir);
  assert.throws(() => store.save({ id: "../evil", title: "x", content: "y" }));
  assert.throws(() => store.save({ id: "a/b", title: "x", content: "y" }));
  assert.throws(() => store.save({ id: "ok", title: "x".repeat(201), content: "y" }));
  assert.throws(() => store.save({ id: "ok", title: "x", content: "y".repeat(20001) }));
  assert.equal(fs.existsSync(path.join(base, "evil.json")), false);
  assert.deepEqual(store.list(), []);
});

test("store lists notes sorted by id and remove reports existence", () => {
  const store = new NotesStore(tmpDir());
  store.save({ id: "b-note", title: "B", content: "2" });
  store.save({ id: "a-note", title: "A", content: "1" });
  assert.deepEqual(store.list().map((n) => n.id), ["a-note", "b-note"]);
  assert.equal(store.remove("a-note"), true);
  assert.equal(store.remove("a-note"), false);
  assert.ok(fs.existsSync(store.indexFile));
});

test("window uses hardened webPreferences", () => {
  const mock = createElectronMock();
  const win = main.createWindow(mock.electron, { preloadPath: "/app/preload.js" });
  const prefs = win.opts.webPreferences;
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.sandbox, true);
  assert.notEqual(prefs.webSecurity, false);
  assert.equal(prefs.preload, "/app/preload.js");
});

test("openExternal only allows https", async () => {
  const mock = createElectronMock();
  await main.openExternal(mock.electron.shell, "https://example.com/a");
  assert.deepEqual(mock.externalCalls, ["https://example.com/a"]);
  for (const bad of ["http://example.com", "file:///etc/passwd", "javascript:alert(1)",
    "ftp://example.com/x", "not a url"]) {
    assert.throws(() => main.openExternal(mock.electron.shell, bad));
  }
  assert.equal(mock.externalCalls.length, 1);
});

test("IPC surface only exposes whitelisted channels", async () => {
  const mock = createElectronMock();
  const store = new NotesStore(tmpDir());
  main.registerIpc(mock.electron.ipcMain, store, { platform: "linux" });
  const channels = mock.electron.ipcMain.channels().slice().sort();
  assert.deepEqual(channels, ["app:info", "notes:delete", "notes:list", "notes:save"]);
  const info = await mock.electron.ipcMain.invoke("app:info");
  assert.deepEqual(info, { name: "DeskNotes", platform: "linux" });
  await assert.rejects(() => mock.electron.ipcMain.invoke("notes:save", { id: "../x", title: "t", content: "c" }));
});

test("preload exposes only narrow note methods", async () => {
  const mock = createElectronMock();
  loadPreload(mock.electron);
  const api = mock.exposed.desknotes;
  assert.ok(api);
  assert.deepEqual(Object.keys(api).slice().sort(), ["appInfo", "deleteNote", "listNotes", "saveNote"]);
  assert.equal(api.require, undefined);
  assert.equal(api.invoke, undefined);
  const store = new NotesStore(tmpDir());
  main.registerIpc(mock.electron.ipcMain, store);
  api.saveNote({ id: "n1", title: "T", content: "C" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(mock.ipcCalls[0][0], "notes:save");
  const notes = await api.listNotes();
  assert.equal(notes.length, 1);
  assert.equal(mock.ipcCalls[1][0], "notes:list");
});

test("menu adapts to platform and uses CommandOrControl accelerators", () => {
  const calls = [];
  const darwin = main.buildMenu("darwin", { send: (x) => calls.push(x) });
  assert.equal(darwin[0].role, "appMenu");
  const file = darwin.find((item) => item.label === "File");
  const labels = file.submenu.map((item) => item.label);
  assert.deepEqual(labels, ["New Note", "Save"]);
  const accels = file.submenu.map((item) => item.accelerator);
  assert.deepEqual(accels, ["CommandOrControl+N", "CommandOrControl+S"]);
  file.submenu[0].click();
  file.submenu[1].click();
  assert.deepEqual(calls, ["new", "save"]);

  for (const platform of ["win32", "linux"]) {
    const template = main.buildMenu(platform, {});
    assert.equal(template[0].role, undefined);
    const fileMenu = template.find((item) => item.label === "File");
    const quit = fileMenu.submenu.find((item) => item.role === "quit");
    assert.ok(quit);
  }
});

test("lifecycle keeps app alive on darwin when windows close", () => {
  const mock = createElectronMock();
  let created = 0;
  main.setupAppLifecycle(mock.electron.app, () => { created += 1; }, { platform: "darwin" });
  mock.electron.app.emit("window-all-closed");
  assert.equal(mock.electron.app.quitCalls(), 0);
  mock.electron.app.emit("activate");
  assert.equal(created, 1);

  const mock2 = createElectronMock();
  main.setupAppLifecycle(mock2.electron.app, () => {}, { platform: "linux" });
  mock2.electron.app.emit("window-all-closed");
  assert.equal(mock2.electron.app.quitCalls(), 1);
});
