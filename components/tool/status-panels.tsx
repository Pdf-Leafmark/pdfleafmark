"use client";

import type { ReactNode } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Progress bar plus a Cancel button, shown while a worker is running. */
export function ProgressPanel({ label, percent, onCancel }: { label: string; percent: number; onCancel: () => void }) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="rounded-xl border bg-card p-6">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-medium">{label}</p>
        <p className="text-sm text-muted-foreground tabular-nums">{value}%</p>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="mt-3 h-2 overflow-hidden rounded-full bg-secondary"
      >
        {/* Only rendered after user action, so this inline style never reaches the prerendered HTML (CSP style-src 'self'). */}
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${value}%` }} />
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Success state: a prominent download action and a Start over link. */
export function ResultPanel({
  title,
  detail,
  action,
  onStartOver,
}: {
  title: string;
  detail: string;
  action: ReactNode;
  onStartOver: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border bg-card px-6 py-10 text-center">
      <CircleCheck className="size-10 text-success" aria-hidden="true" />
      <div>
        <p className="text-lg font-semibold">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      </div>
      {action}
      <Button variant="link" onClick={onStartOver}>
        Start over
      </Button>
    </div>
  );
}

/** Error message that says what happened and what to do next. */
export function ErrorMessage({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
      <div className="flex-1">{children}</div>
      {onDismiss && (
        <Button variant="ghost" className="-my-2" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
    </div>
  );
}
