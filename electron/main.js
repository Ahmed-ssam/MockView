// MockView desktop app (Electron). Starts the local API and web servers, then shows MockView in its own window.
// No browser, no address bar: this window, its taskbar icon and its desktop shortcut are MockView's own.
//
// The window always talks to localhost:3000 (pages) and localhost:8000 (API). Those are small proxies (proxy.js)
// in front of the real server processes, which run on free ports (services.js). A live update (live.js) starts the
// new version next to the old one and switches over once it answers: the app is updated without a restart.
const { app, BrowserWindow, Menu, dialog, ipcMain, net: electronNet, screen, shell, session } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { PROTOCOL, pathFromLink } = require("./links");
const { startSilentUpdates, fileLogger } = require("./updater");
const windowWatch = require("./windows");
const { createProxy } = require("./proxy");
const { createService } = require("./services");
const live = require("./live");

// Raise "shellApi" in package.json whenever main.js or preload.js change in a way new pages or a new API rely on.
// Live updates built for a higher level wait for the full installer instead.
const SHELL_API = require("./package.json").shellApi || 1;
const API_PORT = 8000, WEB_PORT = 3000;
const ORIGIN = `http://localhost:${WEB_PORT}`;
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "desktop", "dist");
const SERVER_EXE = process.platform === "win32" ? "MockView-server.exe" : "MockView-server";
const BUNDLED = { version: app.getVersion(), web: process.env.MOCKVIEW_WEB || path.join(RES, "web"), server: path.join(RES, "server") };
// Development: run the API from source, e.g. MOCKVIEW_SERVER=python MOCKVIEW_SERVER_ARGS='["desktop/server_main.py"]'.
const DEV_SERVER = !app.isPackaged && process.env.MOCKVIEW_SERVER ? process.env.MOCKVIEW_SERVER : null;
const DEV_SERVER_ARGS = DEV_SERVER && process.env.MOCKVIEW_SERVER_ARGS ? JSON.parse(process.env.MOCKVIEW_SERVER_ARGS) : [];
const ICON = path.join(__dirname, "build", "icon.png");
// Pages where an interview runs: never switch versions underneath them.
const INTERVIEW_PAGE = /^\/(assessment|interview\/[^/]+)\/?$/;

let win = null, splash = null, quitting = false, busy = false, locked = false, pendingPath = null, watch = null;
let content = null, api = null, web = null;
const proxies = [];
const log = (() => { let l = null; return (m) => { try { (l = l || fileLogger()).info(m); } catch { /* never break the app */ } }; })();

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
  ipcMain.on("mv:version", (e) => { e.returnValue = fromApp(e) ? (content ? content.version : app.getVersion()) : ""; });
  ipcMain.on("mv:shell-api", (e) => { e.returnValue = fromApp(e) ? SHELL_API : 0; });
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

function logStream(name) {
  const dir = app.getPath("userData");
  fs.mkdirSync(dir, { recursive: true });
  return fs.openSync(path.join(dir, name), "a");
}

function spawnApi(dir, port) {
  const dev = DEV_SERVER && path.resolve(dir) === path.resolve(BUNDLED.server);
  return spawn(dev ? DEV_SERVER : path.join(dir, SERVER_EXE), dev ? DEV_SERVER_ARGS : [], {
    env: { ...process.env, MOCKVIEW_DATA_DIR: app.getPath("userData"), MOCKVIEW_WEB_ORIGIN: ORIGIN, MOCKVIEW_API_PORT: String(port) },
    windowsHide: true, stdio: ["ignore", logStream("server-out.log"), logStream("server-out.log")],
  });
}
// The web server runs on Electron's own built-in Node, so no separate Node install is needed.
function spawnWeb(dir, port) {
  return spawn(process.execPath, [path.join(dir, "server.js")], {
    cwd: dir, windowsHide: true, stdio: ["ignore", logStream("web.log"), logStream("web.log")],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", HOSTNAME: "127.0.0.1", PORT: String(port), NODE_ENV: "production" },
  });
}

