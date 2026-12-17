// MockView desktop app (Electron). Starts the local API and web servers, then shows MockView in its own window.
// No browser, no address bar: this window, its taskbar icon and its desktop shortcut are MockView's own.
const { app, BrowserWindow, Menu, dialog, ipcMain, screen, shell, session } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { PROTOCOL, pathFromLink } = require("./links");
const { startSilentUpdates } = require("./updater");
const windowWatch = require("./windows");

const API_PORT = 8000, WEB_PORT = 3000;
const ORIGIN = `http://localhost:${WEB_PORT}`;
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "desktop", "dist");
const SERVER = process.env.MOCKVIEW_SERVER || path.join(RES, "server", process.platform === "win32" ? "MockView-server.exe" : "MockView-server");
// Development: run the API from source, e.g. MOCKVIEW_SERVER=python MOCKVIEW_SERVER_ARGS='["desktop/server_main.py"]'.
const SERVER_ARGS = !app.isPackaged && process.env.MOCKVIEW_SERVER_ARGS ? JSON.parse(process.env.MOCKVIEW_SERVER_ARGS) : [];
const WEB = process.env.MOCKVIEW_WEB || path.join(RES, "web");
const ICON = path.join(__dirname, "build", "icon.png");

let win = null, splash = null, quitting = false, busy = false, locked = false, pendingPath = null, watch = null;
const children = [];

function openPath(p) {
  if (!p) return;
  if (!win) { pendingPath = p; return; }
  if (win.isMinimized()) win.restore();
  win.focus();
  void win.loadURL(ORIGIN + p);
}

// Every desktop feature is only for MockView's own pages.
const fromApp = (e) => String((e.senderFrame && e.senderFrame.url) || "").startsWith(ORIGIN + "/");
function deviceId() {
  const file = path.join(app.getPath("userData"), "device.json");
  try {
    const id = JSON.parse(fs.readFileSync(file, "utf8")).id;
    if (typeof id === "string" && /^[\w-]{16,64}$/.test(id)) return id;
  } catch { /* first run */ }
  const id = crypto.randomUUID();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ id, created: new Date().toISOString() }));
  return id;
}
/** Tell the interview page about another window or tab (it reports it, the server decides on the warning). */
function windowIncident(event) {
  if (locked && win && !win.isDestroyed()) win.webContents.send("mv:window-event", event);
}
function startWindowWatch() {
  if (!windowWatch.supported()) return;
  watch = watch || windowWatch.createWindowWatch({
    ownIds: () => BrowserWindow.getAllWindows().map((w) => { try { return w.getMediaSourceId(); } catch { return ""; } }),
    onEvent: windowIncident,
  });
  void watch.start();
}
function registerBridge() {
  ipcMain.on("mv:version", (e) => { e.returnValue = fromApp(e) ? app.getVersion() : ""; });
  ipcMain.handle("mv:device-id", (e) => (fromApp(e) ? deviceId() : null));
  ipcMain.handle("mv:displays", (e) => (fromApp(e) ? screen.getAllDisplays().length : 1));
  ipcMain.handle("mv:lock", (e) => {
    if (!fromApp(e) || !win) return;
    locked = true;
    win.setContentProtection(true); // hidden from screen capture and screen sharing apps
    win.setFullScreen(true);
    win.setAlwaysOnTop(true, "screen-saver");
    startWindowWatch();
  });
  ipcMain.handle("mv:unlock", (e) => {
    if (!fromApp(e) || !win) return;
    locked = false;
    if (watch) watch.stop();
    win.setAlwaysOnTop(false);
    win.setFullScreen(false);
    win.setContentProtection(false);
  });
  ipcMain.on("mv:busy", (e, value) => { if (fromApp(e)) busy = Boolean(value); });
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
    s.setTimeout(500, () => { s.destroy(); resolve(false); });
  });
}
async function waitForPort(port, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await portOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function logStream(name) {
  const dir = app.getPath("userData");
  fs.mkdirSync(dir, { recursive: true });
  return fs.openSync(path.join(dir, name), "a");
}

function startServices() {
  const dataDir = app.getPath("userData");
  const api = spawn(SERVER, SERVER_ARGS, {
    env: { ...process.env, MOCKVIEW_DATA_DIR: dataDir, MOCKVIEW_WEB_ORIGIN: ORIGIN },
    windowsHide: true, stdio: ["ignore", logStream("server-out.log"), logStream("server-out.log")],
  });
  // The web server runs on Electron's own built-in Node, so no separate Node install is needed.
  const web = spawn(process.execPath, [path.join(WEB, "server.js")], {
    cwd: WEB, windowsHide: true, stdio: ["ignore", logStream("web.log"), logStream("web.log")],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", HOSTNAME: "127.0.0.1", PORT: String(WEB_PORT), NODE_ENV: "production" },
  });
  for (const [name, child] of [["API", api], ["web", web]]) {
    children.push(child);
    child.on("error", (e) => fatal(`The MockView ${name} server could not start: ${e.message}`));
    child.on("exit", (code) => { if (!quitting) fatal(`The MockView ${name} server stopped unexpectedly (code ${code}).\nDetails: ${app.getPath("userData")}`); });
  }
}

function stopServices() {
  quitting = true;
  for (const c of children) {
    try {
      if (process.platform === "win32" && c.pid) spawn("taskkill", ["/pid", String(c.pid), "/f", "/t"], { windowsHide: true });
      else c.kill("SIGTERM");
    } catch { /* already gone */ }
  }
}

function fatal(message) {
  if (quitting) return;
  quitting = true;
  dialog.showErrorBox("MockView", message);
  stopServices();
  app.exit(1);
}

function showSplash() {
  splash = new BrowserWindow({ width: 360, height: 220, frame: false, resizable: false, show: true, icon: ICON, backgroundColor: "#0B1F3B", alwaysOnTop: true });
  const html = `<body style="margin:0;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;background:#0B1F3B;color:#F8F4EC;font-family:Georgia,serif">
    <div style="font-size:30px;font-weight:700">Mock<span style="color:#8FB6D9">View</span></div>
    <div style="margin-top:10px;font:13px Arial,sans-serif;letter-spacing:.5px;color:#8FB6D9">Starting…</div></body>`;
  splash.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 980, minHeight: 640, show: false, title: "MockView", icon: ICON, backgroundColor: "#F8F4EC",
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, "preload.js"),
      experimentalFeatures: true, // the built-in face detector used by interview camera checks
    },
  });
  win.once("ready-to-show", () => { if (splash) { splash.destroy(); splash = null; } win.show(); });
  win.webContents.on("page-title-updated", (e) => e.preventDefault());   // keep the title simply "MockView"
  // Links to other sites (for example Google AI Studio) open in the person's normal browser, never inside this window.
  // During an interview nothing opens elsewhere: the attempt is blocked and reported instead.
  const target = (url) => { try { const u = new URL(url); return u.host || u.protocol; } catch { return "unknown"; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (locked) windowIncident({ kind: "new_tab", detail: { target: target(url) } });
    else if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (url.startsWith(ORIGIN)) return;
    e.preventDefault();
    if (locked) windowIncident({ kind: "new_tab", detail: { target: target(url) } });
    else if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
  win.webContents.on("devtools-opened", () => win && win.webContents.send("mv:devtools"));
  // A page asked to confirm before leaving (for example during an interview): ask here, Electron shows nothing itself.
  win.webContents.on("will-prevent-unload", (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: "question", buttons: ["Stay", "Leave"], defaultId: 0, cancelId: 0, title: "MockView",
      message: "Leave this page?", detail: "Your interview is still running. Answers you already sent are saved.",
    });
    if (choice === 1) e.preventDefault();
  });
  win.on("leave-full-screen", () => { if (locked && win) win.setFullScreen(true); }); // stays full screen during an interview
  win.on("closed", () => { win = null; busy = false; locked = false; if (watch) watch.stop(); });
  // Start where the person chooses: practice interviews or a company interview.
  win.loadURL(ORIGIN + (pendingPath || "/login"));
  pendingPath = null;
}

