"use strict";
/**
 * tests/adaptation.test.js
 *
 * 覆盖 desknotes 桌面端核心的跨平台适配与安全默认值：
 *   1. win32 / darwin / linux 三平台路径解析，含 XDG 目录、缺环境变量与未知平台抛错；
 *   2. 存储的路径穿越、id / 字段长度校验、排序、布尔 remove 与原子写；
 *   3. 窗口 webPreferences 加固、外链仅 https、IPC 通道白名单、preload 窄接口、
 *      菜单与生命周期的平台差异。
 *
 * 仅使用 Node 内置模块（node:test / node:assert），不联网、不安装依赖。
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

/* ------------------------------------------------------------------ */
/* Electron 测试桩：拦截 require("electron")，使 src/main.js 与        */
/* src/preload.js 可以在无 Electron 运行时的环境中加载与被断言。      */
/* ------------------------------------------------------------------ */

function createElectronStub() {
  const state = {
    windows: [],
    exposed: null,
    invoked: [],
    menus: [],
    applicationMenu: null,
  };

  class BrowserWindow {
    constructor(options) {
      this.options = options || {};
      this.loadedTarget = null;
      state.windows.push(this);
    }
    loadFile(file) {
      this.loadedTarget = file;
      return Promise.resolve();
    }
    loadURL(url) {
      this.loadedTarget = url;
      return Promise.resolve();
    }
    on() {}
    once() {}
    show() {}
    close() {}
    destroy() {}
  }

  const Menu = {
    buildFromTemplate(template) {
      const menu = { template: template };
      state.menus.push(menu);
      return menu;
    },
    setApplicationMenu(menu) {
      state.applicationMenu = menu;
    },
  };

  const stub = {
    BrowserWindow: BrowserWindow,
    Menu: Menu,
    app: {
      on() {},
      once() {},
      quit() {},
      getPath() { return ""; },
      getName() { return "DeskNotes"; },
      whenReady() { return Promise.resolve(); },
    },
    ipcMain: {
      handle() {},
      on() {},
      removeHandler() {},
    },
    shell: {
      openExternal() { return Promise.resolve(); },
    },
    dialog: {},
    contextBridge: {
      exposeInMainWorld(name, api) {
        state.exposed = { name: name, api: api };
      },
    },
    ipcRenderer: {
      invoke(channel) {
        const args = Array.prototype.slice.call(arguments, 1);
        state.invoked.push({ channel: channel, args: args });
        return Promise.resolve(null);
      },
    },
    _state: state,
  };

  return stub;
}

const electronStub = createElectronStub();

// 拦截 "electron" 模块解析；保持安装直到本测试文件结束，
// 以兼容在函数内部延迟 require("electron") 的实现。
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "electron") {
    return electronStub;
  }
  return originalLoad.apply(this, arguments);
};

const paths = require("../src/paths");
const main = require("../src/main");
const preloadModule = require("../src/preload");
const StoreModule = require("../src/store");

const resolveDataDir = paths.resolveDataDir;
const resolveLogFile = paths.resolveLogFile;
const resolveConfigFile = paths.resolveConfigFile;

/* ------------------------------------------------------------------ */
/* 工具函数                                                            */
/* ------------------------------------------------------------------ */

/** 构造临时目录，测试结束后自行清理。 */
function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix || "desknotes-test-"));
}

/** 兼容 class / 工厂函数两种 store 导出形式。 */
function createStore(dir) {
  const Factory = typeof StoreModule === "function"
    ? StoreModule
    : (StoreModule.Store || StoreModule.createStore || StoreModule.NotesStore);
  assert.ok(typeof Factory === "function", "src/store.js 应导出 store 构造器或工厂");
  try {
    return new Factory(dir);
  } catch (err) {
    return Factory(dir);
  }
}

/** 从 buildMenu 的返回值中取出菜单模板（兼容裸数组 / Menu 对象）。 */
function menuTemplate(result) {
  if (Array.isArray(result)) {
    return result;
  }
  if (result && Array.isArray(result.template)) {
    return result.template;
  }
  if (result && Array.isArray(result.items)) {
    return result.items;
  }
  const state = electronStub._state;
  const lastMenu = state.menus[state.menus.length - 1];
  if (lastMenu && Array.isArray(lastMenu.template)) {
    return lastMenu.template;
  }
  if (state.applicationMenu && Array.isArray(state.applicationMenu.template)) {
    return state.applicationMenu.template;
  }
  return null;
}

/** 构建菜单并取出模板。 */
function buildTemplate(platform, options) {
  const tpl = menuTemplate(main.buildMenu(platform, options));
  assert.ok(Array.isArray(tpl), "buildMenu 应返回菜单模板");
  return tpl;
}

