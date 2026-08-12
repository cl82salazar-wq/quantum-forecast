"use client";

import { useId, useState } from "react";
import { CircleHelp } from "lucide-react";
import { cn } from "@/lib/utils";

/** Inline “what does this mean?” for beginners */
export function HelpTip({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <span className={cn("relative inline-flex items-center gap-1", className)}>
      <span>{label}</span>
      <button
        type="button"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
      >
        <CircleHelp className="h-3.5 w-3.5" />
        <span className="sr-only">Explain {label}</span>
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className="absolute left-0 top-full z-50 mt-1 w-64 rounded-lg border border-border bg-surface-elevated p-3 text-left text-xs font-normal leading-relaxed text-muted-foreground shadow-lg normal-case tracking-normal"
        >
          {children}
        </span>
      ) : null}
    </span>
  );
}
