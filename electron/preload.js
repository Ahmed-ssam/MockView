// The small, fixed set of desktop features MockView's pages may use (see frontend/src/lib/desktop.ts).
// Runs sandboxed: no Node access, only these IPC calls, and the main process checks every call comes from MockView.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mockview", {
  isDesktop: true,
  version: ipcRenderer.sendSync("mv:version"),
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
});
