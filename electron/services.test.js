const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { spawn } = require("child_process");
const { createProxy } = require("./proxy");
const { createService, freePort } = require("./services");

// A stand-in server: answers with its "version" (the folder name), /slow after 600 ms, /echo with the body it got.
// The folder "broken" exits at once.
const script = (version, port) => `
  if (${JSON.stringify(version)} === "broken") process.exit(3);
  require("http").createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/slow") return setTimeout(() => res.end(${JSON.stringify(version)} + ":slow"), 600);
      if (req.url === "/echo") return res.end(req.method + " " + body);
      res.setHeader("x-version", ${JSON.stringify(version)});
      res.end(${JSON.stringify(version)});
    });
  }).listen(${port}, "127.0.0.1");`;

const get = (port, path = "/", opts = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port, path, method: opts.method || "GET", agent: false }, (res) => {
    let body = "";
    res.on("data", (c) => (body += c));
    res.on("end", () => resolve({ status: res.statusCode, body, headers: res.headers }));
  });
  req.on("error", reject);
  req.end(opts.body);
});

test("a new server version takes over without dropping requests, and a broken one is never switched to", async (t) => {
  const port = await freePort();
  const proxy = createProxy({ port });
  await proxy.listen();
  const crashes = [];
  const children = [];
  const svc = createService({
    name: "api", proxy, healthPath: "/", onCrash: (n, code) => crashes.push([n, code]), startTimeoutMs: 8000, drainMs: 5000,
    spawnAt: (dir, p) => { const c = spawn(process.execPath, ["-e", script(dir, p)], { stdio: "ignore" }); children.push(c); return c; },
  });
  t.after(async () => { svc.stop(); children.forEach((c) => c.kill()); await proxy.close(); });

  assert.strictEqual((await get(port)).status, 503); // nothing started yet
  assert.strictEqual(await svc.start("v1"), true);
  const first = await get(port);
  assert.strictEqual(first.body, "v1");
  assert.strictEqual(first.headers["x-version"], "v1");
  assert.strictEqual((await get(port, "/echo", { method: "POST", body: "hello" })).body, "POST hello");

  // A request already running on v1 finishes there while v2 takes over.
  const slow = get(port, "/slow");
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(await svc.start("v2"), true);
  assert.strictEqual((await get(port)).body, "v2");
  assert.strictEqual((await slow).body, "v1:slow");
  const v1 = children[0];
  await new Promise((r) => (v1.exitCode !== null || v1.signalCode !== null ? r() : v1.once("exit", r)));

  // A version that doesn't start is stopped, and v2 keeps serving.
  assert.strictEqual(await svc.start("broken"), false);
  assert.strictEqual((await get(port)).body, "v2");
  assert.deepStrictEqual(crashes, []);

  // If the current server stops by itself, the app is told.
  children[1].kill();
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual(crashes.length, 1);
  assert.strictEqual(crashes[0][0], "api");
  assert.strictEqual((await get(port)).status, 502);
});
