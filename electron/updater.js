// Full updates of the desktop app from GitHub Releases (the installer).
//
// Most updates don't need this: new pages and a new local API arrive as live updates while the app runs (live.js).
// The installer is only needed for the app shell itself (Electron, main.js, preload.js). It downloads in the
// background and installs silently the next time the person closes MockView. The app never restarts on its own.
// No dialogs, no notifications. Turn both off with MOCKVIEW_DISABLE_UPDATES=1. Details go to update.log in the
// app's data folder.
const { app } = require("electron");
const fs = require("fs");
const path = require("path");

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000; // every 4 hours
const FIRST_CHECK_MS = 30 * 1000; // shortly after start, once everything is up

function fileLogger() {
  const file = path.join(app.getPath("userData"), "update.log");
  const write = (level, args) => {
    try {
      const line = `${new Date().toISOString()} ${level} ${args.map((a) => (a instanceof Error ? a.message : String(a))).join(" ")}\n`;
      fs.appendFileSync(file, line);
    } catch { /* logging must never break the app */ }
  };
  return { info: (...a) => write("INFO", a), warn: (...a) => write("WARN", a), error: (...a) => write("ERROR", a), debug: () => undefined };
}

/** Start background downloads of full updates; they install when the app is closed. */
function startSilentUpdates() {
  if (!app.isPackaged || process.env.MOCKVIEW_DISABLE_UPDATES === "1") return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch {
    return; // built without the updater
  }
  const log = fileLogger();
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // silent install when the app closes
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;

  let ready = false;
  autoUpdater.on("update-downloaded", (info) => {
    ready = true;
    log.info("downloaded", info && info.version, "- installs when MockView is closed");
  });
  autoUpdater.on("error", (e) => log.warn("update check failed:", e));

  const check = () => {
    if (ready) return;
    autoUpdater.checkForUpdates().catch((e) => log.warn("check failed:", e));
  };
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, CHECK_EVERY_MS);
}

module.exports = { startSilentUpdates, fileLogger };
