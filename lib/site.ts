export const SITE_NAME = "PDF Leafmark";
export const SITE_TAGLINE = "Free PDF tools that run in your browser. Your files never leave your device.";
export const GITHUB_URL = "https://github.com/Pdf-Leafmark/pdfleafmark";

/** Full SHA of the commit this build was made from, or "" if unknown. Set in next.config.ts. */
export const COMMIT_SHA = /^[0-9a-f]{40}$/.test(process.env.NEXT_PUBLIC_COMMIT_SHA ?? "")
  ? (process.env.NEXT_PUBLIC_COMMIT_SHA as string)
  : "";

export function commitUrl(sha: string): string {
  return `${GITHUB_URL}/commit/${sha}`;
}
