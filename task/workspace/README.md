# desknotes — Electron 桌面端笔记应用

`desknotes` 是一个最小的 Electron 笔记应用核心（主进程、preload 桥、数据存储、平台路径），
纯 JavaScript（Node 22 标准库），**不依赖任何 npm 第三方包**；测试使用 Node 内置
`node:test` 运行器与一个本地 `electron` 模拟器（`tests/helpers/mock-electron.js`），
因此无需安装 Electron 二进制或联网即可运行。

## 目录

- `src/paths.js`：各平台数据/日志/配置文件路径解析
- `src/store.js`：笔记 JSON 文件存储（`NotesStore`）
- `src/main.js`：窗口创建、IPC 注册、外部链接、菜单、应用生命周期
- `src/preload.js`：通过 `contextBridge` 向渲染进程暴露安全 API
- `tests/app.test.js`：公开测试（10 个，`node --test`）

## 当前接口

```js
const { resolveDataDir, resolveLogFile, resolveConfigFile } = require("./src/paths");
const { NotesStore } = require("./src/store");
const { createWindow, registerIpc, openExternal, buildMenu, setupAppLifecycle } = require("./src/main");
```

- `NotesStore(dir)`：`list()`、`save(note)`、`remove(id)`、`read(id)`；note 形如
  `{ id, title, content }`，索引文件为 `<dir>/notes.json`，每条笔记为 `<dir>/<id>.json`。
- `createWindow(Electron, options)`：用 `new Electron.BrowserWindow(opts)` 创建窗口。
- `registerIpc(ipcMain, store)`：注册 `notes:list`、`notes:save`、`notes:delete`、`app:info`。
- `openExternal(shell, url)`：调用 `shell.openExternal(url)`。
- `buildMenu(platform, options)`：返回 Electron 菜单模板数组，`options.send(text)` 用于派发菜单动作。
- `setupAppLifecycle(app, createWindow, options)`：注册 `window-all-closed` 等生命周期事件。

## 测试

```bash
node --test
```
