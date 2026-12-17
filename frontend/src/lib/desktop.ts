"use client";

/** What the MockView desktop app adds to its own window (electron/preload.js). Absent in a normal browser. */
export type DesktopBridge = {
  isDesktop: true;
  /** The version running now (a live update can be newer than the installed app). */
  version: string;
  /** Which desktop features this app shell has (see "shellApi" in electron/package.json). Missing before 1.1. */
  shellApi?: number;
  /** A random id created once per installation and kept in the app's data folder. */
  deviceId(): Promise<string>;
  /** How many screens are connected. */
  displays(): Promise<number>;
  /** Interview lock: full screen, and the window is hidden from screen capture and sharing apps. */
  lock(): Promise<void>;
  unlock(): Promise<void>;
  /** Tells the app an interview is running, so a downloaded update waits until it ends. */
  setBusy(busy: boolean): void;
  /** Called when developer tools are opened in the window. Returns an unsubscribe function. */
  onDevtools(cb: () => void): () => void;
  /**
   * During an interview: another window appeared on screen (`window_opened`, with its title) or the page tried to
   * open a tab or window (`new_tab`). Missing in app versions before 1.1. Returns an unsubscribe function.
   */
  onWindowEvent?(cb: (e: { kind: string; detail: Record<string, unknown> }) => void): () => void;
  /** A live update replaced the pages while the app kept running. Returns an unsubscribe function. */
  onLiveUpdate?(cb: (info: { version: string }) => void): () => void;
};

export function desktop(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  const b = (window as unknown as { mockview?: DesktopBridge }).mockview;
  return b && b.isDesktop ? b : null;
}