async function startProxiesAndServices() {
  const onCrash = (name, code) => fatal(`The MockView ${name} server stopped unexpectedly (code ${code}).\nDetails: ${app.getPath("userData")}`);
  const apiProxy = createProxy({ port: API_PORT }), webProxy = createProxy({ port: WEB_PORT });
  await apiProxy.listen();
  await webProxy.listen();
  proxies.push(apiProxy, webProxy);
  api = createService({ name: "API", proxy: apiProxy, spawnAt: spawnApi, healthPath: "/health", onCrash, log });
  web = createService({ name: "web", proxy: webProxy, spawnAt: spawnWeb, healthPath: "/", onCrash, log });

  const dataDir = app.getPath("userData");
  content = live.resolveContent({ bundled: BUNDLED, shellApi: SHELL_API, state: live.readState(dataDir) });
  if ((await api.start(content.server.dir)) && (await web.start(content.web.dir))) { live.cleanup(dataDir, content); return true; }
  if (!content.live) return false;
  // A live update that doesn't start is set aside, and the installed version runs instead.
  log(`live: ${content.version} didn't start; using the installed ${BUNDLED.version}`);
  live.markFailed(dataDir, content.version);
  api.stop(); web.stop();
  content = live.resolveContent({ bundled: BUNDLED, shellApi: SHELL_API, state: null });
  return (await api.start(content.server.dir)) && (await web.start(content.web.dir));
}

function stopServices() {
  quitting = true;
  if (api) api.stop();
  if (web) web.stop();
  for (const p of proxies) void p.close();
}

/** Switching versions now won't disturb anything: no interview is running or open. */
function safeToSwitch() {
  if (busy || locked) return false;
  if (!win || win.isDestroyed()) return true;
  try { return !INTERVIEW_PAGE.test(new URL(win.webContents.getURL()).pathname); } catch { return false; }
}

function startLiveUpdates() {
  const enabled = app.isPackaged ? process.env.MOCKVIEW_DISABLE_UPDATES !== "1" : !!process.env.MOCKVIEW_LIVE_URL;
  if (!enabled) return;
  const updater = live.createLiveUpdater({
    dataDir: app.getPath("userData"), shellApi: SHELL_API, platformKey: `${process.platform}-${process.arch}`, log,
    base: (!app.isPackaged && process.env.MOCKVIEW_LIVE_URL) || undefined,
    fetchImpl: (url) => electronNet.fetch(url),
    current: () => content,
    isSafe: safeToSwitch,
    apply: async (next) => {
      const before = content;
      if (next.changed.server && !(await api.start(next.server.dir))) return false;
      if (next.changed.web && !(await web.start(next.web.dir))) {
        if (next.changed.server) await api.start(before.server.dir); // keep the API and pages from the same version
        return false;
      }
      content = { ...next, live: true };
      // Open pages load the new version on their next page change.
      if (next.changed.web && win && !win.isDestroyed()) win.webContents.send("mv:live-update", { version: next.version });
      return true;
    },
  });
  updater.start();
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

// Developer/CI check: MOCKVIEW_SMOKE=1 loads the app, optionally runs a script (MOCKVIEW_SMOKE_JS) and, after the
// next page load, a second one (MOCKVIEW_SMOKE_JS_AFTER), saves a screenshot, prints the results and exits.
async function smokeTest() {
  await new Promise((r) => win.webContents.once("did-finish-load", r));
  await new Promise((r) => setTimeout(r, Number(process.env.MOCKVIEW_SMOKE_WAIT || 3000)));
  const out = { userAgentHasElectron: /Electron\//.test(await win.webContents.executeJavaScript("navigator.userAgent")), title: win.getTitle() };
  const run = (file) => win.webContents.executeJavaScript(fs.readFileSync(file, "utf8")).catch((e) => ({ error: e.message }));
  if (process.env.MOCKVIEW_SMOKE_JS_AFTER) {
    const loaded = new Promise((r) => win.webContents.once("did-finish-load", r));
    if (process.env.MOCKVIEW_SMOKE_JS) out.script = await run(process.env.MOCKVIEW_SMOKE_JS);
    await Promise.race([loaded, new Promise((r) => setTimeout(r, 15000))]);
    await new Promise((r) => setTimeout(r, 1500));
    out.after = await run(process.env.MOCKVIEW_SMOKE_JS_AFTER);
  } else if (process.env.MOCKVIEW_SMOKE_JS) out.script = await run(process.env.MOCKVIEW_SMOKE_JS);
  out.content = content && { version: content.version, live: content.live };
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
    if (!(await startProxiesAndServices())) {
      return fatal(`MockView did not start in time.\nDetails: ${app.getPath("userData")}`);
    }
    createWindow();
    if (process.env.MOCKVIEW_SMOKE === "1") { void smokeTest(); if (process.env.MOCKVIEW_LIVE_URL) startLiveUpdates(); }
    else { startSilentUpdates(); startLiveUpdates(); }
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", stopServices);
}
