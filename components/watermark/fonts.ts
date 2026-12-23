/**
 * Fonts for text watermarks. next/font downloads them at build time and serves them from our own
 * origin. `preload: false` means a visitor downloads a font only after choosing it.
 *
 * All are under the SIL Open Font License 1.1, allowed for this tool only (AGENTS.md > Licensing).
 * When adding one, add its notice to public/licenses/fonts.txt.
 */
import {
  Bebas_Neue,
  Caveat,
  Courier_Prime,
  Dancing_Script,
  Geist,
  Lora,
  Merriweather,
  Montserrat,
  Oswald,
  Pacifico,
  Playfair_Display,
  Stardos_Stencil,
} from "next/font/google";

// next/font needs each call to be a constant with literal options.
const geist = Geist({ weight: "700", preload: false });
const montserrat = Montserrat({ weight: "700", preload: false });
const merriweather = Merriweather({ weight: "700", preload: false });
const playfair = Playfair_Display({ weight: "700", preload: false });
const lora = Lora({ weight: "700", preload: false });
const courierPrime = Courier_Prime({ weight: "700", preload: false });
const oswald = Oswald({ weight: "600", preload: false });
const bebasNeue = Bebas_Neue({ weight: "400", preload: false });
const caveat = Caveat({ weight: "700", preload: false });
const dancingScript = Dancing_Script({ weight: "700", preload: false });
const pacifico = Pacifico({ weight: "400", preload: false });
const stardosStencil = Stardos_Stencil({ weight: "700", preload: false });

export interface MarkFont {
  name: string;
  /** CSS font-family value. */
  family: string;
  weight: number;
}

const font = (name: string, { style }: { style: { fontFamily: string; fontWeight?: number } }): MarkFont => ({
  name,
  family: style.fontFamily,
  weight: style.fontWeight ?? 400,
});

export const FONT_GROUPS: readonly { label: string; fonts: readonly MarkFont[] }[] = [
  { label: "Sans serif", fonts: [font("Geist", geist), font("Montserrat", montserrat)] },
  {
    label: "Serif",
    fonts: [font("Merriweather", merriweather), font("Playfair Display", playfair), font("Lora", lora)],
  },
  { label: "Condensed", fonts: [font("Oswald", oswald), font("Bebas Neue", bebasNeue)] },
  {
    label: "Handwriting",
    fonts: [font("Caveat", caveat), font("Dancing Script", dancingScript), font("Pacifico", pacifico)],
  },
  { label: "Typewriter and stencil", fonts: [font("Courier Prime", courierPrime), font("Stardos Stencil", stardosStencil)] },
];

export const DEFAULT_FONT = FONT_GROUPS[0].fonts[0];

export const findFont = (name: string): MarkFont =>
  FONT_GROUPS.flatMap((group) => group.fonts).find((f) => f.name === name) ?? DEFAULT_FONT;
