// SPDX-License-Identifier: AGPL-3.0-only
import { MAX_PIXELS_COMPUTER, MAX_PIXELS_PHONE } from "@/lib/pdf/image-plan";

/** Most pixels in one image. Phones and tablets can't make images as large as computers can. */
export const maxPixels = () => (window.matchMedia("(pointer: coarse)").matches ? MAX_PIXELS_PHONE : MAX_PIXELS_COMPUTER);
