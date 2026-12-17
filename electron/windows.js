// Watches for other windows during a company interview.
//
// When the interview starts, the windows already open on the computer are noted. Every few seconds the list is
// checked again, and any window that appears afterwards (a browser, a chat app, a note or overlay window) is
// reported with its title, so the applicant gets a warning and the company sees what was opened. Only windows
// that appear during the interview are reported; nothing about the windows that were already open is sent.
//
// Window listing works without asking on Windows and on Linux with X11. On Wayland and macOS it would show a
// screen-sharing prompt, so the watch stays off there and the focus checks in the page still apply.
const POLL_MS = 2500;

/** Whether this computer can list windows without a permission prompt. */
function supported(platform = process.platform, env = process.env) {
  if (platform === "win32") return true;
  if (platform === "linux") return env.XDG_SESSION_TYPE !== "wayland" && !env.WAYLAND_DISPLAY;
  return false;
}

const cleanTitle = (t) => String(t || "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Windows in `current` that were not seen before and are not MockView's own. */
function newWindows(seen, current, own) {
  return current.filter((w) => w && w.id && !seen.has(w.id) && !own.has(w.id) && cleanTitle(w.name));
}

/** The event sent to the page for windows that appeared in one check. */
function windowEvent(found) {
  const titles = found.map((w) => cleanTitle(w.name));
  return { kind: "window_opened", detail: { title: titles[0], count: titles.length, others: titles.slice(1).join(" | ").slice(0, 150) } };
}

async function listWindows() {
  const { desktopCapturer } = require("electron");
  const sources = await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
  return sources.map((s) => ({ id: s.id, name: s.name }));
}

/**
 * Start/stop a watch. `ownIds()` returns MockView's own window ids (never reported); `onEvent(e)` receives
 * a window_opened event. `list` and `interval` can be replaced in tests.
 */
function createWindowWatch({ ownIds, onEvent, list = listWindows, interval = POLL_MS }) {
  let timer = null, seen = null, checking = false, generation = 0;
  const poll = async (gen) => {
    if (checking || !seen) return;
    checking = true;
    try {
      const current = await list();
      if (gen !== generation || !seen) return; // stopped meanwhile
      const found = newWindows(seen, current, new Set(ownIds()));
      for (const w of current) seen.add(w.id);  // report each window once
      if (found.length) onEvent(windowEvent(found));
    } catch { /* listing failed this time; try again on the next tick */ }
    finally { checking = false; }
  };
  return {
    async start() {
      if (seen) return true;
      const gen = ++generation;
      try { seen = new Set((await list()).map((w) => w.id)); } catch { seen = null; return false; }
      if (gen !== generation) return false;
      timer = setInterval(() => void poll(gen), interval);
      return true;
    },
    stop() { generation += 1; if (timer) clearInterval(timer); timer = null; seen = null; },
    get running() { return seen !== null; },
  };
}

module.exports = { supported, cleanTitle, newWindows, windowEvent, createWindowWatch, POLL_MS };