/** 在模板中定位 File 菜单。 */
function findFileMenu(tpl) {
  const file = tpl.find(function (item) {
    return item && typeof item.label === "string" && /file/i.test(item.label);
  });
  assert.ok(file, "菜单模板应包含 File 菜单");
  assert.ok(Array.isArray(file.submenu), "File 菜单应包含子菜单");
  return file;
}

/** 记录 send 调用的假回调。 */
function sendRecorder() {
  const sent = [];
  return {
    sent: sent,
    send: function (message) { sent.push(message); },
  };
}

/** 构造只记录通道注册的假 ipcMain。 */
function fakeIpcMain() {
  const channels = new Map();
  return {
    channels: channels,
    handle: function (channel, handler) { channels.set(channel, handler); },
    on: function (channel, handler) { channels.set(channel, handler); },
    removeHandler: function (channel) { channels.delete(channel); },
  };
}

/** 构造只记录 quit 次数的假 app。 */
function fakeApp() {
  const handlers = {};
  const state = { quitCount: 0 };
  return {
    state: state,
    handlers: handlers,
    on: function (event, handler) { handlers[event] = handler; },
    once: function (event, handler) { handlers[event] = handler; },
    quit: function () { state.quitCount += 1; },
  };
}

/** 兼容同步抛错与返回 rejected Promise 两种拒绝形式。 */
async function assertRejects(action, message) {
  let rejected = false;
  try {
    const result = action();
    if (result && typeof result.then === "function") {
      await result;
    }
  } catch (err) {
    rejected = true;
  }
  assert.ok(rejected, message);
}

/* ================================================================== */
/* 1. 跨平台路径                                                       */
/* ================================================================== */