async function smokeTest() {  // developer/CI check: MOCKVIEW_SMOKE=1 loads the app, optionally runs a script, saves a screenshot, exits
  await new Promise((r) => win.webContents.once("did-finish-load", r));
  await new Promise((r) => setTimeout(r, Number(process.env.MOCKVIEW_SMOKE_WAIT || 3000)));
  const out = { userAgentHasElectron: /Electron\//.test(await win.webContents.executeJavaScript("navigator.userAgent")), title: win.getTitle() };
  if (process.env.MOCKVIEW_SMOKE_JS) out.script = await win.webContents.executeJavaScript(fs.readFileSync(process.env.MOCKVIEW_SMOKE_JS, "utf8"));
  if (process.env.MOCKVIEW_SMOKE_SHOT) fs.writeFileSync(process.env.MOCKVIEW_SMOKE_SHOT, (await win.webContents.capturePage()).toPNG());
  console.log("SMOKE " + JSON.stringify(out));
  stopServices(); app.exit(0);
}

// Only the installed app claims mockview:// links; a development run never touches the system settings.
if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
pendingPath = pathFromLink(process.argv);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); } else {
  app.on("second-instance", (_e, argv) => {
    const p = pathFromLink(argv);
    if (p) openPath(p);
    else if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on("open-url", (e, url) => { e.preventDefault(); openPath(pathFromLink([url])); }); // macOS
  app.whenReady().then(async () => {
    registerBridge();
    if (process.platform === "darwin") {
      Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]));
    } else Menu.setApplicationMenu(null);

    // Camera and microphone are the only permissions MockView asks for, and only for its own pages.
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) =>
      cb(permission === "media" && String(details.requestingUrl || "").startsWith(ORIGIN)));
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => permission === "media" && String(origin).startsWith(ORIGIN));

    for (const p of [API_PORT, WEB_PORT]) {
      if (await portOpen(p)) return fatal(`Port ${p} is already in use by another program (or MockView is already running). Close it and try again.`);
    }
    showSplash();
    startServices();
    if (!(await waitForPort(API_PORT, 60000)) || !(await waitForPort(WEB_PORT, 60000))) {
      return fatal(`MockView did not start in time.\nDetails: ${app.getPath("userData")}`);
    }
    createWindow();
    if (process.env.MOCKVIEW_SMOKE === "1") void smokeTest();
    else startSilentUpdates({ isBusy: () => busy, beforeRestart: stopServices });
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", stopServices);
}
