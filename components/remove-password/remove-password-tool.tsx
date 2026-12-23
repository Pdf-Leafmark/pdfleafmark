"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, LockKeyhole } from "lucide-react";
import { DropZone } from "@/components/tool/drop-zone";
import { FileCard } from "@/components/tool/file-card";
import { openErrorMessage } from "@/components/tool/open-problem";
import { SavePanel, useSaveRun } from "@/components/tool/save-run";
import { ErrorMessage } from "@/components/tool/status-panels";
import { usePagePreviews } from "@/components/tool/use-page-previews";
import { Button } from "@/components/ui/button";
import { receiveFile } from "@/lib/browser/file-handoff";
import { MAX_REMOVE_PASSWORD_BYTES, pickOnePdf } from "@/lib/files";
import { safeBaseName } from "@/lib/pdf/split-plan";
import { TOOLS, toolHref } from "@/lib/tools";

/** No page is rendered here: the file is only opened to see how it is protected. */
const PREVIEW_WIDTH = 1;

const NEXT_TOOLS = TOOLS.filter((tool) => ["merge-pdf", "split-pdf", "organize-pdf"].includes(tool.slug));

/** How long to wait for a file from the tab that opened this one, e.g. after a reload, when none comes. */
const HANDOFF_WAIT_MS = 1000;

const noChanges = () => () => {};
const wasOpenedByTab = () => window.opener !== null;

const WRONG_PASSWORD = "That password didn't open the file. Check capital letters and try again.";

function runErrorMessage(reason: string | undefined): string {
  switch (reason) {
    case "encrypted":
      return "This PDF is protected in a way that can't be removed here. Ask the person who sent it for an unprotected copy.";
    case "invalid":
      return "This PDF can't be read. It may be damaged. Try another file.";
    case "memory":
    case "worker":
      return "Your browser ran out of memory. Try a smaller file, or use a computer instead of a phone.";
    case "timeout":
      return "This took too long and was stopped. The file may be damaged. Try another file.";
    case "load":
      return "The tool could not load. Check your connection and try again. Your file stays on your device.";
    default:
      return "Something went wrong. Your file is still here, so you can try again.";
  }
}

