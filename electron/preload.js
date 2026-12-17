// The small, fixed set of desktop features MockView's pages may use (see frontend/src/lib/desktop.ts).
// Runs sandboxed: no Node access, only these IPC calls, and the main process checks every call comes from MockView.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mockview", {
  isDesktop: true,
  version: ipcRenderer.sendSync("mv:version"),
  shellApi: ipcRenderer.sendSync("mv:shell-api"),
  deviceId: () => ipcRenderer.invoke("mv:device-id"),
  displays: () => ipcRenderer.invoke("mv:displays"),
  lock: () => ipcRenderer.invoke("mv:lock"),
  unlock: () => ipcRenderer.invoke("mv:unlock"),
  setBusy: (busy) => ipcRenderer.send("mv:busy", Boolean(busy)),
  onDevtools: (cb) => {
    const handler = () => cb();
    ipcRenderer.on("mv:devtools", handler);
    return () => ipcRenderer.removeListener("mv:devtools", handler);
  },
  // During an interview: another window appeared on screen, or the page tried to open a tab or window.
  onWindowEvent: (cb) => {
    const handler = (_e, event) => cb({ kind: String(event && event.kind), detail: (event && event.detail) || {} });
    ipcRenderer.on("mv:window-event", handler);
    return () => ipcRenderer.removeListener("mv:window-event", handler);
  },
  // A live update replaced the pages: the next page change should load them fresh.
  onLiveUpdate: (cb) => {
    const handler = (_e, info) => cb({ version: String((info && info.version) || "") });
    ipcRenderer.on("mv:live-update", handler);
    return () => ipcRenderer.removeListener("mv:live-update", handler);
  },
});
