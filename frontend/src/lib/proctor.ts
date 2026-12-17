"use client";

/**
 * Interview proctoring for company interviews.
 *
 * Signals (each sent to the server, which decides what counts as a warning and ends the interview at the limit):
 *  - Camera: no face, more than one face, looking away, camera covered or dark, camera stopped, virtual camera.
 *    Faces are found with the built-in FaceDetector (enabled in the desktop app). Where it isn't available only the
 *    covered/dark-camera check runs, and the server is told so once.
 *  - Window: leaving the interview window, switching tabs or hiding it, another window appearing on screen (desktop
 *    app, with its title), links that would open a new tab or window (blocked), leaving full screen, pasting,
 *    developer tools, extra screens.
 * Recording: the camera and microphone are recorded in short parts and uploaded as they are made. The server keeps
 * the recording only when an applicant scores high but also looks suspicious, for a person to review; otherwise it
 * is deleted when the report is ready.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { desktop } from "./desktop";
import type { ProctorState } from "./hiring";


/** Resolve with `p`, or with `fallback` after `ms` if `p` is still pending. */
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

export type ProctorEvent = { kind: string; detail?: Record<string, unknown>; ts?: number };
type Options = {
  record: boolean;
  send: (events: ProctorEvent[]) => Promise<ProctorState>;
  uploadChunk: (seq: number, part: Blob) => Promise<unknown>;
  uploadIdentity: (photo: Blob) => Promise<unknown>;
  onState: (s: ProctorState) => void;
};
export type CameraStatus = "off" | "starting" | "on" | "error";

const TICK_MS = 1000;
const VIRTUAL_CAM = /virtual|obs|manycam|snap camera|xsplit|droidcam|epoccam|ndi|camtwist|vcam|mmhmm/i;

/**
 * Where a click would open a new tab or window (target=_blank, Ctrl/Cmd/Shift-click, middle click), or null.
 * Exported for tests.
 */
export function newTabTarget(e: { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; target: EventTarget | null }): string | null {
  const el = e.target as Element | null;
  const a = el && typeof el.closest === "function" ? (el.closest("a[href]") as HTMLAnchorElement | null) : null;
  if (!a) return null;
  const elsewhere = (a.target && a.target !== "_self") || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1;
  if (!elsewhere) return null;
  try { const u = new URL(a.href, window.location.href); return u.host === window.location.host ? u.pathname : u.host; }
  catch { return "link"; }
}

/** Brightness statistics of a frame, for spotting a covered or dark camera. Exported for tests. */
export function frameStats(data: Uint8ClampedArray): { mean: number; std: number } {
  let sum = 0, sq = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sum += y; sq += y * y;
  }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}
export const looksBlocked = (s: { mean: number; std: number }) => s.mean < 22 || s.std < 6;

type Face = { boundingBox: DOMRectReadOnly; landmarks?: { type: string; locations: { x: number; y: number }[] }[] };

/** True when a single face is turned well away from the camera or is mostly out of frame. Exported for tests. */
export function faceLooksAway(face: Face, frameW: number): boolean {
  const b = face.boundingBox;
  const cx = b.x + b.width / 2;
  if (Math.abs(cx - frameW / 2) > frameW * 0.32) return true;            // far to one side
  if (b.width < frameW * 0.1) return true;                                // far from the camera
  const eyes = (face.landmarks ?? []).filter((l) => l.type === "eye").flatMap((l) => l.locations);
  if (eyes.length >= 2) {
    const ex = eyes.reduce((s, p) => s + p.x, 0) / eyes.length;
    if (Math.abs(ex - cx) > b.width * 0.2) return true;                   // head turned: eyes far off centre
  }
  return false;
}

/** Counts how long a condition lasts and fires once per episode, after `after` ticks in a row. */
class Episode {
  private n = 0;
  private fired = false;
  constructor(private after: number) {}
  tick(active: boolean): boolean {
    if (!active) { if (this.n > 0) this.n -= 1; if (this.n === 0) this.fired = false; return false; }
    this.n = Math.min(this.n + 1, this.after + 3);
    if (this.n >= this.after && !this.fired) { this.fired = true; return true; }
    return false;
  }
}

