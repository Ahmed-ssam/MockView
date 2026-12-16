// Silent automatic updates from GitHub Releases.
//
// MockView checks for a new version in the background, downloads it, and installs it without asking:
//   * when the person quits the app (silent installer, nothing to click), or
//   * when the computer has been idle for a while and no interview is running (the app restarts itself).
// No dialogs, no notifications. An interview in progress is never interrupted.
// Turn it off with MOCKVIEW_DISABLE_UPDATES=1. Details are written to update.log in the app's data folder.
const { app, powerMonitor } = require("electron");
const fs = require("fs");
const path = require("path");

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000; // every 4 hours
const FIRST_CHECK_MS = 30 * 1000; // shortly after start, once everything is up
const IDLE_RESTART_S = 30 * 60; // apply a downloaded update after 30 minutes of inactivity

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

/**
 * Start background updates. `isBusy()` tells whether an interview is running right now;
 * `beforeRestart()` stops the local servers so the installer can replace their files.
 */
function startSilentUpdates({ isBusy, beforeRestart }) {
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
    log.info("downloaded", info && info.version, "- installs when idle or on quit");
  });
  autoUpdater.on("error", (e) => log.warn("update check failed:", e));

  const check = () => {
    if (ready) return;
    autoUpdater.checkForUpdates().catch((e) => log.warn("check failed:", e));
  };
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, CHECK_EVERY_MS);

  // Apply a downloaded update while nobody is using the app, so the next session is already up to date.
  setInterval(() => {
    if (!ready || isBusy()) return;
    let idle = 0;
    try { idle = powerMonitor.getSystemIdleTime(); } catch { return; }
    if (idle < IDLE_RESTART_S) return;
    log.info("idle for", idle, "s - installing and restarting");
    try { beforeRestart(); } catch { /* continue */ }
    autoUpdater.quitAndInstall(true, true); // silent installer, then start MockView again
  }, 60 * 1000);
}

module.exports = { startSilentUpdates };
