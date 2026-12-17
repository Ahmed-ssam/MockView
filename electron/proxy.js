// A small local reverse proxy.
//
// MockView's window always talks to the same two addresses: localhost:3000 for pages and localhost:8000 for the API.
// Each address is a proxy that forwards to whichever server process is current. A live update starts the new
// version of a server next to the old one, checks it answers, then points the proxy at it: new requests go to the
// new server while requests already running finish on the old one. Nothing reloads and nothing restarts.
const http = require("http");

// Headers that describe one connection, not the request; each side sets its own.
const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "upgrade"]);
const strip = (headers) => Object.fromEntries(Object.entries(headers).filter(([k]) => !HOP.has(k.toLowerCase())));

function createProxy({ port, host = "127.0.0.1" }) {
  let target = null;
  const inflight = new Map(); // upstream port -> requests still running there
  const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });

  const server = http.createServer((req, res) => {
    const to = target;
    if (!to) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8", "retry-after": "1" });
      res.end("MockView is starting.");
      return;
    }
    inflight.set(to, (inflight.get(to) || 0) + 1);
    let open = true;
    const done = () => { if (open) { open = false; inflight.set(to, inflight.get(to) - 1); } };

    const up = http.request({ host: "127.0.0.1", port: to, method: req.method, path: req.url, headers: strip(req.headers), agent }, (r) => {
      res.writeHead(r.statusCode || 502, r.statusMessage, strip(r.headers));
      r.pipe(res);
      r.on("error", () => res.destroy());
    });
    up.on("error", () => {
      done();
      if (!res.headersSent) { res.writeHead(502, { "content-type": "text/plain; charset=utf-8" }); res.end("MockView's local server isn't answering."); }
      else res.destroy();
    });
    res.on("close", () => { done(); if (!res.writableFinished) up.destroy(); }); // finished, or the page went away
    req.pipe(up);
  });
  server.requestTimeout = 0; // long answers (AI scoring, uploads) are normal here
  server.keepAliveTimeout = 5000;

  return {
    listen: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => { server.off("error", reject); resolve(); });
    }),
    setTarget(p) { target = p; },
    get target() { return target; },
    /** Requests still running on an upstream server; it can be stopped once this reaches 0. */
    inflight: (p) => inflight.get(p) || 0,
    close: () => new Promise((resolve) => { agent.destroy(); server.close(() => resolve()); server.closeAllConnections?.(); }),
  };
}

module.exports = { createProxy };