export function RemovePasswordTool() {
  const [file, setFile] = useState<File | null>(null);
  // Kept in memory only, and cleared as soon as it has worked or the file is closed.
  const [password, setPassword] = useState("");
  const [wrongPassword, setWrongPassword] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [announcement, setAnnouncement] = useState("");
  // True while a file may still arrive from another tool. The prerendered page cannot know, so it says no.
  const openedByTab = useSyncExternalStore(noChanges, wasOpenedByTab, () => false);
  const [handoffOver, setHandoffOver] = useState(false);
  const { doc } = usePagePreviews(file, PREVIEW_WIDTH);
  const needsPassword = doc.status === "error" && doc.reason === "password";
  const what = needsPassword ? "password" : "restrictions";
  const save = useSaveRun({
    tool: "remove-pdf-password",
    toolName: "remove password",
    setError,
    announce: setAnnouncement,
    wording: {
      started: `Removing the ${what}.`,
      progress: `Removing the ${what}`,
      done: needsPassword ? "The password is removed" : "The restrictions are removed",
      failed: `The ${what} could not be removed.`,
      cancelled: "Cancelled. Your file is still here.",
      error: runErrorMessage,
    },
    onFailure: (reason) => {
      if (reason !== "wrong-password") return false;
      setWrongPassword(true); // shown next to the password box, which has role="alert"
      return true;
    },
  });

  function closeFile() {
    save.reset();
    setFile(null);
    setPassword("");
    setWrongPassword(false);
    setError(null);
  }

  function selectFile(files: File[]) {
    const picked = pickOnePdf(files, MAX_REMOVE_PASSWORD_BYTES, "opens");
    setError(picked.error);
    if (!picked.file) return;
    setFile(picked.file);
    setAnnouncement(`${picked.file.name} opened.`);
  }

  // Opened from another tool's "Remove the password here" link: continue with the file from there.
  const onHandedFile = useEffectEvent((handed: File) => {
    setHandoffOver(true);
    if (!file) selectFile([handed]);
  });
  useEffect(() => {
    const stop = receiveFile((handed) => onHandedFile(handed));
    const timer = setTimeout(() => setHandoffOver(true), HANDOFF_WAIT_MS);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);

  function startOver() {
    closeFile();
    setAnnouncement("Cleared. Select a PDF file to start again.");
  }

  function start() {
    if (!file) return;
    setWrongPassword(false);
    void save.start({
      name: `${safeBaseName(file.name)}-unlocked.pdf`,
      load: async () => {
        const { runRemovePassword } = await import("@/lib/browser/remove-password-client");
        return (onProgress) => {
          const run = runRemovePassword(file, needsPassword ? password : "", onProgress);
          // The save run handles failures; this only forgets a password that is no longer needed.
          run.result.then(() => setPassword(""), () => {});
          return run;
        };
      },
    });
  }

  function protection() {
    if (needsPassword) {
      return (
        <PasswordForm
          password={password}
          wrong={wrongPassword}
          onChange={(value) => {
            setPassword(value);
            setWrongPassword(false);
          }}
          onSubmit={start}
        />
      );
    }
    if (doc.status === "error") return <ErrorMessage>{openErrorMessage(doc.reason, file)}</ErrorMessage>;
    return doc.status === "ready" && doc.encrypted ? <Restrictions onRemove={start} /> : <NotProtected />;
  }

  function content() {
    if (save.phase.kind !== "editing") return <SavePanel save={save} onStartOver={startOver} />;
    if (!file && openedByTab && !handoffOver) return <Opening />;
    if (!file) return <DropZone onFiles={selectFile} buttonLabel="Select a PDF file" multiple={false} />;
    if (doc.status === "loading") return <Opening onChooseOther={startOver} />;
    return (
      <div className="flex animate-in flex-col gap-4 duration-200 fade-in">
        <FileCard file={file} pages={needsPassword && "Password protected"} onChooseOther={startOver} />
        {protection()}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorMessage onDismiss={() => setError(null)}>{error}</ErrorMessage>}
      {/* Tall enough for every step, so the text below the tool stays still. */}
      <div className="grid min-h-104 sm:min-h-80">{content()}</div>
      {/* Screen-reader announcements for progress and results. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

/** Fills the same space as the drop zone, so the step from one to the other is not a jump. */
function Opening({ onChooseOther }: { onChooseOther?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed bg-card px-6 text-center">
      <p className="text-sm text-muted-foreground" role="status">
        Opening the PDF…
      </p>
      {onChooseOther && (
        // Only fades in for a file that is slow to open, so it does not flash by.
        <Button
          variant="outline"
          className="animate-in delay-1000 duration-200 fade-in fill-mode-both"
          onClick={onChooseOther}
        >
          Choose a different file
        </Button>
      )}
    </div>
  );
}

function Panel({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:p-6">
      <p className="flex items-center gap-2.5 font-semibold">
        {icon}
        {title}
      </p>
      {children}
    </div>
  );
}

const lockIcon = <LockKeyhole className="size-5 shrink-0 text-primary" aria-hidden="true" />;

interface PasswordFormProps {
  password: string;
  wrong: boolean;
  onChange: (password: string) => void;
  onSubmit: () => void;
}

function PasswordForm({ password, wrong, onChange, onSubmit }: PasswordFormProps) {
  const [shown, setShown] = useState(false);
  const inputId = useId();
  const errorId = useId();
  const helpId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  // The progress bar replaced the form, so after a wrong password the focus has to be put back.
  useEffect(() => {
    if (wrong) inputRef.current?.focus();
  }, [wrong]);

  function submit(event: FormEvent) {
    event.preventDefault(); // never a real form submission, which would put data in a request
    if (password !== "") onSubmit();
  }

  return (
    <Panel icon={lockIcon} title="This PDF needs a password to open">
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor={inputId} className="font-medium">
          Password
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            {/* No name attribute, so the password can never become part of a URL. */}
            <input
              ref={inputRef}
              id={inputId}
              type={shown ? "text" : "password"}
              value={password}
              onChange={(e) => onChange(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={wrong}
              aria-describedby={wrong ? errorId : helpId}
              // text-base keeps iOS Safari from zooming in on focus.
              className="h-12 w-full rounded-md border bg-background pr-20 pl-3 text-base focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive"
            />
            <Button
              variant="ghost"
              type="button"
              className="absolute top-0.5 right-0.5 px-4"
              aria-label={shown ? "Hide password" : "Show password"}
              onClick={() => setShown(!shown)}
            >
              {shown ? "Hide" : "Show"}
            </Button>
          </div>
          <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={password === ""}>
            Remove password
          </Button>
        </div>
        {/* One takes the other's place, so the form keeps its height and the page stays still. */}
        {wrong ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {WRONG_PASSWORD}
          </p>
        ) : (
          <p id={helpId} className="text-sm text-muted-foreground">
            The password is used on your device only. It is never saved or sent.
          </p>
        )}
      </form>
    </Panel>
  );
}

function Restrictions({ onRemove }: { onRemove: () => void }) {
  return (
    <Panel icon={lockIcon} title="This PDF has restrictions">
      <p className="max-w-2xl text-sm text-muted-foreground">
        It opens without a password, but its settings limit things like editing, printing or copying. Continue only if
        you have the right to change this file.
      </p>
      <Button size="lg" className="w-full sm:w-auto sm:self-start" onClick={onRemove}>
        Remove restrictions
      </Button>
    </Panel>
  );
}

function NotProtected() {
  return (
    <Panel
      icon={<CircleCheck className="size-5 shrink-0 text-success" aria-hidden="true" />}
      title="This PDF has no password"
    >
      <p className="text-sm text-muted-foreground">There is nothing to remove. You can use it in any of our tools.</p>
      <div className="flex flex-wrap gap-2">
        {NEXT_TOOLS.map((tool) => (
          <Button key={tool.slug} variant="outline" asChild>
            <Link href={toolHref(tool)}>{tool.name}</Link>
          </Button>
        ))}
      </div>
    </Panel>
  );
}
