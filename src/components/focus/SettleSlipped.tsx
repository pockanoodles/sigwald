"use client";

import { useState } from "react";

import { toast } from "sonner";
import { v4 as uuidv4 } from "uuid";

import { Button } from "@/components/ui/button";

import { type TaskAction, sendTaskAction } from "@/lib/sigwald/task-actions";

import type { SlippedTaskBrief } from "@/types/focus-briefing";

const NOT_NOW_KEY = "sigwald-settle-not-now";
/** Rows shown before "more". */
const FIRST = 5;

function today(): string {
  return new Date().toDateString();
}

function wasDue(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/**
 * Work that slipped past its due before today began, asked about once: it's
 * done, it's for this week, or it's dropped. No count of days late and no
 * red: it isn't danger, it's a question. "Not now" folds it away until
 * tomorrow.
 */
export function SettleSlipped({
  tasks,
  onSettled,
}: {
  tasks: SlippedTaskBrief[];
  /** After each answer, so the queue and briefing load again. */
  onSettled: () => void;
}) {
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [notNow, setNotNow] = useState(() => {
    try {
      return localStorage.getItem(NOT_NOW_KEY) === today();
    } catch {
      return false;
    }
  });

  const open = tasks.filter((t) => !settled.has(t.id));
  if (notNow || open.length === 0) return null;
  const shown = all ? open : open.slice(0, FIRST);

  const answer = async (task: SlippedTaskBrief, action: TaskAction) => {
    setBusy(task.id);
    try {
      await sendTaskAction(task.id, action, uuidv4());
      setSettled((s) => new Set(s).add(task.id));
      onSettled();
      if (action === "DROPPED") {
        toast("Dropped", {
          description: task.title,
          action: {
            label: "Undo",
            onClick: () => {
              void sendTaskAction(task.id, "RESTORED", uuidv4())
                .then(() => {
                  setSettled((s) => {
                    const next = new Set(s);
                    next.delete(task.id);
                    return next;
                  });
                  onSettled();
                })
                .catch((e) =>
                  toast.error(
                    e instanceof Error ? e.message : "Couldn't bring it back"
                  )
                );
            },
          },
        });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't go through");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="flex-none border-b border-border px-6 py-4 md:px-10">
      <div className="flex items-baseline justify-between gap-4">
        <p className="er-label">Slipped · {open.length}</p>
        <Button
          variant="quiet"
          onClick={() => {
            try {
              localStorage.setItem(NOT_NOW_KEY, today());
            } catch {
              // Private window: it folds for this visit only.
            }
            setNotNow(true);
          }}
        >
          Not now
        </Button>
      </div>
      <p className="mt-1 text-[13px] text-muted-foreground">
        These passed their due before today. Settle each one once: done, this
        week, or let it go.
      </p>
      <ul className="mt-3 max-h-[40vh] overflow-y-auto border-t border-border">
        {shown.map((t) => (
          <li
            key={t.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-foreground">{t.title}</p>
              <p className="text-xs text-muted-foreground">
                Was due {wasDue(t.dueAt)}
              </p>
            </div>
            <div className="flex flex-none items-center gap-1">
              <Button
                variant="outline"
                className="h-8"
                disabled={busy !== null}
                onClick={() => void answer(t, "COMPLETED")}
              >
                Done
              </Button>
              <Button
                variant="outline"
                className="h-8"
                disabled={busy !== null}
                onClick={() => void answer(t, "KEPT")}
              >
                This week
              </Button>
              {t.canDrop ? (
                <Button
                  variant="quiet"
                  className="h-8"
                  disabled={busy !== null}
                  onClick={() => void answer(t, "DROPPED")}
                >
                  Drop
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {open.length > shown.length ? (
        <Button variant="quiet" className="mt-2" onClick={() => setAll(true)}>
          {open.length - shown.length} more
        </Button>
      ) : null}
    </section>
  );
}
