"use strict";
// Cross-platform path resolution for desknotes.
const path = require("node:path");

// Currently Windows-only: assumes %APPDATA% exists and ignores other platforms.
function resolveDataDir(platform, env, app) {
  const appData = (env && env.APPDATA) || "C:\\Users\\Public\\AppData\\Roaming";
  return path.join(appData, "DeskNotes");
}

function resolveLogFile(platform, env, app) {
  return path.join(resolveDataDir(platform, env, app), "logs", "desknotes.log");
}

function resolveConfigFile(platform, env, app) {
  return path.join(resolveDataDir(platform, env, app), "config.json");
}

module.exports = { resolveDataDir, resolveLogFile, resolveConfigFile };
