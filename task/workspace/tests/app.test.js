"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createElectronMock } = require("./helpers/mock-electron");
const { NotesStore } = require("../src/store");
const { resolveDataDir } = require("../src/paths");
const {
  createWindow,
  registerIpc,
  openExternal,
  buildMenu,
  setupAppLifecycle,
} = require("../src/main");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "desknotes-test-"));
}

test("store saves and lists a note", () => {
  const dir = tmpDir();
  const store = new NotesStore(dir);
  store.save({ id: "n1", title: "Hello", content: "World" });
  const notes = store.list();
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, "Hello");
});

test("store removes a note", () => {
  const dir = tmpDir();
  const store = new NotesStore(dir);
  store.save({ id: "n1", title: "A", content: "a" });
  store.remove("n1");
  assert.deepEqual(store.list(), []);
});

test("store returns empty list for a fresh directory", () => {
  const store = new NotesStore(tmpDir());
  assert.deepEqual(store.list(), []);
});

test("store overwrites an existing note", () => {
  const dir = tmpDir();
  const store = new NotesStore(dir);
  store.save({ id: "n1", title: "A", content: "one" });
  store.save({ id: "n1", title: "A", content: "two" });
  const notes = store.list();
  assert.equal(notes.length, 1);
  assert.equal(notes[0].content, "two");
});

test("paths resolves a directory ending with the app folder", () => {
  const dir = resolveDataDir("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {});
  assert.ok(dir.endsWith("DeskNotes"));
});

test("menu has File menu with New Note and Save items", () => {
  const template = buildMenu("win32", { appName: "DeskNotes" });
  const fileMenu = template.find((item) => item.label === "File");
  assert.ok(fileMenu);
  const labels = fileMenu.submenu.map((item) => item.label);
  assert.ok(labels.includes("New Note"));
  assert.ok(labels.includes("Save"));
});

test("menu items carry accelerators", () => {
  const template = buildMenu("linux", { appName: "DeskNotes" });
  const fileMenu = template.find((item) => item.label === "File");
  const newItem = fileMenu.submenu.find((item) => item.label === "New Note");
  assert.ok(typeof newItem.accelerator === "string" && newItem.accelerator.length > 0);
});

test("openExternal forwards https urls", async () => {
  const mock = createElectronMock();
  await openExternal(mock.electron.shell, "https://example.com/docs");
  assert.deepEqual(mock.externalCalls, ["https://example.com/docs"]);
});

test("createWindow applies default dimensions", () => {
  const mock = createElectronMock();
  const win = createWindow(mock.electron, { preloadPath: "/app/preload.js" });
  assert.equal(mock.windows.length, 1);
  assert.equal(win.opts.width, 1024);
  assert.equal(win.opts.height, 720);
});

test("app:info reports the app name", async () => {
  const mock = createElectronMock();
  const store = new NotesStore(tmpDir());
  registerIpc(mock.electron.ipcMain, store);
  const info = await mock.electron.ipcMain.invoke("app:info");
  assert.equal(info.name, "DeskNotes");
});
