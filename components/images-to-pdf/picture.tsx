import { FULL_CROP, finalSize } from "@/lib/pdf/images-to-pdf-plan";
import type { ReadyImage } from "./use-images";

type Look = Pick<ReadyImage, "url" | "width" | "height" | "rotation" | "crop">;

/** An image as it will be in the PDF, cropped and turned, inside an <svg>. */
export function Picture({ image, x = 0, y = 0, width }: { image: Look; x?: number; y?: number; width: number }) {
  const { url, rotation, crop } = image;
  const { left, top, right, bottom } = crop ?? FULL_CROP;
  const size = finalSize(image);
  const kept = finalSize({ ...image, rotation: 0 });
  const scale = width / size.width;
  const middle = [x + width / 2, y + (size.height * scale) / 2];
  return (
    <g transform={`translate(${middle.join(" ")}) rotate(${rotation}) scale(${scale})`}>
      <svg
        x={-kept.width / 2}
        y={-kept.height / 2}
        width={kept.width}
        height={kept.height}
        viewBox={`${left * image.width} ${top * image.height} ${(right - left) * image.width} ${(bottom - top) * image.height}`}
      >
        <image href={url} width={image.width} height={image.height} preserveAspectRatio="none" />
      </svg>
    </g>
  );
}

/** Only that image, as large as its container allows. */
export function WholePicture({ image, label, className }: { image: Look; label?: string; className?: string }) {
  const { width, height } = finalSize(image);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <Picture image={image} width={width} />
    </svg>
  );
}
