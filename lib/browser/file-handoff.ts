// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Opens another page of this site in a new tab and gives it a file the visitor already chose, so
 * they do not have to choose it again.
 *
 * The file goes straight from tab to tab with postMessage: it stays in memory, and is never
 * stored or put in a URL. Both sides only talk to this site's own origin, and only to the tab
 * they opened or were opened by (AGENTS.md > Security > Code rules).
 *
 *   new tab  -> "file-wanted"  once it is ready to receive
 *   this tab -> "file"         once, and then it stops listening
 */

const WANTED = "pdfleafmark:file-wanted";
const FILE = "pdfleafmark:file";

const typeOf = (data: unknown): unknown =>
  typeof data === "object" && data !== null && "type" in data ? data.type : undefined;

let stopOffering: (() => void) | null = null;

/** Returns false if the browser did not open a tab. Call it from a click, or it will be blocked. */
export function openWithFile(path: string, file: File): boolean {
  const tab = window.open(path, "_blank");
  if (!tab) return false;

  stopOffering?.(); // only the last opened tab can still ask
  const { origin } = window.location;
  function onMessage(event: MessageEvent<unknown>) {
    if (event.origin !== origin || event.source !== tab || typeOf(event.data) !== WANTED) return;
    stopOffering?.();
    tab?.postMessage({ type: FILE, file }, origin);
  }
  window.addEventListener("message", onMessage);
  stopOffering = () => {
    window.removeEventListener("message", onMessage);
    stopOffering = null;
  };
  return true;
}

/** Asks the tab that opened this one for its file, if there is such a tab. Returns a way to stop waiting. */
export function receiveFile(onFile: (file: File) => void): () => void {
  const opener = window.opener as Window | null;
  if (!opener) return () => {};

  const { origin } = window.location;
  function onMessage(event: MessageEvent<unknown>) {
    if (event.origin !== origin || event.source !== opener || typeOf(event.data) !== FILE) return;
    const { file } = event.data as { file?: unknown };
    if (!(file instanceof File)) return;
    stop();
    onFile(file);
  }
  const stop = () => window.removeEventListener("message", onMessage);
  window.addEventListener("message", onMessage);
  // Not delivered if the opener has moved on to another site.
  opener.postMessage({ type: WANTED }, origin);
  return stop;
}
