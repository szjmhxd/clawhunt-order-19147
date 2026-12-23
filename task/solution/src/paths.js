"use strict";
// Cross-platform path resolution for desknotes (win32 / darwin / linux).
const path = require("node:path");

const APP_NAME = "DeskNotes";

function resolveDataDir(platform, env = {}, app = {}) {
  if (platform === "win32") {
    const base = env.APPDATA || (app && app.appData);
    if (!base) throw new Error("missing APPDATA for win32");
    return path.win32.join(base, APP_NAME);
  }
  if (platform === "darwin") {
    if (!env.HOME) throw new Error("missing HOME for darwin");
    return path.posix.join(env.HOME, "Library", "Application Support", APP_NAME);
  }
  if (platform === "linux") {
    const base = env.XDG_DATA_HOME || (env.HOME ? path.posix.join(env.HOME, ".local", "share") : "");
    if (!base) throw new Error("missing HOME or XDG_DATA_HOME for linux");
    return path.posix.join(base, "desknotes");
  }
  throw new Error("unsupported platform: " + platform);
}

function _joinFor(platform) {
  return platform === "win32" ? path.win32.join : path.posix.join;
}

function resolveLogFile(platform, env = {}, app = {}) {
  const dataDir = resolveDataDir(platform, env, app);
  return _joinFor(platform)(dataDir, "logs", "desknotes.log");
}

function resolveConfigFile(platform, env = {}, app = {}) {
  if (platform === "linux") {
    const base = env.XDG_CONFIG_HOME || (env.HOME ? path.posix.join(env.HOME, ".config") : "");
    if (!base) throw new Error("missing HOME or XDG_CONFIG_HOME for linux");
    return path.posix.join(base, "desknotes", "config.json");
  }
  const dataDir = resolveDataDir(platform, env, app);
  return _joinFor(platform)(dataDir, "config.json");
}

module.exports = { resolveDataDir, resolveLogFile, resolveConfigFile };
