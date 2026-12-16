// Run with: node --test electron/
const test = require("node:test");
const assert = require("node:assert");
const { pathFromLink } = require("./links");

test("opens the join page with a well-formed invitation code", () => {
  assert.strictEqual(pathFromLink(["MockView.exe", "mockview://join?code=mv-ab12-cd34-ef56-gh78"]), "/join?code=MV-AB12-CD34-EF56-GH78");
});

test("ignores anything that is not an invitation code", () => {
  assert.strictEqual(pathFromLink(["mockview://join?code=../../settings"]), "/join");
  assert.strictEqual(pathFromLink(["mockview://join?code=MV-AB12<script>"]), "/join");
  assert.strictEqual(pathFromLink(["mockview://%%%"]), "/join");
});

test("returns null when the app was started normally", () => {
  assert.strictEqual(pathFromLink(["MockView.exe", "--some-flag"]), null);
  assert.strictEqual(pathFromLink(undefined), null);
});
