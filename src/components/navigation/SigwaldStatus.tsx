"use client";

import { useEffect } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useContribution } from "@/modules/client";
import type { ModuleId } from "@/modules/types";

import {
  countDanger,
  countDueToday,
  useSigwaldStatusStore,
} from "@/store/sigwaldStatus";
import { useOnModules } from "@/store/modules";

/**
 * The always-on count of what's outstanding — the app top bar's status item,
 * in the sense the macOS menu bar means it: the same numbers in the same
 * place on every *route*, so "how bad is it right now" never costs a
 * navigation. After them, each module that's on may add one count of its
 * own (Courses: unseen Canvas activity).
 *
 * It used to be the second line of a page's header, which meant the one
 * number worth glancing at was the one you had to be on the right page to
 * see. Clicking it goes to Tasks, where the list behind the numbers lives.
 *
 * Deliberately desktop-only (`lg:` and up): at 393px the bar has to hold a nav
 * toggle, a title and a create button, and three counts plus a narrative do not
 * fit beside them. So this is route-invariant, not viewport-invariant — below
 * `lg` the numbers are not shown anywhere, which is an accepted trade rather
 * than an oversight.
 */
export function SigwaldStatus() {
  const pathname = usePathname();
  const tasks = useSigwaldStatusStore((s) => s.tasks);
  const slotNarrative = useSigwaldStatusStore((s) => s.slotNarrative);
  const status = useSigwaldStatusStore((s) => s.status);
  const load = useSigwaldStatusStore((s) => s.load);

  const modules = useOnModules();

  // Refresh on navigation. The store throttles this, so moving between pages
  // is free; it just means the counts can't go stale while you work.
  useEffect(() => {
    load();
  }, [load, pathname]);

  const danger = countDanger(tasks);

  return (
    // Left of the page's actions and right-aligned, taking the room that's
    // free: counts that arrive or change never shove a control, and where the
    // bar is short they give way before a page's own controls do.
    <div className="hidden w-0 flex-1 items-center justify-end gap-x-1.5 overflow-hidden text-xs uppercase tracking-[0.04em] text-muted-foreground tabular-nums lg:flex">
      {status === "error" ? (
        <span>Queue unavailable</span>
      ) : status === "ready" ? (
        <Link
          href="/focus?view=all"
          className="flex flex-none items-center gap-x-1.5 transition-colors duration-150 hover:text-foreground"
          title="Open all tasks"
        >
          <span>{tasks.length} open</span>
          <span aria-hidden>·</span>
          <span>{countDueToday(tasks)} due today</span>
          {danger > 0 ? (
            <>
              <span aria-hidden>·</span>
              <span className="font-semibold text-destructive">
                {danger} in danger
              </span>
            </>
          ) : null}
          {slotNarrative ? (
            <>
              <span aria-hidden className="hidden 2xl:inline">
                ·
              </span>
              <span className="hidden truncate 2xl:inline">
                {slotNarrative}
              </span>
            </>
          ) : null}
        </Link>
      ) : null}
      {/* The modules' counts give way before the core's, a whole one at a
          time: one that doesn't fit wraps to a second line this one-line strip
          never shows, rather than being cut off mid-word. */}
      <span className="flex h-4 min-w-0 shrink flex-wrap items-center gap-x-1.5 overflow-hidden">
        {modules.map((m) => (
          <ModuleStatus key={m.id} id={m.id} />
        ))}
      </span>
    </div>
  );
}

/** A module's count in the strip, while the function behind it is live. */
function ModuleStatus({ id }: { id: ModuleId }) {
  const Status = useContribution(id, "Status");
  return Status ? <Status /> : null;
}
