// Live updates: new versions of MockView's pages and local API, applied while the app keeps running.
//
// Each release publishes, for each platform, live-<platform>.json: the version, the shell API it needs (see
// "shellApi" in package.json), and for each part ("web" = the pages, "server" = the local API) an archive with
// its size, SHA-512 and a fingerprint of the source it was built from. The app checks it every hour, downloads
// only the parts whose source changed, verifies them, unpacks them into its data folder and switches to them
// through the proxies (services.js) once no interview is running. Pages already open pick up the new version on
// the next page change. No restart, no prompt.
//
// The Electron shell itself (main.js, preload.js) can't be replaced while it runs; it still updates through the
// full installer (updater.js), which installs when the app is closed. A release that needs a newer shell is
// skipped here and arrives that way.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const RELEASES = "https://github.com/Ahmed-ssam/MockView/releases";
const FIRST_CHECK_MS = 20 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const SAFE_RETRY_MS = 30 * 1000;
const MAX_PART = 700 * 1024 * 1024;
const PARTS = ["server", "web"]; // the API first: new pages may rely on it

/** Compare x.y.z versions: >0 when a is newer. */
function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
const newer = (a, b) => compareVersions(a, b) > 0;

function validManifest(m) {
  const part = (p) => p && typeof p === "object" && /^[\w.-]+\.tar\.gz$/.test(p.file) && /^[0-9a-f]{128}$/.test(p.sha512)
    && Number.isInteger(p.size) && p.size > 0 && p.size <= MAX_PART && /^[0-9a-f]{16,128}$/.test(String(p.source));
  return !!m && typeof m === "object" && /^\d+\.\d+\.\d+$/.test(m.version) && /^v?\d+\.\d+\.\d+$/.test(m.tag)
    && Number.isInteger(m.shellApi) && !!m.parts && PARTS.every((k) => part(m.parts[k]));
}

/** The source fingerprint a server folder was built from ("" when unknown). */
function readSource(dir) {
  try { return fs.readFileSync(path.join(dir, ".source"), "utf8").trim(); } catch { return ""; }
}

function stateFile(dataDir) { return path.join(dataDir, "live", "state.json"); }
function readState(dataDir) {
  try { return JSON.parse(fs.readFileSync(stateFile(dataDir), "utf8")); } catch { return null; }
}
function writeState(dataDir, state) {
  const file = stateFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(state, null, 2));
  fs.renameSync(file + ".tmp", file);
}

/**
 * What to run at start: the version that came with the installer, or a newer live update if one was applied
 * before, is still on disk and works with this shell.
 */
function resolveContent({ bundled, shellApi, state, exists = fs.existsSync }) {
  const base = { version: bundled.version, live: false,
    web: { dir: bundled.web, source: readSource(bundled.web) }, server: { dir: bundled.server, source: readSource(bundled.server) } };
  if (!state || !state.web || !state.server || !newer(state.version, bundled.version)) return base;
  if ((state.shellApi || 0) > shellApi || (state.failed || []).includes(state.version)) return base;
  if (!exists(state.web.dir) || !exists(state.server.dir)) return base;
  return { version: state.version, live: true, web: state.web, server: state.server };
}

/** Remove downloaded versions that are no longer used; everything when the installed version caught up. */
function cleanup(dataDir, content) {
  const root = path.join(dataDir, "live");
  let names = [];
  try { names = fs.readdirSync(root); } catch { return; }
  const keep = content.live ? [content.web.dir, content.server.dir].map((d) => path.resolve(d)) : [];
  for (const name of names) {
    const full = path.resolve(root, name);
    if (name === "state.json" || keep.some((k) => k === full || k.startsWith(full + path.sep))) continue;
    try { fs.rmSync(full, { recursive: true, force: true }); } catch { /* in use; next time */ }
  }
  if (!content.live) {
    const s = readState(dataDir);
    if (s && !newer(s.version, content.version)) { try { fs.rmSync(stateFile(dataDir), { force: true }); } catch { /* ignore */ } }
  }
}

async function download(fetchImpl, url, file, { size, sha512 }) {
  const res = await fetchImpl(url);
  if (!res.ok || !res.body) throw new Error(`download failed (HTTP ${res.status})`);
  const hash = crypto.createHash("sha512");
  const out = fs.createWriteStream(file);
  let n = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > size) throw new Error("download is larger than the release says");
      hash.update(value);
      if (!out.write(value)) await new Promise((r) => out.once("drain", r));
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  if (n !== size || hash.digest("hex") !== sha512) {
    fs.rmSync(file, { force: true });
    throw new Error("download doesn't match the release checksum");
  }
}