export function useProctoring(opts: Options) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<CameraStatus>("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceSupport, setFaceSupport] = useState<boolean | null>(null);
  const running = useRef(false);
  const queue = useRef<ProctorEvent[]>([]);
  const lastSent = useRef<Record<string, number>>({});
  const timers = useRef<number[]>([]);
  const cleanups = useRef<(() => void)[]>([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const parts = useRef<Blob[]>([]);
  const uploaded = useRef(0);
  const uploading = useRef<Promise<void> | null>(null);

  /**
   * Queue an event; repeats of the same kind within 10 s are dropped here (the server also debounces), unless
   * `always` is set: each other window or tab is kept so the report can name it.
   */
  const report = useCallback((kind: string, detail?: Record<string, unknown>, always = false) => {
    if (!running.current) return;
    const now = Date.now();
    if (!always && now - (lastSent.current[kind] ?? 0) < 10_000) return;
    lastSent.current[kind] = now;
    queue.current.push({ kind, detail, ts: now / 1000 });
  }, []);

  const flush = useCallback(async () => {
    if (!queue.current.length) return;
    const batch = queue.current.splice(0, 20);
    try { optsRef.current.onState(await optsRef.current.send(batch)); }
    catch { queue.current.unshift(...batch); } // keep them for the next try
  }, []);

  const startCamera = useCallback(async (): Promise<boolean> => {
    if (stream.current) return true;
    setCamera("starting");
    setCameraError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }, audio: true,
      });
      stream.current = s;
      if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => undefined); }
      setCamera("on");
      setFaceSupport(typeof (window as unknown as { FaceDetector?: unknown }).FaceDetector === "function");
      return true;
    } catch (e) {
      const name = (e as DOMException)?.name;
      setCameraError(name === "NotAllowedError" ? "Camera access was blocked. Allow the camera for MockView and try again."
        : name === "NotFoundError" ? "No camera was found. Connect a camera and try again."
        : name === "NotReadableError" ? "The camera is being used by another program. Close it and try again."
        : "The camera could not start. Check it and try again.");
      setCamera("error");
      return false;
    }
  }, []);

  /** Re-attach the stream when the <video> element changes (e.g. after moving from the check screen to the room). */
  const attach = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && stream.current && el.srcObject !== stream.current) { el.srcObject = stream.current; void el.play().catch(() => undefined); }
  }, []);

  const snapshot = useCallback(async (): Promise<Blob | null> => {
    const v = videoRef.current;
    if (!v || v.readyState < 2) return null;
    const c = document.createElement("canvas");
    c.width = v.videoWidth || 640; c.height = v.videoHeight || 480;
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    return new Promise((r) => c.toBlob((b) => r(b), "image/jpeg", 0.85));
  }, []);

  const pumpUploads = useCallback(() => {
    if (uploading.current) return uploading.current;
    uploading.current = (async () => {
      while (uploaded.current < parts.current.length) {
        const seq = uploaded.current;
        let ok = false;
        for (let attempt = 0; attempt < 4 && !ok; attempt++) {
          try { await optsRef.current.uploadChunk(seq, parts.current[seq]); ok = true; }
          catch { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); }
        }
        if (!ok) break; // try again with the next part
        parts.current[seq] = new Blob(); // free memory; the server has it
        uploaded.current += 1;
      }
      uploading.current = null;
    })();
    return uploading.current;
  }, []);

  /** Start watching. Window, paste and developer-tools signals always; camera checks and recording only with a camera. */
  const begin = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    const s = stream.current;
    const bridge = desktop();
    bridge?.setBusy(true);

    if (s) {
      // identity photo for the company to compare with the recording
      void snapshot().then((b) => b && optsRef.current.uploadIdentity(b).catch(() => undefined));
      const vtrack = s.getVideoTracks()[0];
      if (vtrack && VIRTUAL_CAM.test(vtrack.label)) report("virtual_camera", { label: vtrack.label.slice(0, 80) });
      const ended = () => report("camera_stopped");
      vtrack?.addEventListener("ended", ended);
      cleanups.current.push(() => vtrack?.removeEventListener("ended", ended));
      report("camera_started", { face_detection: faceSupport ? "on" : "off" });
    }

    const screens = bridge ? await within(bridge.displays().catch(() => 1), 1500, 1)
      : ((window.screen as unknown as { isExtended?: boolean }).isExtended ? 2 : 1);
    if (screens > 1) report("multiple_displays", { count: screens });

    // ---- camera checks
    const FD = (window as unknown as { FaceDetector?: new (o: object) => { detect(v: HTMLVideoElement): Promise<Face[]> } }).FaceDetector;
    const detector = FD ? new FD({ fastMode: true, maxDetectedFaces: 3 }) : null;
    const canvas = document.createElement("canvas");
    canvas.width = 48; canvas.height = 36;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const noFace = new Episode(4), many = new Episode(2), away = new Episode(5), blocked = new Episode(3);
    let busy = false;
    const tick = async () => {
      const v = videoRef.current;
      if (busy || !v || v.readyState < 2 || document.hidden) return;
      busy = true;
      try {
        let isBlocked = false;
        if (ctx) {
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          isBlocked = looksBlocked(frameStats(ctx.getImageData(0, 0, canvas.width, canvas.height).data));
        }
        if (blocked.tick(isBlocked)) report("camera_blocked");
        if (detector && !isBlocked) {
          const faces = await detector.detect(v).catch(() => null);
          if (faces) {
            if (noFace.tick(faces.length === 0)) report("no_face");
            if (many.tick(faces.length > 1)) report("multiple_faces", { faces: faces.length });
            if (away.tick(faces.length === 1 && faceLooksAway(faces[0], v.videoWidth || 640))) report("looking_away");
          }
        }
      } finally { busy = false; }
    };
    if (s) timers.current.push(window.setInterval(() => void tick(), TICK_MS));
    timers.current.push(window.setInterval(() => void flush(), 1500));

    // ---- window signals
    const onBlur = () => window.setTimeout(() => { if (!document.hasFocus()) report("window_blur"); }, 400);
    const onVis = () => { if (document.hidden) report("tab_hidden"); };
    const onFs = () => { if (!bridge && !document.fullscreenElement) report("fullscreen_exit"); };
    const onCopy = () => report("copy");
    // A link that would open another tab or window is blocked and reported.
    const onClick = (e: MouseEvent) => {
      const where = newTabTarget(e);
      if (where === null) return;
      e.preventDefault();
      e.stopPropagation();
      report("new_tab", { target: where }, true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen" || ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c", "s"].includes(e.key.toLowerCase()))) {
        report("shortcut", { key: e.key });
      }
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("copy", onCopy);
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    cleanups.current.push(() => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("copy", onCopy);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    });
    if (bridge) cleanups.current.push(bridge.onDevtools(() => report("devtools")));
    // Desktop app: other windows that appear on screen, and tabs or windows the page tried to open.
    if (bridge?.onWindowEvent) cleanups.current.push(bridge.onWindowEvent((e) => report(e.kind, e.detail, true)));

    // ---- lock the window: full screen, hidden from screen capture (desktop app)
    // Never let this hold up the interview: some shells leave the request pending forever.
    if (bridge) await within(bridge.lock().catch(() => undefined), 2000, undefined);
    else await within(document.documentElement.requestFullscreen?.().catch(() => undefined) ?? Promise.resolve(), 2000, undefined);

    // ---- recording
    if (s && optsRef.current.record && typeof MediaRecorder !== "undefined") {
      const mime = ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
      try {
        const r = new MediaRecorder(s, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 350_000, audioBitsPerSecond: 32_000 });
        r.ondataavailable = (e) => { if (e.data.size) { parts.current.push(e.data); void pumpUploads(); } };
        r.start(15_000);
        recorder.current = r;
      } catch { /* recording is best effort; proctoring continues */ }
    }
  }, [faceSupport, flush, pumpUploads, report, snapshot]);

  /** Stop checks and recording; waits (up to 20 s) for the last recording parts to upload. */
  const end = useCallback(async () => {
    if (!running.current && !stream.current) return;
    running.current = false;
    timers.current.forEach((t) => window.clearInterval(t));
    timers.current = [];
    cleanups.current.forEach((c) => c());
    cleanups.current = [];
    await flush().catch(() => undefined);
    const r = recorder.current;
    recorder.current = null;
    if (r && r.state !== "inactive") {
      await new Promise<void>((resolve) => { r.addEventListener("stop", () => resolve(), { once: true }); r.stop(); });
    }
    await Promise.race([pumpUploads(), new Promise((r) => setTimeout(r, 20_000))]);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera("off");
    const bridge = desktop();
    if (bridge) { await within(bridge.unlock().catch(() => undefined), 2000, undefined); bridge.setBusy(false); }
    else if (document.fullscreenElement) await within(document.exitFullscreen().catch(() => undefined), 2000, undefined);
  }, [flush, pumpUploads]);

  // Never leave the camera on or the window locked when the page goes away.
  useEffect(() => () => {
    timers.current.forEach((t) => window.clearInterval(t));
    cleanups.current.forEach((c) => c());
    try { recorder.current?.stop(); } catch { /* already stopped */ }
    stream.current?.getTracks().forEach((t) => t.stop());
    const bridge = desktop();
    if (bridge) { void bridge.unlock().catch(() => undefined); bridge.setBusy(false); }
  }, []);

  return { attach, startCamera, begin, end, report, flush, camera, cameraError, faceSupport };
}
