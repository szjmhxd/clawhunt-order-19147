"use strict";
// Cross-platform path resolution for desknotes.
// Supports win32 (%APPDATA%), darwin (~/Library/Application Support) and
// linux (XDG base directory specification). Unknown platforms and missing
// required environment variables raise an error instead of silently falling
// back to a hardcoded Windows directory.
const path = require("node:path");

const DATA_DIR_NAME = { win32: "DeskNotes", darwin: "DeskNotes", linux: "desknotes" };

// Resolve the platform-specific path joiner: Windows uses backslashes, the
// POSIX platforms use forward slashes, regardless of the host running us.
function joiner(platform) {
  if (platform === "win32") {
    return path.win32.join;
  }
  if (platform === "darwin" || platform === "linux") {
    return path.posix.join;
  }
  throw new Error(`Unsupported platform: ${String(platform)}`);
}

// True when a value is a usable non-empty string.
function nonEmpty(value) {
  return typeof value === "string" && value.length > 0;
}

// The platform's home directory, or null when it cannot be determined.
function homeOf(env) {
  return nonEmpty(env && env.HOME) ? env.HOME : null;
}

// Per-platform data directory root (without the app folder).
function resolveDataRoot(platform, env, app) {
  if (platform === "win32") {
    const appData = nonEmpty(env && env.APPDATA)
      ? env.APPDATA
      : (app && nonEmpty(app.appData) ? app.appData : null);
    if (!appData) {
      throw new Error("Cannot resolve data directory: APPDATA (or app.appData) is not set");
    }
    return appData;
  }
  const home = homeOf(env);
  if (platform === "darwin") {
    if (!home) {
      throw new Error("Cannot resolve data directory: HOME is not set");
    }
    return home;
  }
  if (platform === "linux") {
    if (nonEmpty(env && env.XDG_DATA_HOME)) {
      return env.XDG_DATA_HOME;
    }
    if (home) {
      return joiner(platform)(home, ".local", "share");
    }
    throw new Error("Cannot resolve data directory: neither XDG_DATA_HOME nor HOME is set");
  }
  throw new Error(`Unsupported platform: ${String(platform)}`);
}

// Platform-specific XDG config root for linux; throws when unavailable.
function resolveLinuxConfigRoot(env) {
  if (nonEmpty(env && env.XDG_CONFIG_HOME)) {
    return env.XDG_CONFIG_HOME;
  }
  const home = homeOf(env);
  if (home) {
    return path.posix.join(home, ".config");
  }
  throw new Error("Cannot resolve config directory: neither XDG_CONFIG_HOME nor HOME is set");
}

// Data directory for notes and logs, e.g. %APPDATA%\DeskNotes on Windows.
function resolveDataDir(platform, env, app) {
  const join = joiner(platform);
  return join(resolveDataRoot(platform, env, app), DATA_DIR_NAME[platform]);
}

// Log file location: <data dir>/logs/desknotes.log
function resolveLogFile(platform, env, app) {
  return joiner(platform)(resolveDataDir(platform, env, app), "logs", "desknotes.log");
}

// Config file: <data dir>/config.json on Windows/macOS, XDG on Linux.
function resolveConfigFile(platform, env, app) {
  const join = joiner(platform);
  if (platform === "linux") {
    return join(resolveLinuxConfigRoot(env), DATA_DIR_NAME.linux, "config.json");
  }
  // joiner() already rejects unknown platforms.
  return join(resolveDataDir(platform, env, app), "config.json");
}

module.exports = { resolveDataDir, resolveLogFile, resolveConfigFile };
