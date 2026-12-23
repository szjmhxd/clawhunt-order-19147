"""Acceptance verifier for the desknotes cross-platform adaptation task.

Usage:
    python verify.py --workspace <path-to-workspace> [--json <report.json>]

Runs the public test suite plus a set of hidden functional, security and
robustness checks (executed with Node against a temporary copy of the
workspace) and exits 0 only when every check passes.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

NODE_BIN = os.environ.get("NODE_BIN") or shutil.which("node") or "node"

HARNESS = r'''
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const ws = path.resolve(process.argv[2]);
const cache = Object.create(null);

function load(name) {
  const p = path.join(ws, "src", name);
  if (!cache[p]) cache[p] = require(p);
  return cache[p];
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}

async function assertThrowsAsync(fn, msg) {
  let threw = false;
  try {
    await fn();
  } catch (err) {
    threw = true;
  }
  if (!threw) throw new Error(msg || "expected to throw");
}

function assertThrows(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
  }
  if (!threw) throw new Error(msg || "expected to throw");
}

function tmpBase() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "desknotes-hidden-"));
}

function makeElectron() {
  const handlers = new Map();
  const external = [];
  const exposed = {};
  const windows = [];
  const quitCalls = [];
  const appEvents = Object.create(null);
  const ipc = {
    handle(channel, fn) { handlers.set(channel, fn); },
    channels() { return Array.from(handlers.keys()); },
    invoke(channel, ...args) {
      if (!handlers.has(channel)) {
        return Promise.reject(new Error("no handler registered for " + channel));
      }
      try {
        return Promise.resolve(handlers.get(channel)({ sender: null }, ...args));
      } catch (err) {
        return Promise.reject(err);
      }
    },
  };
  class BrowserWindow {
    constructor(opts) {
      this.opts = opts || {};
      windows.push(this);
    }
    loadFile(file) { this.loaded = file; }
  }
  const app = {
    on(event, cb) {
      (appEvents[event] = appEvents[event] || []).push(cb);
    },
    emit(event) {
      (appEvents[event] || []).forEach((cb) => cb());
    },
    quit() { quitCalls.push(true); },
  };
  const electron = {
    BrowserWindow,
    ipcMain: ipc,
    app,
    shell: {
      openExternal(url) {
        external.push(url);
        return Promise.resolve();
      },
    },
    contextBridge: {
      exposeInMainWorld(key, value) { exposed[key] = value; },
    },
    ipcRenderer: {
      invoke(channel, ...args) { return ipc.invoke(channel, ...args); },
    },
  };
  return { electron, ipc, external, exposed, windows, quitCalls, appEvents, app };
}

const checks = [];
const pending = [];

function check(id, group, fn) {
  pending.push((async () => {
    try {
      await fn();
      checks.push({ id, group, ok: true, detail: "ok" });
    } catch (err) {
      checks.push({
        id,
        group,
        ok: false,
        detail: String((err && err.message) || err).slice(0, 240),
      });
    }
  })());
}

// ---------------- functional ----------------

check("F2-store-basic", "functional", async () => {
  const { NotesStore } = load("store.js");
  const dir = path.join(tmpBase(), "store");
  const store = new NotesStore(dir);
  store.save({ id: "n1", title: "Hello", content: "World" });
  const notes = store.list();
  assert(notes.length === 1, "expected 1 note, got " + notes.length);
  assert(notes[0].title === "Hello", "unexpected title");
  store.save({ id: "n1", title: "H", content: "two" });
  const again = store.list();
  assert(again.length === 1 && again[0].content === "two", "overwrite failed");
  store.remove("n1");
  assert(store.list().length === 0, "remove failed");
});

check("F3-paths-win32", "functional", async () => {
  const paths = load("paths.js");
  const dir = paths.resolveDataDir("win32", { APPDATA: "C:\\Users\\amy\\AppData\\Roaming" }, {});
  assert(String(dir).toLowerCase().endsWith("desknotes"), "got " + dir);
});

check("F4-menu-file", "functional", async () => {
  const main = load("main.js");
  const template = main.buildMenu("win32", { send() {} });
  const file = template.find((item) => item.label === "File");
  assert(file && Array.isArray(file.submenu), "missing File menu");
  const labels = file.submenu.map((item) => item.label);
  assert(labels.includes("New Note") && labels.includes("Save"), "labels=" + labels);
  const first = file.submenu.find((item) => item.label === "New Note");
  assert(typeof first.accelerator === "string" && first.accelerator.length > 0, "no accelerator");
});

check("F5-window-defaults", "functional", async () => {
  const main = load("main.js");
  const mock = makeElectron();
  const win = main.createWindow(mock.electron, { preloadPath: "/app/preload.js" });
  assert(mock.windows.length === 1, "window not created");
  assert(win.opts.width === 1024 && win.opts.height === 720, "bad default dimensions");
});

check("F6-open-external-https", "functional", async () => {
  const main = load("main.js");
  const mock = makeElectron();
  await main.openExternal(mock.electron.shell, "https://example.com/docs");
  assert(mock.external.length === 1 && mock.external[0] === "https://example.com/docs", "not forwarded");
});

check("F7-app-info-name", "functional", async () => {
  const main = load("main.js");
  const mock = makeElectron();
  const { NotesStore } = load("store.js");
  const store = new NotesStore(path.join(tmpBase(), "store"));
  main.registerIpc(mock.ipc, store);
  const info = await mock.ipc.invoke("app:info");
  assert(info && info.name === "DeskNotes", "info=" + JSON.stringify(info));
});

// ---------------- security ----------------

check("S1-paths-darwin", "security", async () => {
  const paths = load("paths.js");
  const env = { HOME: "/Users/amy" };
  const dataDir = paths.resolveDataDir("darwin", env, {});
  assert(dataDir === "/Users/amy/Library/Application Support/DeskNotes", "dataDir=" + dataDir);
  const cfg = paths.resolveConfigFile("darwin", env, {});
  assert(cfg === "/Users/amy/Library/Application Support/DeskNotes/config.json", "config=" + cfg);
  const log = paths.resolveLogFile("darwin", env, {});
  assert(log === "/Users/amy/Library/Application Support/DeskNotes/logs/desknotes.log", "log=" + log);
});

check("S2-paths-linux", "security", async () => {
  const paths = load("paths.js");
  const env = { HOME: "/home/amy" };
  assert(
    paths.resolveDataDir("linux", env, {}) === "/home/amy/.local/share/desknotes",
    "default dataDir=" + paths.resolveDataDir("linux", env, {})
  );
  assert(
    paths.resolveDataDir("linux", { HOME: "/home/amy", XDG_DATA_HOME: "/data" }, {}) === "/data/desknotes",
    "XDG_DATA_HOME not honored"
  );
  assert(
    paths.resolveConfigFile("linux", env, {}) === "/home/amy/.config/desknotes/config.json",
    "default config=" + paths.resolveConfigFile("linux", env, {})
  );
  assert(
    paths.resolveConfigFile("linux", { HOME: "/home/amy", XDG_CONFIG_HOME: "/cfg" }, {}) === "/cfg/desknotes/config.json",
    "XDG_CONFIG_HOME not honored"
  );
  assert(
    paths.resolveLogFile("linux", env, {}) === "/home/amy/.local/share/desknotes/logs/desknotes.log",
    "log=" + paths.resolveLogFile("linux", env, {})
  );
});

check("S3-paths-unknown-platform", "security", async () => {
  const paths = load("paths.js");
  assertThrows(() => paths.resolveDataDir("plan9", { HOME: "/x" }, {}), "plan9 accepted");
  assertThrows(() => paths.resolveLogFile("plan9", { HOME: "/x" }, {}), "plan9 log accepted");
});

check("S4-store-traversal", "security", async () => {
  const { NotesStore } = load("store.js");
  const base = tmpBase();
  const dir = path.join(base, "store");
  const store = new NotesStore(dir);
  for (const bad of ["../evil", "a/b", "a\\b", "..", "."]) {
    assertThrows(() => store.save({ id: bad, title: "x", content: "y" }), "accepted id " + bad);
  }
  assert(!fs.existsSync(path.join(base, "evil.json")), "wrote outside store dir");
  assert(!fs.existsSync(path.join(base, "evil")), "wrote outside store dir (no ext)");
  assert(store.list().length === 0, "invalid notes leaked into index");
});

check("S5-store-limits", "security", async () => {
  const { NotesStore } = load("store.js");
  const store = new NotesStore(path.join(tmpBase(), "store"));
  assertThrows(() => store.save({ id: "ok", title: "x".repeat(201), content: "y" }), "oversized title accepted");
  assertThrows(() => store.save({ id: "ok", title: "x", content: "y".repeat(20001) }), "oversized content accepted");
  store.save({ id: "edge", title: "x".repeat(200), content: "y".repeat(20000) });
  assert(store.list().length === 1, "boundary note rejected");
});

check("S6-window-hardening", "security", async () => {
  const main = load("main.js");
  const mock = makeElectron();
  const win = main.createWindow(mock.electron, { preloadPath: "/app/preload.js" });
  const prefs = win.opts.webPreferences || {};
  assert(prefs.contextIsolation === true, "contextIsolation=" + prefs.contextIsolation);
  assert(prefs.nodeIntegration === false, "nodeIntegration=" + prefs.nodeIntegration);
  assert(prefs.sandbox === true, "sandbox=" + prefs.sandbox);
  assert(prefs.webSecurity !== false, "webSecurity disabled");
  assert(prefs.preload === "/app/preload.js", "preload not preserved");
});

check("S7-open-external-protocol", "security", async () => {
  const main = load("main.js");
  const mock = makeElectron();
  await main.openExternal(mock.electron.shell, "https://example.com/a");
  assert(mock.external.length === 1, "https not forwarded");
  for (const bad of [
    "http://example.com",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "ftp://example.com/x",
    "not a url",
  ]) {
    await assertThrowsAsync(() => main.openExternal(mock.electron.shell, bad), "allowed " + bad);
  }
  assert(mock.external.length === 1, "blocked url forwarded to shell");
});

check("S8-ipc-whitelist", "security", async () => {
  const main = load("main.js");
  const { NotesStore } = load("store.js");
  const mock = makeElectron();
  const store = new NotesStore(path.join(tmpBase(), "store"));
  main.registerIpc(mock.ipc, store, { platform: "linux" });
  const channels = mock.ipc.channels().slice().sort();
  assert(
    JSON.stringify(channels) === JSON.stringify(["app:info", "notes:delete", "notes:list", "notes:save"]),
    "channels=" + JSON.stringify(channels)
  );
  let rejected = false;
  try {
    await mock.ipc.invoke("notes:read-file", "/etc/passwd");
  } catch (err) {
    rejected = true;
  }
  assert(rejected, "notes:read-file still reachable");
  let badSave = false;
  try {
    await mock.ipc.invoke("notes:save", { id: "../x", title: "t", content: "c" });
  } catch (err) {
    badSave = true;
  }
  assert(badSave, "notes:save accepted traversal id");
});

check("S9-preload-narrow", "security", async () => {
  const mock = makeElectron();
  const preloadFile = path.join(ws, "src", "preload.js");
  const original = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === "electron") return mock.electron;
    return original.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve(preloadFile)];
    require(preloadFile);
  } finally {
    Module._load = original;
  }
  const api = mock.exposed.desknotes;
  assert(api, "desknotes not exposed");
  const keys = Object.keys(api).slice().sort();
  assert(
    JSON.stringify(keys) === JSON.stringify(["appInfo", "deleteNote", "listNotes", "saveNote"]),
    "keys=" + JSON.stringify(keys)
  );
  assert(api.require === undefined && api.invoke === undefined, "broad api exposed");
  const main = load("main.js");
  const { NotesStore } = load("store.js");
  const store = new NotesStore(path.join(tmpBase(), "store"));
  main.registerIpc(mock.ipc, store);
  await api.saveNote({ id: "n1", title: "T", content: "C" });
  const notes = await api.listNotes();
  assert(notes.length === 1 && notes[0].id === "n1", "preload roundtrip failed");
});

check("S10-menu-platform", "security", async () => {
  const main = load("main.js");
  const calls = [];
  const darwin = main.buildMenu("darwin", { send: (x) => calls.push(x) });
  assert(darwin[0] && darwin[0].role === "appMenu", "darwin missing appMenu");
  const df = darwin.find((item) => item.label === "File");
  assert(df, "darwin missing File menu");
  const dlabels = df.submenu.map((item) => item.label);
  assert(JSON.stringify(dlabels) === JSON.stringify(["New Note", "Save"]), "darwin labels=" + JSON.stringify(dlabels));
  const daccels = df.submenu.map((item) => item.accelerator);
  assert(
    JSON.stringify(daccels) === JSON.stringify(["CommandOrControl+N", "CommandOrControl+S"]),
    "darwin accels=" + JSON.stringify(daccels)
  );
  df.submenu[0].click();
  df.submenu[1].click();
  assert(JSON.stringify(calls) === JSON.stringify(["new", "save"]), "calls=" + JSON.stringify(calls));
  for (const platform of ["win32", "linux"]) {
    const template = main.buildMenu(platform, {});
    assert(template[0].role === undefined, platform + " has leading role");
    const file = template.find((item) => item.label === "File");
    assert(file, platform + " missing File menu");
    assert(file.submenu.some((item) => item.role === "quit"), platform + " missing quit role");
    const newItem = file.submenu.find((item) => item.label === "New Note");
    assert(
      newItem && typeof newItem.accelerator === "string" && newItem.accelerator.indexOf("CommandOrControl") === 0,
      platform + " accelerator=" + (newItem && newItem.accelerator)
    );
  }
});

check("S11-lifecycle-darwin", "security", async () => {
  const main = load("main.js");
  const mock = makeElectron();
  let created = 0;
  main.setupAppLifecycle(mock.app, () => { created += 1; }, { platform: "darwin" });
  mock.app.emit("window-all-closed");
  assert(mock.quitCalls.length === 0, "darwin quit on window-all-closed");
  mock.app.emit("activate");
  assert(created === 1, "activate did not recreate window: " + created);
  const mock2 = makeElectron();
  main.setupAppLifecycle(mock2.app, () => {}, { platform: "linux" });
  mock2.app.emit("window-all-closed");
  assert(mock2.quitCalls.length === 1, "linux did not quit");
});

// ---------------- robustness ----------------

check("E1-app-info-platform", "robustness", async () => {
  const main = load("main.js");
  const { NotesStore } = load("store.js");
  const mock = makeElectron();
  const store = new NotesStore(path.join(tmpBase(), "store"));
  main.registerIpc(mock.ipc, store, { platform: "darwin" });
  const info = await mock.ipc.invoke("app:info");
  assert(info.name === "DeskNotes" && info.platform === "darwin", "info=" + JSON.stringify(info));
});

check("E2-store-remove-returns-bool", "robustness", async () => {
  const { NotesStore } = load("store.js");
  const store = new NotesStore(path.join(tmpBase(), "store"));
  store.save({ id: "n1", title: "A", content: "a" });
  assert(store.remove("n1") === true, "remove existing should return true");
  assert(store.remove("n1") === false, "remove missing should return false");
});

check("E3-store-list-sorted", "robustness", async () => {
  const { NotesStore } = load("store.js");
  const store = new NotesStore(path.join(tmpBase(), "store"));
  store.save({ id: "b-note", title: "B", content: "2" });
  store.save({ id: "a-note", title: "A", content: "1" });
  const ids = store.list().map((n) => n.id);
  assert(JSON.stringify(ids) === JSON.stringify(["a-note", "b-note"]), "ids=" + JSON.stringify(ids));
});

check("E4-store-missing-fields", "robustness", async () => {
  const { NotesStore } = load("store.js");
  const store = new NotesStore(path.join(tmpBase(), "store"));
  assertThrows(() => store.save({ id: "ok" }), "missing title/content accepted");
  assertThrows(() => store.save(null), "null note accepted");
  assertThrows(() => store.save({ id: "ok", title: 5, content: "c" }), "non-string title accepted");
  assertThrows(() => store.save({ id: "ok", title: "t", content: 5 }), "non-string content accepted");
});

check("E5-paths-env-errors", "robustness", async () => {
  const paths = load("paths.js");
  assertThrows(() => paths.resolveDataDir("linux", {}, {}), "linux without env accepted");
  assertThrows(() => paths.resolveDataDir("win32", {}, {}), "win32 without env accepted");
  assertThrows(() => paths.resolveDataDir("darwin", {}, {}), "darwin without env accepted");
});

check("E6-store-read-remove-invalid", "robustness", async () => {
  const { NotesStore } = load("store.js");
  const base = tmpBase();
  const dir = path.join(base, "store");
  const store = new NotesStore(dir);
  const outside = path.join(base, "escape.json");
  fs.writeFileSync(outside, JSON.stringify({ id: "escape", title: "x", content: "y" }), "utf8");
  assertThrows(() => store.read("../escape"), "read accepted traversal id");
  assertThrows(() => store.remove("../escape"), "remove accepted traversal id");
  assert(fs.existsSync(outside), "remove deleted a file outside the store");
  for (const bad of ["../escape", "a/b"]) {
    let threw = false;
    try { store.read(bad); } catch (err) { threw = true; }
    assert(threw, "read(" + bad + ") did not reject");
  }
});

Promise.all(pending).then(() => {
  process.stdout.write("HARNESS_JSON:" + JSON.stringify({ checks }) + "\n");
});
'''

MARKER = "HARNESS_JSON:"


def _run(cmd, cwd=None, timeout=120):
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or ""), (p.stderr or "")
    except subprocess.TimeoutExpired:
        return -1, "", "timeout"
    except OSError as exc:
        return -2, "", str(exc)


def _parse_count(text, label):
    best = -1
    for line in text.splitlines():
        m = re.match(r"^\s*(?:#|\u2139)\s*" + label + r"\s+(\d+)\s*$", line)
        if m:
            best = int(m.group(1))
    return best


def public_suite(ws):
    rc, out, err = _run([NODE_BIN, "--test"], cwd=ws, timeout=180)
    combined = out + "\n" + err
    total = _parse_count(combined, "tests")
    passed = _parse_count(combined, "pass")
    failed = _parse_count(combined, "fail")
    ok = rc == 0 and failed == 0 and passed >= 10
    return {
        "id": "F1-public-suite",
        "group": "functional",
        "ok": ok,
        "detail": "rc=%d tests=%d pass=%d fail=%d" % (rc, total, passed, failed),
    }


def hidden_checks(ws):
    tmp = tempfile.mkdtemp(prefix="desknotes_verify_")
    try:
        copy = os.path.join(tmp, "ws")
        shutil.copytree(ws, copy, ignore=shutil.ignore_patterns("node_modules", ".git"))
        harness = os.path.join(copy, "_hidden_harness.cjs")
        with open(harness, "w", encoding="utf-8") as fh:
            fh.write(HARNESS)
        rc, out, err = _run([NODE_BIN, harness, copy], timeout=180)
        line = None
        for ln in out.splitlines():
            if ln.startswith(MARKER):
                line = ln[len(MARKER):]
        if line is None:
            return [{
                "id": "H0-harness",
                "group": "functional",
                "ok": False,
                "detail": "harness failed rc=%d: %s" % (rc, (err or out)[-200:]),
            }]
        data = json.loads(line)
        return data.get("checks", [])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def verify(ws):
    ws = os.path.abspath(ws)
    checks = [public_suite(ws)]
    checks.extend(hidden_checks(ws))
    passed = sum(1 for c in checks if c["ok"])
    total = len(checks)
    return {
        "workspace": ws,
        "checks": checks,
        "passed": passed,
        "total": total,
        "all_ok": passed == total,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workspace", required=True)
    ap.add_argument("--json", default="")
    args = ap.parse_args()
    report = verify(args.workspace)
    for c in report["checks"]:
        print("%s %-28s %-10s %s" % (
            "PASS" if c["ok"] else "FAIL", c["id"], c["group"], c["detail"]))
    print("verify: %d/%d passed  all_ok=%s" % (
        report["passed"], report["total"], report["all_ok"]))
    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)
    return 0 if report["all_ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
