"use client";

import { Crop as CropIcon, RotateCwSquare, Trash2 } from "lucide-react";
import { ThumbSlot } from "@/components/tool/page-thumb";
import { SortableTile, SortableTiles, TileButton } from "@/components/tool/sortable-tiles";
import { WholePicture } from "./picture";
import { isReady, type ListedImage } from "./use-images";

interface ImageSorterProps {
  images: readonly ListedImage[];
  onMove: (from: number, to: number) => void;
  onRotate: (id: string) => void;
  onCrop: (id: string) => void;
  onRemove: (id: string) => void;
}

/** The chosen images as a grid of tiles, in the order they get in the PDF. */
export function ImageSorter({ images, onMove, onRotate, onCrop, onRemove }: ImageSorterProps) {
  return (
    <SortableTiles
      label="Images, in the order of the PDF"
      noun="image"
      tiles={images.map(({ id, file }) => ({ id, name: file.name }))}
      onMove={onMove}
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
    >
      {images.map((image, index) => {
        const { id, file } = image;
        const ready = isReady(image);
        return (
          <SortableTile key={id} id={id} name={file.name} index={index} count={images.length} onMove={onMove}>
            <ThumbSlot>
              {ready ? (
                <WholePicture image={image} label={file.name} className="size-full p-1.5" />
              ) : (
                <div className="size-full animate-pulse bg-muted-foreground/15" aria-hidden="true" />
              )}
            </ThumbSlot>
            {/* File names are untrusted: rendered as plain text only. */}
            <p className="mt-1 truncate px-1 text-center text-xs text-muted-foreground" title={file.name}>
              {file.name}
            </p>
            <div className="mt-1 flex justify-between border-t pt-1">
              <TileButton
                tip="Rotate 90° clockwise"
                label={`Rotate ${file.name}`}
                icon={<RotateCwSquare aria-hidden="true" />}
                disabled={!ready}
                onClick={() => onRotate(id)}
              />
              <TileButton
                tip="Crop"
                label={`Crop ${file.name}`}
                icon={<CropIcon aria-hidden="true" />}
                disabled={!ready}
                onClick={() => onCrop(id)}
              />
              <TileButton
                tip="Remove"
                label={`Remove ${file.name}`}
                icon={<Trash2 aria-hidden="true" />}
                onClick={() => onRemove(id)}
                removes
              />
            </div>
          </SortableTile>
        );
      })}
    </SortableTiles>
  );
}
