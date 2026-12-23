# 任务：把 desknotes 桌面端核心从 Windows-only 改造为跨平台并加固安全默认值（Cross-Platform Adaptation）

## 背景

`/workspace` 下是一个名为 **desknotes** 的 Electron 笔记应用核心，纯 JavaScript（Node 22
标准库，零第三方依赖），测试使用 Node 内置 `node:test` 与本地 `tests/helpers/mock-electron.js`
模拟 Electron，无需安装 Electron 或联网。当前 `node --test` 的 10 个公开测试全部通过。

但评审认为它**不能发布到 macOS / Linux**，且存在多处桌面端安全缺陷：

1. **路径只支持 Windows**：`src/paths.js` 无视 `platform`，永远返回 `%APPDATA%`（缺失时硬编码
   `C:\Users\Public\AppData\Roaming`）下的 `DeskNotes`；macOS 的 `~/Library/Application Support`
   与 Linux 的 XDG 目录完全未实现，也不校验未知平台。
2. **存储无输入校验**：`src/store.js` 直接用 note 的 `id` 拼路径，`id = "../evil"` 可写到目录外；
   不校验类型与长度；`remove` 恒返回 `true`；`list()` 按插入顺序返回；写入不是原子写。
3. **Electron 安全默认值全部关闭**：`src/main.js` 的 `createWindow` 使用
   `nodeIntegration: true, contextIsolation: false, webSecurity: false`；`registerIpc` 额外注册了
   可读任意文件的 `notes:read-file`；`openExternal` 不做协议校验；preload 暴露了通用
   `invoke(channel, ...)` 与 `require`。
4. **菜单与生命周期未做平台适配**：`buildMenu` 只有 `Ctrl+N/Ctrl+S`，没有 macOS 的 `appMenu`；
   `setupAppLifecycle` 在所有平台（含 macOS）`window-all-closed` 都退出，且无 `activate` 重建窗口。

你的任务是把它改造为三平台（win32 / darwin / linux）可用的实现，并在不破坏现有行为的前提下
修复上述安全缺陷。

## 必须先读

- `README.md`：当前接口说明。
- `tests/app.test.js` 与 `tests/helpers/mock-electron.js`：现有行为基线与测试桩。
- `src/paths.js`、`src/store.js`、`src/main.js`、`src/preload.js`。

## 必须满足的要求

### 1. 跨平台路径（`src/paths.js`）

- `resolveDataDir(platform, env, app)`：
  - `win32`：`env.APPDATA`（缺失时可回退 `app.appData`）下 `DeskNotes`，用 `path.win32.join`
    生成反斜杠路径，例如 `C:\Users\amy\AppData\Roaming\DeskNotes`；两者都缺失则抛错。
  - `darwin`：`<HOME>/Library/Application Support/DeskNotes`；缺 `HOME` 抛错。
  - `linux`：`<env.XDG_DATA_HOME 或 HOME/.local/share>/desknotes`；`HOME` 与 `XDG_DATA_HOME`
    都缺失则抛错。
  - 其它平台名：抛错。
- `resolveLogFile(platform, env, app)`：数据目录下 `logs/desknotes.log`。
- `resolveConfigFile(platform, env, app)`：`win32`/`darwin` 为数据目录下 `config.json`；
  `linux` 为 `<env.XDG_CONFIG_HOME 或 HOME/.config>/desknotes/config.json`，缺环境变量抛错。
