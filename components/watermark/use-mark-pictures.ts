"use client";

import { useCallback, useEffect, useState } from "react";
import { drawTextMark, loadMarkFont, readImageMark, type MarkPicture, type TextLook } from "@/lib/browser/watermark-image";

/** Longest side of the text picture in the preview. The saved one is sharper. */
const PREVIEW_SIDE = 1000;
/** Waits for a pause in typing or colour picking before drawing again. */
const DRAW_DELAY_MS = 50;

export interface ShownPicture extends MarkPicture {
  /** blob: URL of the picture. */
  url: string;
}

/** The blob: URL lives exactly as long as the picture is shown. */
function usePicture() {
  const [picture, setPicture] = useState<ShownPicture | null>(null);
  const url = picture?.url;
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);
  const show = useCallback(
    (next: MarkPicture | null) => setPicture(next && { ...next, url: URL.createObjectURL(next.blob) }),
    [],
  );
  return [picture, show] as const;
}

/** The text watermark as a picture. The previous one stays until the next is drawn. */
export function useTextPicture({ text, family, weight, color }: TextLook) {
  const [picture, show] = usePicture();
  /** The font that could not be downloaded, if any. */
  const [failedFont, setFailedFont] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      if (text.trim() === "") return;
      const look = { text, family, weight, color };
      const loaded = await loadMarkFont(look);
      if (stale) return;
      setFailedFont(loaded ? null : family);
      try {
        const next = await drawTextMark(look, PREVIEW_SIDE);
        if (!stale) show(next);
      } catch {
        // Out of canvas memory: keep the previous picture.
      }
    }, DRAW_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text, family, weight, color, show]);

  return { picture: text.trim() === "" ? null : picture, fontFailed: failedFont === family };
}

/** The chosen image file as a picture. */
export function useImagePicture() {
  const [picture, show] = usePicture();
  const [name, setName] = useState("");

  /** Opens an image file. Returns false if it can't be used. */
  async function open(file: File): Promise<boolean> {
    try {
      show(await readImageMark(file));
      setName(file.name);
      return true;
    } catch {
      return false;
    }
  }

  function clear() {
    show(null);
    setName("");
  }

  return { picture, name, open, clear };
}
