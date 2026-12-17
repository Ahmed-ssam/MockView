const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const live = require("./live");

const SRC_OLD_WEB = "a".repeat(40), SRC_NEW_WEB = "b".repeat(40), SRC_SERVER = "c".repeat(40);
const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";

function folder(dir, source, files) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ".source"), source);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}
function pack(dir, file) {
  const r = spawnSync(tar, ["-czf", file, "-C", dir, "."]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  const data = fs.readFileSync(file);
  return { file: path.basename(file), size: data.length, sha512: crypto.createHash("sha512").update(data).digest("hex") };
}

test("version comparison and manifest checks", () => {
  assert.ok(live.compareVersions("1.10.0", "1.9.9") > 0);
  assert.strictEqual(live.compareVersions("v1.2.0", "1.2.0"), 0);
  assert.ok(live.compareVersions("1.2.0", "1.2.1") < 0);
  const p = { file: "live-web-x.tar.gz", sha512: "f".repeat(128), size: 10, source: SRC_NEW_WEB };
  const good = { version: "1.2.0", tag: "v1.2.0", shellApi: 2, parts: { web: p, server: { ...p, file: "live-server-x.tar.gz" } } };
  assert.ok(live.validManifest(good));
  assert.ok(!live.validManifest({ ...good, parts: { web: p } }));
  assert.ok(!live.validManifest({ ...good, parts: { ...good.parts, web: { ...p, file: "../evil.tar.gz" } } }));
  assert.ok(!live.validManifest({ ...good, version: "latest" }));
});

test("downloads only what changed, verifies it, waits for a safe moment, and survives a restart", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mv-live-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const bundledWeb = folder(path.join(tmp, "res", "web"), SRC_OLD_WEB, { "page.txt": "old" });
  const bundledServer = folder(path.join(tmp, "res", "server"), SRC_SERVER, { "api.txt": "api" });
  const newWeb = folder(path.join(tmp, "build", "web"), SRC_NEW_WEB, { "page.txt": "new" });
  const rel = path.join(tmp, "release");
  fs.mkdirSync(rel);
  const web = pack(newWeb, path.join(rel, "live-web-test.tar.gz"));
  const server = pack(bundledServer, path.join(rel, "live-server-test.tar.gz"));
  const manifests = {
    "1.2.0": { version: "1.2.0", tag: "v1.2.0", shellApi: 2, parts: { web: { ...web, source: SRC_NEW_WEB }, server: { ...server, source: SRC_SERVER } } },
  };
  let latest = "1.2.0";
  const requests = [];
  const srv = http.createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/latest/download/live-test.json") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify(manifests[latest])); }
    const m = req.url.match(/^\/download\/v[\d.]+\/(.+)$/);
    if (m && fs.existsSync(path.join(rel, m[1]))) return res.end(fs.readFileSync(path.join(rel, m[1])));
    res.statusCode = 404; res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}`;

  const dataDir = path.join(tmp, "data");
  const bundled = { version: "1.1.0", web: bundledWeb, server: bundledServer };
  let content = live.resolveContent({ bundled, shellApi: 2, state: live.readState(dataDir) });
  assert.strictEqual(content.live, false);
  let safe = false;
  const applied = [];
  const logs = [];
  const updater = live.createLiveUpdater({
    dataDir, shellApi: 2, platformKey: "test", base, fetchImpl: fetch, safeRetryMs: 30, log: (m) => logs.push(m),
    current: () => content, isSafe: () => safe,
    apply: async (next) => { applied.push(next); content = { ...next, live: true }; return true; },
  });

  await updater.check();
  assert.ok(updater.pending, logs.join("\n"));
  assert.deepStrictEqual(updater.pending.changed, { web: true, server: false }); // the server's source didn't change
  assert.ok(!requests.some((u) => u.includes("live-server")), "an unchanged part is not downloaded");
  assert.strictEqual(applied.length, 0, "nothing switches while an interview runs");
  safe = true;
  await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(applied.length, 1);
  assert.strictEqual(fs.readFileSync(path.join(applied[0].web.dir, "page.txt"), "utf8"), "new");
  assert.strictEqual(applied[0].server.dir, bundledServer);

  // After a restart the app runs the live version straight away.
  const again = live.resolveContent({ bundled, shellApi: 2, state: live.readState(dataDir) });
  assert.strictEqual(again.live, true);
  assert.strictEqual(again.version, "1.2.0");
  // ...unless its shell is too old for it, or the installer has caught up.
  assert.strictEqual(live.resolveContent({ bundled, shellApi: 1, state: { ...live.readState(dataDir), shellApi: 2 } }).live, false);
  assert.strictEqual(live.resolveContent({ bundled: { ...bundled, version: "1.2.0" }, shellApi: 2, state: live.readState(dataDir) }).live, false);

  // A download that doesn't match its checksum is thrown away and nothing changes.
  manifests["1.3.0"] = { ...manifests["1.2.0"], version: "1.3.0", tag: "v1.3.0",
    parts: { ...manifests["1.2.0"].parts, web: { ...manifests["1.2.0"].parts.web, source: "d".repeat(40), sha512: "0".repeat(128) } } };
  latest = "1.3.0";
  await updater.check();
  assert.strictEqual(updater.pending, null);
  assert.strictEqual(applied.length, 1);
  assert.ok(logs.some((l) => l.includes("checksum")), logs.join("\n"));
  assert.strictEqual(live.readState(dataDir).version, "1.2.0");

  // A release that needs a newer shell is left for the full installer.
  manifests["1.4.0"] = { ...manifests["1.2.0"], version: "1.4.0", tag: "v1.4.0", shellApi: 3 };
  latest = "1.4.0";
  await updater.check();
  assert.strictEqual(updater.pending, null);
  assert.ok(logs.some((l) => l.includes("needs a newer app shell")));

  // Once the installed version catches up, the downloaded copy is removed.
  live.cleanup(dataDir, live.resolveContent({ bundled: { ...bundled, version: "1.2.0" }, shellApi: 2, state: live.readState(dataDir) }));
  assert.deepStrictEqual(fs.readdirSync(path.join(dataDir, "live")), []);
  updater.stop();
});
