import type { MouseEvent, ReactNode } from "react";
import { openWithFile } from "@/lib/browser/file-handoff";
import type { ThumbnailFailure } from "@/lib/browser/pdf-thumbnail";
import { TOOLS, toolHref } from "@/lib/tools";
import type { DocumentState } from "./use-page-previews";

/** "password": needs one to open. "restrictions": opens, but its settings forbid changes or copying. */
export type Protection = "password" | "restrictions";

const REMOVE_PASSWORD_HREF = toolHref(TOOLS.find((tool) => tool.slug === "remove-pdf-password")!);

/**
 * Opens the remove password tool in a new tab, so the files already chosen in this tool stay where
 * they are. The protected file is opened there too.
 */
export function RemovePasswordLink({ file, children }: { file?: File | null; children: ReactNode }) {
  function open(event: MouseEvent) {
    // Ctrl, Cmd or Shift click: let the browser do what was asked, without the file.
    if (!file || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // If the tab is blocked, the plain link still works.
    if (openWithFile(REMOVE_PASSWORD_HREF, file)) event.preventDefault();
  }

  return (
    <a
      href={REMOVE_PASSWORD_HREF}
      target="_blank"
      rel="noopener"
      onClick={open}
      className="rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** Says that a PDF is protected and links to the tool that fixes it, which opens `file`. */
export function ProtectedMessage({ protection, file }: { protection: Protection; file?: File | null }) {
  return protection === "password" ? (
    <>
      This PDF is password protected. <RemovePasswordLink file={file}>Remove the password here</RemovePasswordLink>, then try again.
    </>
  ) : (
    <>
      This PDF has restrictions that stop it from being changed or copied.{" "}
      <RemovePasswordLink file={file}>Remove them here</RemovePasswordLink>, then try again.
    </>
  );
}

/** Why a PDF could not be opened and what to do next. */
export function openErrorMessage(reason: ThumbnailFailure, file: File | null): ReactNode {
  switch (reason) {
    case "password":
      return <ProtectedMessage protection="password" file={file} />;
    case "certificate":
      return "This PDF is protected with a certificate, not a password, so it can't be opened here. Ask the person who sent it for an unprotected copy.";
    case "timeout":
      return "Opening this PDF took too long, so it was stopped. The file may be damaged. Try another file.";
    default:
      return "This file can't be read. It may be damaged. Choose a different file.";
  }
}

/** What stops a tool that copies from PDFs, without changing them, from using the opened file, or null if nothing does. */
export function copyProblem(doc: DocumentState, file: File | null): ReactNode {
  if (doc.status === "error") return openErrorMessage(doc.reason, file);
  if (doc.status === "ready" && !doc.canCopy) return <ProtectedMessage protection="restrictions" file={file} />;
  return null;
}

/**
 * What stops a tool that changes PDFs from using the opened file, or null if nothing does.
 * pdf-lib cannot change an encrypted file, even one that opens without a password.
 */
export function editProblem(doc: DocumentState, file: File | null): ReactNode {
  if (doc.status === "error") return openErrorMessage(doc.reason, file);
  if (doc.status === "ready" && doc.encrypted) return <ProtectedMessage protection="restrictions" file={file} />;
  return null;
}
