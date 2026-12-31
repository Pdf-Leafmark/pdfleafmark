"use client";

import { useEffect, useRef, useState } from "react";
import type { OpenFailure } from "@/lib/browser/open-image";
import { moveItem } from "@/lib/files";
import type { ImageType } from "@/lib/pdf/image-type";
import { sortImages, type ImageShape, type SortOrder } from "@/lib/pdf/images-to-pdf-plan";

interface AddedImage {
  id: string;
  file: File;
}

/** An image that was read and can be used. */
export interface ReadyImage extends AddedImage, ImageShape {
  status: "ready";
  type: ImageType;
  /** blob: URL of a small picture of it. */
  url: string;
}

export type ListedImage = (AddedImage & { status: "loading" }) | ReadyImage;

export interface FailedImage {
  name: string;
  reason: OpenFailure | "load";
}

export const isReady = (image: ListedImage): image is ReadyImage => image.status === "ready";

let nextId = 0;

/**
 * The chosen images, in memory only. Each is opened as soon as it is added, one at a time to keep
 * memory low on phones. The ones that can't be opened are taken out and reported together.
 */
export function useImages(onFailed: (failed: readonly FailedImage[], added: number) => void) {
  const [images, setImages] = useState<readonly ListedImage[]>([]);
  /** Previews by image, so each URL is freed exactly once. An image without an entry was removed. */
  const urls = useRef(new Map<string, string | null>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const map = urls.current;
    return () => {
      for (const url of map.values()) if (url) URL.revokeObjectURL(url);
      map.clear();
    };
  }, []);

  function release(id: string) {
    const url = urls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.current.delete(id);
  }

  async function openAll(added: readonly AddedImage[]) {
    const failed: FailedImage[] = [];
    let opened = 0;
    // Loaded on first use, which keeps it out of the initial page load.
    const client = await import("@/lib/browser/open-image").catch(() => null);
    for (const { id, file } of added) {
      if (!urls.current.has(id)) continue; // removed while waiting
      try {
        if (!client) throw { reason: "load" };
        const { preview, ...details } = await client.openImage(file);
        if (!urls.current.has(id)) continue;
        const url = URL.createObjectURL(preview);
        urls.current.set(id, url);
        const ready: ReadyImage = { id, file, status: "ready", ...details, url, rotation: 0, crop: null };
        setImages((now) => now.map((image) => (image.id === id ? ready : image)));
        opened += 1;
      } catch (error) {
        if (!urls.current.has(id)) continue;
        failed.push({ name: file.name, reason: (error as { reason?: OpenFailure }).reason ?? "invalid" });
        release(id);
        setImages((now) => now.filter((image) => image.id !== id));
      }
    }
    if (failed.length > 0) onFailed(failed, opened);
  }

  return {
    images,
    add(files: readonly File[]) {
      const added = files.map((file) => ({ id: `i${nextId++}`, file, status: "loading" as const }));
      for (const { id } of added) urls.current.set(id, null);
      setImages((now) => [...now, ...added]);
      queue.current = queue.current.then(() => openAll(added));
    },
    change(id: string, changes: Partial<Pick<ImageShape, "rotation" | "crop">>) {
      setImages((now) => now.map((image) => (image.id === id && isReady(image) ? { ...image, ...changes } : image)));
    },
    move: (from: number, to: number) => setImages((now) => moveItem(now, from, to)),
    sort: (order: SortOrder) => setImages((now) => sortImages(now, order)),
    remove(id: string) {
      release(id);
      setImages((now) => now.filter((image) => image.id !== id));
    },
    clear() {
      for (const id of [...urls.current.keys()]) release(id);
      setImages([]);
    },
  };
}
