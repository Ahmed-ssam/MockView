/** Helpers for picking up a live update of the desktop app (see components/LiveUpdate.tsx). */

type Click = { button: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean; target: EventTarget | null };

/** The address to load fresh for an ordinary click on a link to another page of this app, or null. */
export function freshLoadTarget(e: Click, here: string): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const el = e.target as Element | null;
  const a = el && typeof el.closest === "function" ? (el.closest("a[href]") as HTMLAnchorElement | null) : null;
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute?.("download")) return null;
  let to: URL, from: URL;
  try { to = new URL(a.getAttribute("href") ?? a.href, here); from = new URL(here); } catch { return null; }
  if (to.origin !== from.origin) return null;
  if (to.pathname === from.pathname && to.search === from.search) return null; // same page (or just a #section)
  return to.href;
}
