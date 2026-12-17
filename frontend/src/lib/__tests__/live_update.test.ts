import { describe, expect, it } from "vitest";
import { freshLoadTarget } from "../liveUpdate";

const here = "http://localhost:3000/dashboard";
const click = (href: string | null, extra: Partial<{ button: number; ctrlKey: boolean; defaultPrevented: boolean; target: string; download: boolean }> = {}) => ({
  button: extra.button ?? 0, ctrlKey: extra.ctrlKey ?? false, metaKey: false, shiftKey: false, altKey: false,
  defaultPrevented: extra.defaultPrevented ?? false,
  target: {
    closest: () => (href === null ? null : {
      href: new URL(href, here).href, target: extra.target ?? "", getAttribute: () => href, hasAttribute: () => !!extra.download,
    }),
  } as unknown as EventTarget,
});

describe("live update page loads", () => {
  it("turns an ordinary click on a link to another page into a fresh load", () => {
    expect(freshLoadTarget(click("/progress"), here)).toBe("http://localhost:3000/progress");
    expect(freshLoadTarget(click("/interview/new?field=web"), here)).toBe("http://localhost:3000/interview/new?field=web");
  });
  it("leaves everything else to the page", () => {
    expect(freshLoadTarget(click("/dashboard#history"), here)).toBeNull();        // same page
    expect(freshLoadTarget(click("https://aistudio.google.com"), here)).toBeNull(); // another site
    expect(freshLoadTarget(click("/progress", { ctrlKey: true }), here)).toBeNull();
    expect(freshLoadTarget(click("/progress", { button: 1 }), here)).toBeNull();
    expect(freshLoadTarget(click("/progress", { target: "_blank" }), here)).toBeNull();
    expect(freshLoadTarget(click("/report.pdf", { download: true }), here)).toBeNull();
    expect(freshLoadTarget(click("/progress", { defaultPrevented: true }), here)).toBeNull();
    expect(freshLoadTarget(click(null), here)).toBeNull();
  });
});