test("paths: win32 使用 APPDATA 与反斜杠路径", function () {
  const dir = resolveDataDir("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {});
  assert.strictEqual(dir, "C:\\Users\\amy\\AppData\\Roaming\\DeskNotes");
});

test("paths: win32 归一化为反斜杠分隔符", function () {
  const dir = resolveDataDir("win32", { APPDATA: "C:/Users/amy/AppData/Roaming" }, {});
  assert.strictEqual(dir, "C:\\Users\\amy\\AppData\\Roaming\\DeskNotes");
});

test("paths: win32 缺 APPDATA 时回退到 app.appData", function () {
  const dir = resolveDataDir("win32", {}, { appData: "D:\\Roaming" });
  assert.strictEqual(dir, "D:\\Roaming\\DeskNotes");
});

test("paths: win32 缺 APPDATA 与 app.appData 时抛错", function () {
  assert.throws(function () { resolveDataDir("win32", {}, {}); });
  assert.throws(function () { resolveDataDir("win32", {}, undefined); });
});

test("paths: darwin 使用 ~/Library/Application Support", function () {
  const dir = resolveDataDir("darwin", { HOME: "/Users/amy" }, {});
  assert.strictEqual(dir, "/Users/amy/Library/Application Support/DeskNotes");
  assert.throws(function () { resolveDataDir("darwin", {}, {}); });
});

test("paths: linux 优先 XDG_DATA_HOME", function () {
  const dir = resolveDataDir("linux", {
    XDG_DATA_HOME: "/home/amy/.local/share",
    HOME: "/home/amy",
  }, {});
  assert.strictEqual(dir, "/home/amy/.local/share/desknotes");
});

test("paths: linux 回退 HOME/.local/share", function () {
  const dir = resolveDataDir("linux", { HOME: "/home/amy" }, {});
  assert.strictEqual(dir, "/home/amy/.local/share/desknotes");
});

test("paths: linux 缺 HOME 与 XDG_DATA_HOME 时抛错", function () {
  assert.throws(function () { resolveDataDir("linux", {}, {}); });
});

test("paths: 未知平台名抛错", function () {
  assert.throws(function () { resolveDataDir("freebsd", { HOME: "/home/amy" }, {}); });
  assert.throws(function () { resolveLogFile("freebsd", { HOME: "/home/amy" }, {}); });
  assert.throws(function () { resolveConfigFile("freebsd", { HOME: "/home/amy" }, {}); });
});

test("paths: 日志文件位于数据目录 logs/desknotes.log", function () {
  assert.strictEqual(
    resolveLogFile("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {}),
    "C:\\Users\\amy\\AppData\\Roaming\\DeskNotes\\logs\\desknotes.log"
  );
  assert.strictEqual(
    resolveLogFile("darwin", { HOME: "/Users/amy" }, {}),
    "/Users/amy/Library/Application Support/DeskNotes/logs/desknotes.log"
  );
  assert.strictEqual(
    resolveLogFile("linux", { HOME: "/home/amy" }, {}),
    "/home/amy/.local/share/desknotes/logs/desknotes.log"
  );
});

test("paths: win32 / darwin 配置文件位于数据目录", function () {
  assert.strictEqual(
    resolveConfigFile("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {}),
    "C:\\Users\\amy\\AppData\\Roaming\\DeskNotes\\config.json"
  );
  assert.strictEqual(
    resolveConfigFile("darwin", { HOME: "/Users/amy" }, {}),
    "/Users/amy/Library/Application Support/DeskNotes/config.json"
  );
});

test("paths: linux 配置文件使用 XDG_CONFIG_HOME", function () {
  assert.strictEqual(
    resolveConfigFile("linux", { XDG_CONFIG_HOME: "/home/amy/.config", HOME: "/home/amy" }, {}),
    "/home/amy/.config/desknotes/config.json"
  );
  assert.strictEqual(
    resolveConfigFile("linux", { HOME: "/home/amy" }, {}),
    "/home/amy/.config/desknotes/config.json"
  );
});

test("paths: linux 缺配置环境变量时抛错", function () {
  assert.throws(function () { resolveConfigFile("linux", {}, {}); });
});

/* ================================================================== */
/* 2. 存储加固                                                         */
/* ================================================================== */

test("store: save/read/remove 校验 id，路径穿越被拒绝", function () {
  const root = tempDir("desknotes-store-");
  const dir = path.join(root, "data");
  const store = createStore(dir);

  const badIds = ["../evil", "..", "a/b", "a\\b", "a b", "note.id", "", "a".repeat(33), "笔记"];
  badIds.forEach(function (id) {
    assert.throws(function () { store.save({ id: id, title: "t", content: "c" }); },
      "save 应拒绝非法 id: " + JSON.stringify(id));
    assert.throws(function () { store.read(id); },
      "read 应拒绝非法 id: " + JSON.stringify(id));
    assert.throws(function () { store.remove(id); },
      "remove 应拒绝非法 id: " + JSON.stringify(id));
  });

  // 目录之外不得出现任何被创建/删除的文件。
  const entries = fs.existsSync(root) ? fs.readdirSync(root) : [];
  entries.forEach(function (entry) {
    assert.ok(entry === "data", "目录外不应产生条目: " + entry);
  });
  assert.ok(!fs.existsSync(path.join(root, "evil")), "穿越 id 不应写出目录");
});

test("store: 合法 id 可保存与读取", function () {
  const dir = tempDir("desknotes-store-");
  const store = createStore(dir);

  const saved = store.save({ id: "Note-1_2", title: "标题", content: "正文" });
  assert.deepStrictEqual(saved, { id: "Note-1_2", title: "标题", content: "正文" });

  const loaded = store.read("Note-1_2");
  assert.ok(loaded, "保存后应可读取");
  assert.strictEqual(loaded.id, "Note-1_2");
  assert.strictEqual(loaded.title, "标题");
});

test("store: save 校验字段类型与长度上限", function () {
  const dir = tempDir("desknotes-store-");
  const store = createStore(dir);

  assert.throws(function () { store.save(null); });
  assert.throws(function () { store.save(undefined); });
  assert.throws(function () { store.save("note"); });
  assert.throws(function () { store.save([]); });
  assert.throws(function () { store.save({ title: "t", content: "c" }); });
  assert.throws(function () { store.save({ id: "n1" }); });
  assert.throws(function () { store.save({ id: "n1", title: "t" }); });
  assert.throws(function () { store.save({ id: "n1", title: 1, content: "c" }); });
  assert.throws(function () { store.save({ id: "n1", title: "t", content: null }); });
  assert.throws(function () { store.save({ id: "n1", title: "x".repeat(201), content: "c" }); });
  assert.throws(function () { store.save({ id: "n1", title: "t", content: "x".repeat(20001) }); });

  assert.doesNotThrow(function () {
    store.save({ id: "n1", title: "x".repeat(200), content: "y".repeat(20000) });
  });
});

test("store: save 返回仅含 id/title/content 的规范化对象", function () {
  const dir = tempDir("desknotes-store-");
  const store = createStore(dir);
  const saved = store.save({ id: "n1", title: "t", content: "c", extra: "drop", tags: ["x"] });
  assert.deepStrictEqual(Object.keys(saved).sort(), ["content", "id", "title"]);
  assert.deepStrictEqual(saved, { id: "n1", title: "t", content: "c" });
});

test("store: list 按
