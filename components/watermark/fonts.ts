/**
 * Fonts for the text that visitors add to a PDF: watermarks, annotations and typed signatures.
 * next/font downloads them at build time and serves them from our own origin. Geist is the site's
 * own font, so it is always there. For the others, `preload: false` means a visitor downloads a font only after choosing it.
 *
 * All are under the SIL Open Font License 1.1, allowed for these tools only (AGENTS.md > Licensing).
 * When adding one, add its notice to public/licenses/fonts.txt.
 */
import {
  Bebas_Neue,
  Caveat,
  Courier_Prime,
  Dancing_Script,
  Lora,
  Merriweather,
  Montserrat,
  Oswald,
  Pacifico,
  Playfair_Display,
  Stardos_Stencil,
} from "next/font/google";
import { geistSans } from "@/lib/site-font";

// next/font needs each call to be a constant with literal options.
const montserrat = Montserrat({ weight: ["400", "700"], preload: false });
const merriweather = Merriweather({ weight: ["400", "700"], preload: false });
const playfair = Playfair_Display({ weight: ["400", "700"], preload: false });
const lora = Lora({ weight: ["400", "700"], preload: false });
const courierPrime = Courier_Prime({ weight: ["400", "700"], preload: false });
const oswald = Oswald({ weight: ["400", "600"], preload: false });
const bebasNeue = Bebas_Neue({ weight: "400", preload: false });
const caveat = Caveat({ weight: ["400", "700"], preload: false });
const dancingScript = Dancing_Script({ weight: ["400", "700"], preload: false });
const pacifico = Pacifico({ weight: "400", preload: false });
const stardosStencil = Stardos_Stencil({ weight: ["400", "700"], preload: false });

export interface MarkFont {
  name: string;
  /** CSS font-family value. */
  family: string;
  /** The bold weight, or the only one. Watermarks use it. */
  weight: number;
  /** The normal weight, or null if the font has only one. */
  regular: number | null;
}

const font = (name: string, { style }: { style: { fontFamily: string } }, weight = 700): MarkFont => ({
  name,
  family: style.fontFamily,
  weight,
  regular: weight === 400 ? null : 400,
});

export const FONT_GROUPS: readonly { label: string; fonts: readonly MarkFont[] }[] = [
  { label: "Sans serif", fonts: [font("Geist", geistSans), font("Montserrat", montserrat)] },
  {
    label: "Serif",
    fonts: [font("Merriweather", merriweather), font("Playfair Display", playfair), font("Lora", lora)],
  },
  { label: "Condensed", fonts: [font("Oswald", oswald, 600), font("Bebas Neue", bebasNeue, 400)] },
  {
    label: "Handwriting",
    fonts: [font("Caveat", caveat), font("Dancing Script", dancingScript), font("Pacifico", pacifico, 400)],
  },
  { label: "Typewriter and stencil", fonts: [font("Courier Prime", courierPrime), font("Stardos Stencil", stardosStencil)] },
];

export const DEFAULT_FONT = FONT_GROUPS[0].fonts[0];

export const findFont = (name: string): MarkFont =>
  FONT_GROUPS.flatMap((group) => group.fonts).find((f) => f.name === name) ?? DEFAULT_FONT;
