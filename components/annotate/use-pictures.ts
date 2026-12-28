"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MarkPicture } from "@/lib/browser/watermark-image";

export interface StoredPicture extends MarkPicture {
  id: string;
  /** blob: URL of the picture. */
  url: string;
}

/**
 * The images and signatures used in this document, in memory only. They are kept until the tool is
 * cleared, also when their annotation is deleted, because that can be undone.
 */
export function usePictures() {
  const [pictures, setPictures] = useState<Readonly<Record<string, StoredPicture>>>({});
  const urls = useRef<string[]>([]);

  const revoke = useCallback(() => {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
  }, []);

  useEffect(() => revoke, [revoke]);

  function add(picture: MarkPicture): StoredPicture {
    const url = URL.createObjectURL(picture.blob);
    urls.current.push(url);
    const stored = { ...picture, url, id: url };
    setPictures((current) => ({ ...current, [stored.id]: stored }));
    return stored;
  }

  function clear() {
    revoke();
    setPictures({});
  }

  return { pictures, add, clear };
}
