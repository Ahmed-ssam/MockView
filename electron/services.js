// MockView's local servers (the API and the pages), each behind its proxy (see proxy.js).
//
// start(dir) runs the server from a folder on a free port and waits until it answers. Only then does the proxy
// switch to it; the previous process keeps serving the requests it already has and is stopped once they finish.
// If the new version doesn't answer, it is stopped and the old one stays in place, so a broken update can never
// take the app down.
const { spawn } = require("child_process");
const http = require("http");
const net = require("net");

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** True when the server answers `path` with anything but a server error. */
function answers(port, path, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path, timeout: timeoutMs }, (res) => { res.resume(); resolve((res.statusCode || 500) < 500); });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}

function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === "win32" && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/f", "/t"], { windowsHide: true });
    else child.kill("SIGTERM");
  } catch { /* already gone */ }
}

/**
 * One server behind a proxy.
 *   spawnAt(dir, port) -> ChildProcess   starts the server from `dir` on `port`
 *   healthPath                           a URL that answers once the server is ready
 *   onCrash(name, code)                  the current server stopped by itself
 */
function createService({ name, proxy, spawnAt, healthPath, onCrash, log = () => undefined, startTimeoutMs = 90_000, drainMs = 120_000 }) {
  let current = null; // { child, port, dir }

  async function waitReady(child, port) {
    const end = Date.now() + startTimeoutMs;
    while (Date.now() < end) {
      if (child.exitCode !== null || child.signalCode !== null) return false;
      if (await answers(port, healthPath)) return true;
      await new Promise((r) => setTimeout(r, 300));
    }
    return false;
  }

  async function retire(old) {
    old.child.retiring = true;
    const end = Date.now() + drainMs;
    while (proxy.inflight(old.port) > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 250));
    stopProcess(old.child);
  }

  return {
    get dir() { return current && current.dir; },
    get port() { return current && current.port; },
    /** Run the server from `dir` and switch to it once it answers. Resolves false (old server kept) if it doesn't. */
    async start(dir) {
      const port = await freePort();
      let child;
      try { child = spawnAt(dir, port); } catch (e) { log(`${name}: could not start from ${dir}: ${e.message}`); return false; }
      child.retiring = false;
      child.on("error", (e) => log(`${name}: ${e.message}`));
      child.on("exit", (code) => {
        if (!child.retiring && current && current.child === child) onCrash(name, code);
      });
      if (!(await waitReady(child, port))) {
        log(`${name}: the server in ${dir} did not answer; keeping the current one`);
        child.retiring = true;
        stopProcess(child);
        return false;
      }
      const old = current;
      current = { child, port, dir };
      proxy.setTarget(port);
      if (old) void retire(old);
      log(`${name}: now serving from ${dir} (port ${port})`);
      return true;
    },
    stop() {
      if (!current) return;
      current.child.retiring = true;
      stopProcess(current.child);
      current = null;
    },
  };
}

module.exports = { createService, freePort, answers, stopProcess };
