"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { toast } from "sonner";
import { v4 as uuidv4 } from "uuid";

import { FirstRun } from "@/components/focus/FirstRun";
import { IntakeReview } from "@/components/focus/IntakeReview";
import { Button } from "@/components/ui/button";

import { formatEventTime } from "@/lib/calendar-event-display";
import { endOfDay, newDate } from "@/lib/date-utils";
import {
  type FocusQueueTask,
  parseTaskFromApi,
} from "@/lib/sigwald/parse-task";
import type { TaskAction } from "@/lib/sigwald/task-actions";

import { canDrop } from "@/modules";

import { useFocusQuickAddStore } from "@/store/focusQuickAdd";
import { useNavUIStore } from "@/store/navUi";
import { useSettingsStore } from "@/store/settings";
import { useTaskStore } from "@/store/task";

import type { BriefingData } from "@/types/focus-briefing";
import { TaskStatus } from "@/types/task";

import { CompactBriefing } from "./CompactBriefing";
import { DailyBriefing } from "./DailyBriefing";
import { FocusDesk } from "./FocusDesk";
import { QuickAdd } from "./QuickAdd";
import { SettleSlipped } from "./SettleSlipped";

const STORAGE_LAST_BRIEFING = "sigwald-last-briefing";
const STORAGE_FOCUS_BOOST = "sigwald-focus-boost";

function localDayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

interface QueueResponse {
  ranked: Record<string, unknown>[];
  /** Every open task, including ones Focus passes over (the status counts' list). */
  inventory?: Record<string, unknown>[];
  briefing?: Record<string, unknown>;
}

/**
 * Sigwald Focus: briefing gate, queue, TaskInteraction logging (docs/focus-mode.md).
 */