function tarCommand() {
  return process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
}
function extract(file, dir) {
  fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    const c = spawn(tarCommand(), ["-xzf", file, "-C", dir], { windowsHide: true, stdio: "ignore" });
    c.on("error", reject);
    c.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`unpacking failed (code ${code})`))));
  });
}

/**
 * current()      the content running now: { version, web: {dir, source}, server: {dir, source} }
 * apply(next)    switch to `next` (resolves true when both changed parts answer)
 * isSafe()       true when switching now won't disturb anything (no interview running)
 */
function createLiveUpdater({ dataDir, shellApi, platformKey, current, apply, isSafe, log = () => undefined,
  base = RELEASES, fetchImpl, safeRetryMs = SAFE_RETRY_MS }) {
  const root = path.join(dataDir, "live");
  let checking = false, pending = null, timers = [];

  async function fetchPart(m, name, dir) {
    const p = m.parts[name];
    const out = path.join(dir, name);
    if (fs.existsSync(out) && readSource(out) === p.source) return out; // already downloaded earlier
    fs.mkdirSync(dir, { recursive: true });
    const archive = path.join(dir, `${name}.tar.gz.download`);
    const tmp = path.join(dir, `${name}.unpacking`);
    try {
      await download(fetchImpl, `${base}/download/${m.tag}/${p.file}`, archive, p);
      fs.rmSync(tmp, { recursive: true, force: true });
      await extract(archive, tmp);
      if (readSource(tmp) !== p.source) throw new Error(`the ${name} archive isn't the version the release describes`);
      fs.rmSync(out, { recursive: true, force: true });
      fs.renameSync(tmp, out);
      return out;
    } finally {
      fs.rmSync(archive, { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  async function check() {
    if (checking || pending) return;
    checking = true;
    try {
      const cur = current();
      const res = await fetchImpl(`${base}/latest/download/live-${platformKey}.json`);
      if (!res.ok) { log(`live: no update information (HTTP ${res.status})`); return; }
      const m = await res.json();
      if (!validManifest(m)) { log("live: update information is incomplete; ignored"); return; }
      if (!newer(m.version, cur.version)) return;
      if (m.shellApi > shellApi) { log(`live: ${m.version} needs a newer app shell; it comes with the full update`); return; }
      if (((readState(dataDir) || {}).failed || []).includes(m.version)) return;
      const dir = path.join(root, m.version);
      const next = { version: m.version, shellApi: m.shellApi, web: cur.web, server: cur.server, changed: { web: false, server: false } };
      for (const name of PARTS) {
        const p = m.parts[name];
        if (cur[name].source && cur[name].source === p.source) continue; // unchanged since the running version
        next[name] = { dir: await fetchPart(m, name, dir), source: p.source };
        next.changed[name] = true;
      }
      log(`live: ${m.version} downloaded (${PARTS.filter((n) => next.changed[n]).join(" and ") || "no server changes"})`);
      pending = next;
      await applyWhenSafe();
    } catch (e) {
      log(`live: check failed: ${e && e.message}`);
    } finally {
      checking = false;
    }
  }

  async function applyWhenSafe() {
    if (!pending) return;
    if (!isSafe()) { timers.push(setTimeout(() => void applyWhenSafe(), safeRetryMs)); return; }
    const next = pending;
    pending = null;
    let ok = false;
    try { ok = await apply(next); } catch (e) { log(`live: switching failed: ${e && e.message}`); }
    const prev = readState(dataDir) || {};
    if (ok) {
      writeState(dataDir, { version: next.version, shellApi: next.shellApi, web: next.web, server: next.server, failed: prev.failed || [] });
      cleanup(dataDir, { live: true, version: next.version, web: next.web, server: next.server });
      log(`live: now running ${next.version}`);
    } else {
      writeState(dataDir, { ...prev, failed: [...new Set([...(prev.failed || []), next.version])].slice(-10) });
      log(`live: ${next.version} didn't start; staying on ${current().version}`);
    }
  }

  return {
    check,
    start() {
      timers.push(setTimeout(() => void check(), FIRST_CHECK_MS));
      timers.push(setInterval(() => void check(), CHECK_EVERY_MS));
    },
    stop() { timers.forEach((t) => clearTimeout(t)); timers = []; },
    get pending() { return pending; },
  };
}

/** A version that failed to start from the live folder is not tried again. */
function markFailed(dataDir, version) {
  const prev = readState(dataDir) || {};
  writeState(dataDir, { ...prev, failed: [...new Set([...(prev.failed || []), version])].slice(-10) });
}

module.exports = { compareVersions, validManifest, readSource, readState, writeState, resolveContent, cleanup, markFailed, createLiveUpdater, extract };
