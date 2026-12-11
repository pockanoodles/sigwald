"use client";

import { useEffect, useRef } from "react";

import { Input } from "@/components/ui/input";

import { cn } from "@/lib/utils";

interface QuickAddProps {
  open: boolean;
  title: string;
  onTitleChange: (v: string) => void;
  onSubmit: () => void;
  onOpenChange: (open: boolean) => void;
  acting: boolean;
  error: string | null;
}

/** Just under the top bar, which holds the button that opens this. */
const BELOW_BAR =
  "top-[calc(theme(spacing.topbar)+env(safe-area-inset-top,0px))]";

/**
 * Focus's quick add (docs/focus-mode.md §3): a panel that drops from the top
 * bar's Add Task button. It stays mounted so it can ease out as well as in;
 * while closed it is `inert`, so it takes no clicks, focus or screen-reader
 * attention. The scrim starts below the bar, so the button stays a toggle.
 */
export function QuickAdd({
  open,
  title,
  onTitleChange,
  onSubmit,
  onOpenChange,
  acting,
  error,
}: QuickAddProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const wasOpen = useRef(open);

  useEffect(() => {
    // Every way out (Escape, the scrim, the bar button, a saved task) ends
    // here: focus goes back to the button that opened it rather than dropping
    // to <body> when the focused input turns inert.
    if (wasOpen.current && !open) {
      const panel = document.getElementById("focus-quick-add");
      const active = document.activeElement;
      if (!active || active === document.body || panel?.contains(active)) {
        document
          .querySelector<HTMLElement>('[aria-controls="focus-quick-add"]')
          ?.focus();
      }
    }
    wasOpen.current = open;
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  return (
    <>
      {/* Pointer-only: Escape and the bar button close it from the keyboard. */}
      <div
        aria-hidden
        className={cn(
          "fixed inset-x-0 bottom-0 z-[55] bg-black/30 transition-opacity duration-ui ease-field motion-reduce:transition-none",
          BELOW_BAR,
          open ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={() => onOpenChange(false)}
      />
      <div
        id="focus-quick-add"
        role="dialog"
        aria-label="Quick add"
        inert={!open}
        className={cn(
          "fixed left-3 right-3 z-[60] mt-2 origin-top-right border border-border bg-background p-4 shadow-lg md:left-auto md:w-[26rem]",
          "transition-[opacity,transform] duration-ui ease-field motion-reduce:transition-none",
          BELOW_BAR,
          open
            ? "translate-y-0 scale-100 opacity-100"
            : "pointer-events-none -translate-y-2 scale-[0.97] opacity-0"
        )}
      >
        <p className="mb-2 text-sm font-medium">Quick add</p>
        <Input
          ref={inputRef}
          placeholder="Task title — Enter to save"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSubmit();
            }
          }}
          disabled={acting}
        />
        {error ? (
          <p className="mt-2 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </>
  );
}
