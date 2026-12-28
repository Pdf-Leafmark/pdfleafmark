"use client";

import { Redo2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ANNOTATE_TOOLS } from "./tools";
import type { Editor } from "./use-editor";

/** Undo, redo and delete, above the tools. Only their icons fit beside the page. */
export function ActionBar({ editor }: { editor: Editor }) {
  const { selected } = editor;
  const actions = [
    { label: "Undo", icon: Undo2, enabled: editor.canUndo, run: editor.undo },
    { label: "Redo", icon: Redo2, enabled: editor.canRedo, run: editor.redo },
    { label: "Delete", icon: Trash2, enabled: selected !== null, run: () => selected && editor.remove(selected.id) },
  ];
  return (
    <div role="group" aria-label="Changes" className="flex justify-around border-b p-1">
      {actions.map(({ label, icon: Icon, enabled, run }) => (
        <Button key={label} variant="ghost" title={label} className="px-3 md:relative" disabled={!enabled} onClick={run}>
          <Icon aria-hidden="true" />
          <span className="md:sr-only">{label}</span>
        </Button>
      ))}
    </div>
  );
}

/** The tools, with their names. One row that scrolls sideways on phones. */
export function ToolButtons({ editor }: { editor: Editor }) {
  return (
    <div role="group" aria-label="Tools" className="flex gap-1 overflow-x-auto p-1.5 md:grid md:grid-cols-2">
      {ANNOTATE_TOOLS.map(({ name, label, icon: Icon }) => {
        const current = editor.tool === name;
        return (
          <button
            key={name}
            type="button"
            aria-pressed={current}
            onClick={() => editor.setTool(name)}
            className={cn(
              "flex min-h-14 min-w-18 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-md px-1 text-xs font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
              "md:min-h-13 md:min-w-0",
              current ? "bg-primary text-primary-foreground" : "hover:bg-accent",
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
