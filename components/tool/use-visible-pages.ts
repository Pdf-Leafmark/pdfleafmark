"use client";

import { useEffect, useRef } from "react";

/**
 * Asks for page previews lazily, as tiles come near the viewport. Put the returned ref on the
 * list; each tile needs a `data-page-index` with its 0-based page.
 *
 * @param tiles Changes when the list's tiles do, so new ones are watched too. Asking for the
 * same page again is fine: the preview queue ignores repeats.
 */
export function useVisiblePages(tiles: unknown, onVisible: (index: number) => void) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const elements = list.querySelectorAll<HTMLElement>("[data-page-index]");
    if (typeof IntersectionObserver === "undefined") {
      elements.forEach((tile) => onVisible(Number(tile.dataset.pageIndex)));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          onVisible(Number((entry.target as HTMLElement).dataset.pageIndex));
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "300px" },
    );
    elements.forEach((tile) => observer.observe(tile));
    return () => observer.disconnect();
  }, [tiles, onVisible]);

  return listRef;
}
