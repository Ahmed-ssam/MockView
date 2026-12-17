const test = require("node:test");
const assert = require("node:assert");
const { supported, newWindows, windowEvent, createWindowWatch } = require("./windows");

test("only windows that appear later, with a title, and not MockView's own are new", () => {
  const seen = new Set(["window:1:0"]);
  const current = [
    { id: "window:1:0", name: "Already open" },
    { id: "window:2:0", name: "ChatGPT - Browser" },
    { id: "window:3:0", name: "MockView" },
    { id: "window:4:0", name: "   " },
  ];
  assert.deepStrictEqual(newWindows(seen, current, new Set(["window:3:0"])).map((w) => w.id), ["window:2:0"]);
});

test("one event names every window found in a check", () => {
  const e = windowEvent([{ name: "Notes\n helper" }, { name: "Calculator" }, { name: "Mail" }]);
  assert.deepStrictEqual(e, { kind: "window_opened", detail: { title: "Notes helper", count: 3, others: "Calculator | Mail" } });
});

test("window listing stays off where it would show a permission prompt", () => {
  assert.strictEqual(supported("win32", {}), true);
  assert.strictEqual(supported("linux", { XDG_SESSION_TYPE: "x11" }), true);
  assert.strictEqual(supported("linux", { XDG_SESSION_TYPE: "wayland" }), false);
  assert.strictEqual(supported("darwin", {}), false);
});

test("the watch reports each new window once and nothing after it stops", async () => {
  let windows = [{ id: "a", name: "Editor" }];
  const events = [];
  const watch = createWindowWatch({ ownIds: () => ["own"], onEvent: (e) => events.push(e), list: async () => windows, interval: 10 });
  assert.strictEqual(await watch.start(), true);
  windows = [...windows, { id: "own", name: "MockView" }, { id: "b", name: "Chat" }];
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(events.length, 1);
  assert.strictEqual(events[0].detail.title, "Chat");
  watch.stop();
  windows = [...windows, { id: "c", name: "Later" }];
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(events.length, 1);
  assert.strictEqual(watch.running, false);
});
