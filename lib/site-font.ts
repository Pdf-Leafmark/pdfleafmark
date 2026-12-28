// next/font downloads the font at build time and serves it from our own origin.
// This is the only place that sets it up: a second copy would have the same name and replace it.
import { Geist } from "next/font/google";

export const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});
