"use client";

/**
 * Picks up a live update of the desktop app without a restart.
 *
 * When the app switches to new pages in the background (electron/live.js), the page that is open keeps working on
 * the version it loaded. The next time the person goes to another page, that page is loaded fresh, so it comes
 * from the new version: a link click becomes a normal page load, and a page change made in code reloads. If the
 * window is in the background, it reloads at once. Interview pages are never updated underneath (the app waits
 * until no interview is open before switching). Does nothing outside the desktop app.
 */
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { desktop } from "@/lib/desktop";
import { freshLoadTarget } from "@/lib/liveUpdate";

export function LiveUpdate() {
  const pending = useRef(false);
  const pathname = usePathname();
  const lastPath = useRef(pathname);

  useEffect(() => {
    const bridge = desktop();
    if (!bridge?.onLiveUpdate) return;
    const off = bridge.onLiveUpdate(() => {
      pending.current = true;
      if (document.visibilityState === "hidden") window.location.reload();
    });
    const onClick = (e: MouseEvent) => {
      if (!pending.current) return;
      const href = freshLoadTarget(e, window.location.href);
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      window.location.assign(href);
    };
    const onHidden = () => { if (pending.current && document.visibilityState === "hidden") window.location.reload(); };
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onHidden);
    return () => { off(); document.removeEventListener("click", onClick, true); document.removeEventListener("visibilitychange", onHidden); };
  }, []);

  // A page change made in code (not by a link) also loads the new version.
  useEffect(() => {
    if (pending.current && pathname !== lastPath.current) window.location.reload();
    lastPath.current = pathname;
  }, [pathname]);

  return null;
}