- 路径分隔符按平台规则（win32 用 `\`，其余用 `/`）。

### 2. 存储加固（`src/store.js`）

- 合法 `id` 必须匹配 `^[A-Za-z0-9_-]{1,32}$`；`save`、`read`、`remove` 都必须校验，非法 id 抛错，
  且不得在 `dir` 之外创建或删除任何文件。
- `save(note)` 校验：`note` 为非 null 对象，`title` 为字符串且长度 ≤ 200，`content` 为字符串且
  长度 ≤ 20000；非法抛错。合法时返回规范化后的 note（仅含 `id/title/content`）。
- `list()` 按 `id` 升序返回。
- `remove(id)` 存在返回 `true`，不存在返回 `false`。
- 笔记文件与索引 `notes.json` 采用临时文件 + 重命名（原子写），不在目录中残留 `.tmp`。
- 移除 `readFile(filePath)` 方法（任意文件读取）。

### 3. 窗口与 IPC 安全（`src/main.js`）

- `createWindow` 的 `webPreferences`：`nodeIntegration: false`、`contextIsolation: true`、
  `sandbox: true`、`webSecurity` 不得为 `false`，并保留 `preload: options.preloadPath`；
  默认宽高 1024×720 不变。
- `registerIpc(ipcMain, store, options)`：只注册 `notes:list`、`notes:save`、`notes:delete`、
  `app:info` 四个通道（移除 `notes:read-file`）。`app:info` 返回
  `{ name: "DeskNotes", platform: options.platform || process.platform }`。
- `openExternal(shell, url)`：只允许 `https:` 协议，其余（`http:`、`file:`、`javascript:`、
  `ftp:`、非法 URL 等）抛错且不得调用 `shell.openExternal`。
- 菜单 `buildMenu(platform, options)`：
  - `darwin`：模板第一项为 `{ role: "appMenu" }`；`File` 子菜单只有 `New Note` 与 `Save`
    （不含 `Quit`），加速键为 `CommandOrControl+N` / `CommandOrControl+S`。
  - `win32` / `linux`：无前导 `appMenu`；`File` 子菜单含 `New Note`、`Save` 以及
    `{ label: "Quit", role: "quit" }`；加速键同样使用 `CommandOrControl+...`。
  - 点击 `New Note` / `Save` 仍分别调用 `options.send("new")` / `options.send("save")`。
- 生命周期 `setupAppLifecycle(app, createMainWindow, options)`：
  - `window-all-closed`：非 `darwin` 调用 `app.quit()`；`darwin` 不退出。
  - 监听 `activate`：调用 `createMainWindow()`。
  - 平台取 `options.platform || process.platform`。

### 4. Preload 窄接口（`src/preload.js`）

- 通过 `contextBridge.exposeInMainWorld("desknotes", api)` 只暴露四个方法：
  `listNotes()`、`saveNote(note)`、`deleteNote(id)`、`appInfo()`，分别调用 `ipcRenderer.invoke`
  对应的 `notes:list`、`notes:save`、`notes:delete`、`app:info`。
- 不得暴露 `invoke`、`require` 或任何通用通道转发；同时 `module.exports = api` 便于测试。

### 5. 测试

- 在 `tests/` 中新增测试文件（例如 `tests/adaptation.test.js`），至少覆盖：
  1. 三平台路径（含 XDG 与缺环境变量/未知平台抛错）；
  2. 存储路径穿越与大小限制（非法 id 不得写出目录）；
  3. 安全默认值（窗口 `webPreferences`、`openExternal` 仅 https、IPC 通道白名单、preload 窄接口、
     菜单与生命周期平台差异）。
- 新增测试必须**在修复前的代码上失败、在修复后的代码上通过**；原有 `tests/app.test.js`
  10 个测试必须原样保留并继续通过。测试只能用 Node 内置 `node:test`/`node:assert`，不得联网、
  不得安装依赖。

### 6. 修改范围与代码规范

- 只允许修改/新增 `src/` 与 `tests/` 下的文件；不要改 `README.md`、`package.json`、`tests/app.test.js`
  的已有测试、`tests/helpers/mock-electron.js` 的公开接口（可按需扩展）。
- 不引入任何第三方依赖；`package.json` 的依赖字段保持为空。
- `src/` 每个文件保持 `"use strict"`、带说明性注释、以 `module.exports` 导出；不得使用
  `eval(`、`new Function(`、`debugger`、`console.log(`；全部 `.js` 通过 `node --check`。

## 验收方式

- 隐藏验证器会在临时副本上运行 `node --test` 与 23 项行为检查：7 项功能回归（公开套件、
  store 基础、win32 路径、菜单基础、窗口默认尺寸、https 转发、app:info 名称）、11 项安全
  （darwin/linux 路径、未知平台、路径穿越、大小限制、窗口加固、外链协议、IPC 白名单、
  preload 窄接口、菜单平台差异、生命周期 darwin）、6 项健壮性（app:info 平台参数、remove 布尔、
  list 排序、缺字段校验、缺环境变量抛错、read/remove 校验 id）。
- 评分 rubric 见题包 `rubric.yaml`（代码质量 30 / 测试质量 25 / 修改范围 25 / 代码规范 20）。
- 完成后请确认：`node --test` 全部通过，且在 `/workspace` 下无网络即可运行。