export function SigwaldFocusMode() {
  const [mounted, setMounted] = useState(false);
  const [ranked, setRanked] = useState<FocusQueueTask[]>([]);
  const [briefingData, setBriefingData] = useState<BriefingData | null>(null);
  const [showFullBriefing, setShowFullBriefing] = useState(false);
  const [queueLoading, setQueueLoading] = useState(true);
  const [briefingLoading, setBriefingLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Non-error feedback for an action that legitimately changed nothing. */
  const [notice, setNotice] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const addOpen = useFocusQuickAddStore((s) => s.isOpen);
  const setAddOpen = useFocusQuickAddStore((s) => s.setOpen);
  // The open state outlives the page (the bar holds the button), so leaving
  // Focus closes it rather than reopening it on the way back.
  useEffect(() => () => setAddOpen(false), [setAddOpen]);
  // Quick add and the phone nav drawer both hang under the bar; one at a time,
  // or quick add's scrim covers the drawer and swallows its links.
  const drawerOpen = useNavUIStore((s) => s.isDrawerOpen);
  const setDrawerOpen = useNavUIStore((s) => s.setDrawerOpen);
  useEffect(() => {
    if (drawerOpen) setAddOpen(false);
  }, [drawerOpen, setAddOpen]);
  useEffect(() => {
    if (addOpen) setDrawerOpen(false);
  }, [addOpen, setDrawerOpen]);
  const [newTitle, setNewTitle] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  // However it closed (the bar button included), it reopens without the
  // last attempt's error.
  useEffect(() => {
    if (!addOpen) setAddError(null);
  }, [addOpen]);

  const sessionId = useRef(uuidv4());
  const surfaceLoggedRef = useRef<Set<string>>(new Set());
  const fetchTasks = useTaskStore((s) => s.fetchTasks);

  /**
   * `background: true` refetches without dropping to the loading state, so the
   * card already on screen stays put until its replacement arrives. Flashing
   * "Loading your next task..." between two cards is what made Skip read as a
   * flicker rather than a transition.
   */
  const loadQueue = useCallback(async ({ background = false } = {}) => {
    if (!background) {
      setQueueLoading(true);
    }
    setError(null);
    try {
      const res = await fetch("/api/sigwald/focus/queue");
      if (!res.ok) {
        throw new Error("Failed to load focus queue");
      }
      const data = (await res.json()) as QueueResponse;
      let list = data.ranked.map((r) => parseTaskFromApi(r));
      if (typeof window !== "undefined") {
        // Opened from the briefing (session storage) or from a reminder's link
        // (?task=), once: the address loses it so a reload is plain Focus.
        const link = new URL(window.location.href);
        const fromLink = link.searchParams.get("task");
        if (fromLink) {
          link.searchParams.delete("task");
          window.history.replaceState(null, "", link.toString());
        }
        const boost = sessionStorage.getItem(STORAGE_FOCUS_BOOST) ?? fromLink;
        if (boost) {
          sessionStorage.removeItem(STORAGE_FOCUS_BOOST);
          // Opened from the briefing, the task may be one the queue passes over
          // (resting, or longer than the free slot): it's in the full list.
          const raw = (data.inventory ?? []).find((x) => x.id === boost);
          const t =
            list.find((x) => x.id === boost) ??
            (raw ? parseTaskFromApi(raw) : undefined);
          if (t) {
            list = [t, ...list.filter((x) => x.id !== boost)];
          }
        }
      }
      setRanked(list);
      return list;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
      return null;
    } finally {
      if (!background) {
        setQueueLoading(false);
      }
    }
  }, []);

  const loadBriefing = useCallback(async () => {
    setBriefingLoading(true);
    try {
      const res = await fetch("/api/sigwald/focus/briefing");
      if (!res.ok) {
        throw new Error("Failed to load briefing");
      }
      const data = (await res.json()) as BriefingData;
      setBriefingData(data);
    } catch {
      setBriefingData(null);
    } finally {
      setBriefingLoading(false);
    }
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) {
      return;
    }
    const last = localStorage.getItem(STORAGE_LAST_BRIEFING);
    const today = localDayKey();
    if (last !== today) {
      setShowFullBriefing(true);
    } else {
      setShowFullBriefing(false);
    }
    void loadQueue();
    void loadBriefing();
  }, [mounted, loadQueue, loadBriefing]);

  const logInteraction = useCallback(
    async (taskId: string, action: TaskAction) => {
      const tz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : undefined;
      const res = await fetch("/api/sigwald/focus/interaction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId,
          action,
          sessionId: sessionId.current,
          clientTimezone: tz,
          context: {
            timeOfDayFloat:
              new Date().getHours() + new Date().getMinutes() / 60,
            dayOfWeek: new Date().getDay(),
          },
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        const body = j as { message?: string; error?: string };
        throw new Error(body.message ?? body.error ?? "Interaction failed");
      }
    },
    []
  );

  const top = ranked[0] ?? null;
  const upNext = ranked.slice(1, 3);

  useEffect(() => {
    if (!top?.id || queueLoading) {
      return;
    }
    const key = top.id;
    if (surfaceLoggedRef.current.has(key)) {
      return;
    }
    surfaceLoggedRef.current.add(key);
    void logInteraction(key, "SURFACED").catch(() => {
      surfaceLoggedRef.current.delete(key);
    });
  }, [top?.id, queueLoading, logInteraction]);

  const handleDone = async () => {
    if (!top) {
      return;
    }
    setActing(true);
    setNotice(null);
    try {
      await logInteraction(top.id, "COMPLETED");
      // Completion changes the task itself, so the shared store other views
      // read from has to be refreshed too.
      await fetchTasks();
      await loadQueue({ background: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not complete task");
    } finally {
      setActing(false);
    }
  };

  const timeFormat = useSettingsStore((st) => st.user.timeFormat);

  /**
   * Let the task go without doing it. It leaves Focus and the
   * scheduler, earns nothing, and Undo brings it back.
   */
  const handleDrop = async () => {
    if (!top || !canDrop(top.source)) {
      return;
    }
    const dropped = top;
    setActing(true);
    setNotice(null);
    try {
      await logInteraction(dropped.id, "DROPPED");
      toast("Dropped", {
        description: dropped.title,
        action: {
          label: "Undo",
          onClick: () => {
            void logInteraction(dropped.id, "RESTORED")
              .then(async () => {
                await fetchTasks();
                await loadQueue({ background: true });
                await loadBriefing();
              })
              .catch((e) =>
                toast.error(
                  e instanceof Error ? e.message : "Couldn't bring it back"
                )
              );
          },
        },
      });
      await fetchTasks();
      await loadQueue({ background: true });
      await loadBriefing();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not drop task");
    } finally {
      setActing(false);
    }
  };

  const handleSkip = async () => {
    if (!top) {
      return;
    }
    setActing(true);
    setNotice(null);
    // The task re-enters the queue once its cooldown lapses, and that is a
    // genuine new surfacing — drop it from the dedupe set so it logs SURFACED
    // again instead of returning silently.
    surfaceLoggedRef.current.delete(top.id);
    try {
      await logInteraction(top.id, "SKIPPED");
      // No `fetchTasks()` here: skipping touches only `skipCount` /
      // `lastSkippedAt`, which nothing outside the focus queue reads, and the
      // extra round-trip only lengthened the gap before the next card.
      const next = await loadQueue({ background: true });
      // Resting is a sort key, not a filter, so when it's the only task left
      // — or everything else already rests — the same card comes back. So
      // does one due too soon to rest at all. Say which, otherwise the button
      // silently does nothing.
      if (next && next[0]?.id === top.id) {
        setNotice(
          !next[0].sigwald?.resting
            ? tooCloseToPutOff(next[0])
            : next.length === 1
              ? "That's the only task in your queue right now."
              : "Everything else is already skipped — this is still the top one."
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Skip failed");
    } finally {
      setActing(false);
    }
  };

  /**
   * Put the task off until the end of today. Same stamp as TaskRow's
   * "Later today" preset. One due before then isn't hidden: it stays on Tasks
   * and comes back to Focus ahead of its deadline (rank-stage1 `restOf`).
   */
  const handleLater = async () => {
    if (!top) {
      return;
    }
    setActing(true);
    setNotice(null);
    const until = endOfDay(newDate());
    try {
      const res = await fetch(`/api/tasks/${top.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postponedUntil: until.toISOString() }),
      });
      if (!res.ok) {
        throw new Error("Could not defer task");
      }
      await fetchTasks();
      const next = await loadQueue({ background: true });
      const after = next?.find((t) => t.id === top.id);
      if (after && !after.sigwald?.resting) {
        setNotice(tooCloseToPutOff(after));
      } else if (
        after?.sigwald?.resting &&
        new Date(after.sigwald.resting.until) < until
      ) {
        setNotice(
          `It's due before the day ends, so it's back here at ${formatEventTime(
            new Date(after.sigwald.resting.until),
            timeFormat
          )}.`
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not defer task");
    } finally {
      setActing(false);
    }
  };

  const handleToggleSubtask = async (id: string, completed: boolean) => {
    setActing(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/tasks/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: completed ? TaskStatus.COMPLETED : TaskStatus.TODO,
        }),
      });
      if (!res.ok) {
        throw new Error("Could not update subtask");
      }
      await loadQueue({ background: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update subtask");
    } finally {
      setActing(false);
    }
  };

  useEffect(() => {
    if (!top || showFullBriefing) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || acting) {
        return;
      }
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || el?.isContentEditable) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key !== "d" && key !== "s" && key !== "l" && key !== "x") {
        return;
      }
      e.preventDefault();
      if (key === "d") void handleDone();
      else if (key === "s") void handleSkip();
      else if (key === "x") void handleDrop();
      else void handleLater();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleQuickAdd = async () => {
    const title = newTitle.trim();
    if (!title) {
      setAddError("Enter a title");
      return;
    }
    setAddError(null);
    setActing(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          status: TaskStatus.TODO,
          source: "LOCAL",
          category: "PERSONAL",
          duration: 30,
          priority: "medium",
        }),
      });
      if (!res.ok) {
        throw new Error("Could not create task");
      }
      setNewTitle("");
      setAddOpen(false);
      await fetchTasks();
      await loadBriefing();
      await loadQueue();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : "Failed to add");
    } finally {
      setActing(false);
    }
  };

  const dismissBriefingAndPersist = useCallback(async () => {
    localStorage.setItem(STORAGE_LAST_BRIEFING, localDayKey());
    setShowFullBriefing(false);
    await loadQueue();
  }, [loadQueue]);

  const summaryLine = useMemo(() => {
    if (!briefingData) {
      return "";
    }
    const parts: string[] = [];
    parts.push(`${briefingData.tasksCompletedToday} done today`);
    if (briefingData.nextEvent) {
      parts.push(
        `Next: ${briefingData.nextEvent.title} ${briefingData.nextEvent.startsIn}`
      );
    }
    if (briefingData.dangerZoneTasks.length > 0) {
      const n = briefingData.dangerZoneTasks.length;
      parts.push(`${n} ${n === 1 ? "task" : "tasks"} in danger`);
    }
    return parts.join(" · ");
  }, [briefingData]);

  // Drawn in both states below: the bar's Add Task button is live from the
  // first paint, before this page has mounted.
  const quickAdd = (
    <QuickAdd
      open={addOpen}
      title={newTitle}
      onTitleChange={setNewTitle}
      onSubmit={() => void handleQuickAdd()}
      onOpenChange={setAddOpen}
      acting={acting}
      error={addError}
    />
  );

  if (!mounted) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8">
        <p className="text-muted-foreground">Loading Focus...</p>
        {quickAdd}
      </div>
    );
  }

  // An empty day has nothing to brief: it goes straight to the empty state,
  // which says how to give Focus something, instead of a full-screen
  // "Let's go" over nothing.
  const emptyDay = briefingData?.totalPendingTasks === 0;
  const fullBriefing = showFullBriefing && !emptyDay;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {fullBriefing && briefingLoading ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background">
          <p className="text-muted-foreground">Loading briefing…</p>
        </div>
      ) : null}
      {fullBriefing && briefingData && !briefingLoading ? (
        <DailyBriefing
          data={briefingData}
          onContinue={dismissBriefingAndPersist}
        />
      ) : null}

      {!fullBriefing ? (
        <CompactBriefing
          data={briefingData}
          summaryLine={summaryLine || "Briefing"}
          loading={briefingLoading}
        />
      ) : null}

      {error ? (
        <p className="px-4 py-2 text-sm text-destructive md:px-8" role="alert">
          {error}
        </p>
      ) : null}
      {notice && !error ? (
        <p
          className="px-4 py-2 text-sm text-muted-foreground md:px-8"
          role="status"
        >
          {notice}
        </p>
      ) : null}

      {/* Work read from Canvas that waits for a yes: added here, it joins the
          queue below. Draws nothing when there's nothing to review. */}
      <IntakeReview
        onAdded={() => {
          void loadQueue({ background: true });
          void loadBriefing();
        }}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        {!queueLoading && !emptyDay && briefingData?.slippedTasks.length ? (
          <SettleSlipped
            tasks={briefingData.slippedTasks}
            onSettled={() => {
              void fetchTasks();
              void loadQueue({ background: true });
              void loadBriefing();
            }}
          />
        ) : null}
        {queueLoading ? (
          <p className="px-6 py-8 text-[13px] text-muted-foreground">
            Loading your next task...
          </p>
        ) : emptyDay ? (
          // Focus is where a new install lands, so its empty state is the
          // first run: what Sigwald can keep track of, and a task by hand.
          <div className="min-h-0 flex-1 overflow-y-auto">
            <FirstRun
              onTurnedOn={() => {
                void loadQueue({ background: true });
                void loadBriefing();
              }}
            />
            <div className="px-6 pb-8 md:px-10">
              <Button variant="outline" onClick={() => setAddOpen(true)}>
                Add a task
              </Button>
            </div>
          </div>
        ) : !top ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <p className="text-[15px] font-medium text-foreground">
              All clear.
            </p>
            <p className="mt-2 text-[13px] text-muted-foreground">
              0 tasks pending.
            </p>
            {briefingData ? (
              <p className="mt-2 text-[13px] text-muted-foreground">
                You completed {briefingData.tasksCompletedToday} tasks today.
              </p>
            ) : null}
          </div>
        ) : (
          <FocusDesk
            task={top}
            upNext={upNext}
            position={{ index: 1, total: ranked.length }}
            doneToday={briefingData?.tasksCompletedToday ?? null}
            freeHours={briefingData?.freeHoursToday ?? null}
            nextEvent={briefingData?.nextEvent ?? null}
            classesToday={briefingData?.classesToday ?? []}
            nextClass={briefingData?.nextClass ?? null}
            acting={acting}
            onDone={() => void handleDone()}
            onSkip={() => void handleSkip()}
            onLater={() => void handleLater()}
            onDrop={canDrop(top.source) ? () => void handleDrop() : undefined}
            onToggleSubtask={(id, completed) =>
              void handleToggleSubtask(id, completed)
            }
          />
        )}
      </div>

      {quickAdd}
    </div>
  );
}

/** Why Skip or Later left a task where it was: it's due too soon to put off. */
function tooCloseToPutOff(task: FocusQueueTask): string {
  const left = task.sigwald?.countdownHuman;
  return `${left ? `${left}: ` : ""}too close to its deadline to put off. Mark it done if it's handled.`;
}
