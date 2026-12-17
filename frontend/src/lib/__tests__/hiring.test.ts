import { afterEach, describe, expect, it, vi } from "vitest";
import { applicant, org, type ApplicantSession } from "../hiring";
import { faceLooksAway, frameStats, looksBlocked } from "../proctor";

const respond = (status: number, body?: unknown) =>
  vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body, blob: async () => new Blob(["v"]) });
afterEach(() => vi.unstubAllGlobals());

const session = { token: "app-tok", device: "device-1234567890abcdef", invitation: {} as ApplicantSession["invitation"], applicant_name: "Ana", saved_at: Date.now() } as ApplicantSession;

describe("applicant requests", () => {
  it("send the device-bound token and the device id on every call", async () => {
    const f = respond(200, { id: "s1" }); vi.stubGlobal("fetch", f);
    await applicant.start(session, "hr");
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toContain("/api/v1/hiring/session/start");
    expect(init.headers.Authorization).toBe("Bearer app-tok");
    expect(init.headers["X-Device-Id"]).toBe("device-1234567890abcdef");
    expect(JSON.parse(init.body)).toEqual({ kind: "hr" });
  });
  it("upload recording parts as multipart with their sequence number", async () => {
    const f = respond(200, { accepted: true, chunks: 1 }); vi.stubGlobal("fetch", f);
    await applicant.chunk(session, "s1", 3, new Blob(["x"], { type: "video/webm" }));
    const init = f.mock.calls[0][1];
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.get("seq")).toBe("3");
    expect(init.headers["Content-Type"]).toBeUndefined();
  });
  it("look up an invitation without any sign-in", async () => {
    const f = respond(200, { company: "Acme" }); vi.stubGlobal("fetch", f);
    await applicant.lookup("MV-AAAA-BBBB-CCCC-DDDD");
    expect(f.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });
});

describe("company requests", () => {
  it("use the account token and encode ids", async () => {
    const f = respond(200, {}); vi.stubGlobal("fetch", f);
    await org.dashboard("p/1", "co-tok");
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toContain("/api/v1/org/positions/p%2F1/dashboard");
    expect(init.headers.Authorization).toBe("Bearer co-tok");
  });
  it("surface the server's message on failure", async () => {
    vi.stubGlobal("fetch", respond(409, { detail: "This position is closed." }));
    await expect(org.schedule("p", { applicant_ids: ["a"] }, "t")).rejects.toMatchObject({ status: 409, message: "This position is closed." });
  });
});

describe("camera checks", () => {
  const frame = (fill: (i: number) => number) => {
    const d = new Uint8ClampedArray(48 * 36 * 4);
    for (let i = 0; i < d.length; i += 4) { const v = fill(i); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    return d;
  };
  it("flags a covered (dark) or flat camera, not a normal picture", () => {
    expect(looksBlocked(frameStats(frame(() => 8)))).toBe(true);
    expect(looksBlocked(frameStats(frame(() => 128)))).toBe(true);
    expect(looksBlocked(frameStats(frame((i) => (i / 4) % 7 * 30 + 20)))).toBe(false);
  });
  const face = (x: number, w: number, eyesX?: number) => ({
    boundingBox: { x, y: 100, width: w, height: w } as DOMRectReadOnly,
    landmarks: eyesX === undefined ? [] : [{ type: "eye", locations: [{ x: eyesX - 15, y: 140 }] }, { type: "eye", locations: [{ x: eyesX + 15, y: 140 }] }],
  });
  it("detects a face far to the side, too far away, or turned away", () => {
    expect(faceLooksAway(face(240, 160, 320), 640)).toBe(false);
    expect(faceLooksAway(face(20, 120), 640)).toBe(true);
    expect(faceLooksAway(face(300, 40), 640)).toBe(true);
    expect(faceLooksAway(face(240, 160, 380), 640)).toBe(true);
  });
});

describe("within", () => {
  it("returns the fallback when a request never settles, and the value when it does", async () => {
    const { within } = await import("../proctor");
    await expect(within(new Promise<number>(() => undefined), 20, -1)).resolves.toBe(-1);
    await expect(within(Promise.resolve(3), 1000, -1)).resolves.toBe(3);
  });
});

describe("new tab detection", () => {
  afterEach(() => vi.unstubAllGlobals());
  const click = (link: { href: string; target?: string } | null, keys: Partial<{ button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({
    button: 0, ctrlKey: false, metaKey: false, shiftKey: false, ...keys,
    target: { closest: () => (link ? { target: "", ...link } : null) } as unknown as EventTarget,
  });
  it("catches links that would open another tab or window, and names where they lead", async () => {
    vi.stubGlobal("window", { location: { href: "http://localhost:3000/assessment", host: "localhost:3000" } });
    const { newTabTarget } = await import("../proctor");
    expect(newTabTarget(click({ href: "https://chat.example.com/x", target: "_blank" }))).toBe("chat.example.com");
    expect(newTabTarget(click({ href: "/dashboard" }, { ctrlKey: true }))).toBe("/dashboard");
    expect(newTabTarget(click({ href: "https://docs.example.org" }, { button: 1 }))).toBe("docs.example.org");
    expect(newTabTarget(click({ href: "/assessment" }))).toBeNull();          // an ordinary click stays in the page
    expect(newTabTarget(click(null, { ctrlKey: true }))).toBeNull();          // not a link
  });
});
