import { LockKeyhole } from "lucide-react";

export function TrustBadge() {
  return (
    <p className="inline-flex items-center gap-2 rounded-full border bg-secondary px-3 py-1.5 text-sm text-secondary-foreground">
      <LockKeyhole className="size-4 text-primary" aria-hidden="true" />
      <span>
        <strong className="font-medium">On-device:</strong> files stay in your browser and are never sent to a server.
      </span>
    </p>
  );
}
