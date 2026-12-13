"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { SwipeableRow } from "@/components/ui/swipeable-row";

import { format } from "@/lib/date-utils";
import {
  type FocusQueueTask,
  primaryLadderGoal,
} from "@/lib/sigwald/parse-task";
import { cn } from "@/lib/utils";

import { useTaskModule } from "@/modules/client";

import type { ClassBrief } from "@/types/focus-briefing";
import { TaskStatus } from "@/types/task";

interface FocusDeskProps {
  task: FocusQueueTask;
  upNext: FocusQueueTask[];
  /** 1-based place in the ranked queue, and how many are ranked. */
  position: { index: number; total: number };
  doneToday: number | null;
  freeHours: number | null;
  nextEvent: { title: string; startsIn: string } | null;
  /** Today's classes and the next one, from the school schedule. */
  classesToday: ClassBrief[];
  nextClass: ClassBrief | null;
  acting: boolean;
  onDone: () => void;
  onSkip: () => void;
  onLater: () => void;
  /** Let it go without doing it. Absent for a task its module plans again. */
  onDrop?: () => void;
  onToggleSubtask: (id: string, completed: boolean) => void;
}

function linkify(text: string): ReactNode[] {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  const urls = text.match(urlRegex) || [];
  const result: ReactNode[] = [];
  parts.forEach((part, i) => {
    result.push(part);
    if (urls[i]) {
      result.push(
        <a
          key={i}
          href={urls[i]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-rust-text hover:underline"
        >
          {urls[i]}
        </a>
      );
    }
  });
  return result;
}

function label(text: string) {
  return <div className="er-label mb-1.5">{text}</div>;
}

function fact(title: string, body: ReactNode) {
  if (!body) return null;
  return (
    <div className="border-t border-border py-3 first:border-t-0 first:pt-0">
      {label(title)}
      <div className="text-[14px] leading-snug text-foreground">{body}</div>
    </div>
  );
}

function clock(task: FocusQueueTask): string | null {
  if (!task.scheduledStart) return null;
  const start = format(task.scheduledStart, "p");
  if (!task.scheduledEnd) return start;
  return `${start}–${format(task.scheduledEnd, "p")}`;
}

/**
 * Full-screen focus desk. Three columns — context, the work, the grade —
 * and a two-line tape of what comes next. One task, the whole viewport.
 */
export function FocusDesk({
  task,
  upNext,
  position,
  doneToday,
  freeHours,
  nextEvent,
  classesToday,
  nextClass,
  acting,
  onDone,
  onSkip,
  onLater,
  onDrop,
  onToggleSubtask,
}: FocusDeskProps) {
  const goal = primaryLadderGoal(task);
  // A module's task can draw its own work column and context (Courses: the
  // Canvas packet); everything else prints its description.
  const owner = useTaskModule(task.source);
  const Body = owner?.TaskBody;
  const Context = owner?.TaskContext;
  const projection = task.gradeProjection;
  const weight = task.gradeWeightPercent;
  const due = task.dueDate
    ? task.dueDate instanceof Date
      ? task.dueDate
      : new Date(task.dueDate)
    : null;
  const countdown = task.sigwald?.countdownHuman;
  const subtasks = task.subtasks ?? [];
  const doneCount = subtasks.filter(
    (child) => child.status === TaskStatus.COMPLETED
  ).length;
  const windowLabel = clock(task);
  const fit = [
    task.energyLevel,
    task.preferredTime,
    task.duration ? `${task.duration} min` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 flex-none items-center justify-between px-4 text-[13px] text-muted-foreground md:px-6">
        <span>
          {position.index} of {position.total}
        </span>
        <span className="flex gap-4">
          {nextClass ? (
            <span className="truncate" title={nextClass.location ?? undefined}>
              {nextClass.when === "now" ? "In class · " : "Next class · "}
              {nextClass.title.split(" · ")[0]}{" "}
              {nextClass.when === "now"
                ? `until ${nextClass.time.split("–")[1]}`
                : nextClass.when}
              {nextClass.location ? ` · ${nextClass.location}` : ""}
            </span>
          ) : null}
          {doneToday != null ? <span>{doneToday} done today</span> : null}
          {freeHours != null ? <span>{freeHours}h free</span> : null}
        </span>
      </div>

      {/* The side columns narrow below xl, so the work in the middle keeps
          room for its buttons in a laptop-sized window. */}
      <div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[220px_minmax(0,1fr)_240px] md:overflow-visible xl:grid-cols-[280px_minmax(0,1fr)_300px]">
        <section className="hidden border-t border-border px-4 py-4 md:block md:overflow-y-auto md:border-r md:border-t-0 md:px-5">
          {label("Context")}
          <div className="mt-3">
            {fact(
              "Course",
              task.courseName ? (
                <>
                  <p>{task.courseName}</p>
                  <p className="mt-0.5 text-muted-foreground">
                    {[task.source, task.category].filter(Boolean).join(" · ")}
                  </p>
                </>
              ) : (
                (task.project?.name ?? task.category ?? null)
              )
            )}
            {fact(
              "Goal",
              goal ? (
                <>
                  <p>{goal.title}</p>
                  {goal.targetDate ? (
                    <p className="mt-0.5 text-muted-foreground">
                      By {format(new Date(goal.targetDate), "MMM d")}
                    </p>
                  ) : null}
                </>
              ) : null
            )}
            {Context ? <Context task={task} /> : null}
            {fact("Because", goal?.whyItMatters)}
            {fact(
              "Calendar",
              windowLabel || nextEvent ? (
                <>
                  {windowLabel ? (
                    <p className="tabular-nums">{windowLabel}</p>
                  ) : null}
                  {nextEvent ? (
                    <p className="mt-0.5 text-muted-foreground">
                      {nextEvent.title} {nextEvent.startsIn}
                    </p>
                  ) : null}
                </>
              ) : null
            )}
            {fact(
              "Classes today",
              classesToday.length > 0 ? (
                <ul className="space-y-1">
                  {classesToday.map((c) => (
                    <li
                      key={c.start}
                      className={
                        c.when === "done"
                          ? "text-muted-foreground line-through"
                          : undefined
                      }
                    >
                      <p className="tabular-nums">{c.time}</p>
                      <p className="mt-0.5 text-muted-foreground">
                        {c.title.split(" · ")[0]}
                        {c.location ? ` · ${c.location}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null
            )}
            {fact("Fit", fit || null)}
          </div>
        </section>

        <section className="flex min-h-0 flex-col border-t border-border px-4 py-4 md:overflow-y-auto md:border-t-0 md:px-8 md:py-5">
          <SwipeableRow
            disabled={acting}
            rightAction={{
              label: "Done",
              tone: "ok",
              onTrigger: onDone,
            }}
            leftAction={{
              label: "Skip",
              tone: "rust",
              onTrigger: onSkip,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="er-label">
                {[
                  task.submissionStatus?.replaceAll("_", " "),
                  task.sigwald?.urgencyTier &&
                  task.sigwald.urgencyTier !== "NONE"
                    ? task.sigwald.urgencyTier.toLowerCase()
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Now"}
              </div>
              {/* Compact mobile dial readout so you don't need the 3rd column on a phone */}
              <div
                className={cn(
                  "font-mono text-xs font-semibold uppercase tracking-[0.06em] tabular-nums md:hidden",
                  task.sigwald?.urgencyTier === "SLIPPED"
                    ? "text-muted-foreground"
                    : "text-rust-text"
                )}
              >
                {projection
                  ? `${projection.letterCurrent} → ${projection.letterIfMissed} if missed`
                  : (countdown ?? "No deadline")}
              </div>
            </div>
            <h1 className="mt-2 text-[22px] font-medium leading-[1.18] tracking-[-0.02em] text-foreground md:text-[32px] md:leading-[1.15]">
              {task.title}
            </h1>

            {/* One-line context summary on phone */}
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground md:hidden">
              {task.courseName ? <span>{task.courseName}</span> : null}
              {weight != null ? <span>· {weight}% of course</span> : null}
              {goal ? <span>· ↑ {goal.title}</span> : null}
              {fit ? <span>· {fit}</span> : null}
            </p>
          </SwipeableRow>

          <div className="er-track mt-4 max-w-[62ch]" aria-hidden />
          {Body ? (
            <Body task={task} />
          ) : task.description ? (
            <p className="mt-4 max-w-[62ch] whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">
              {linkify(task.description)}
            </p>
          ) : null}
          {task.externalUrl ? (
            <a
              href={task.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block text-[14px] text-foreground underline decoration-border underline-offset-4 hover:text-rust-text"
            >
              {(task.source && owner?.manifest.linkLabels?.[task.source]) ??
                "Open in source"}
            </a>
          ) : null}

          {subtasks.length > 0 ? (
            <div className="mt-6">
              <div className="er-label">
                Checklist · {doneCount} of {subtasks.length}
              </div>
              <ul className="mt-1">
                {subtasks.map((child) => {
                  const completed = child.status === TaskStatus.COMPLETED;
                  return (
                    <li key={child.id} className="border-t border-border">
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => onToggleSubtask(child.id, !completed)}
                        className="flex h-11 w-full items-center gap-3 text-left text-[14px]"
                      >
                        <span
                          className={cn(
                            "h-3.5 w-3.5 flex-none border border-foreground",
                            completed && "bg-foreground"
                          )}
                          aria-hidden
                        />
                        <span
                          className={cn(completed && "text-muted-foreground")}
                        >
                          {child.title}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {/* Mobile progressive disclosure for Context & Book details */}
          <details className="mt-6 border-t border-border pt-3 md:hidden">
            <summary className="er-label cursor-pointer select-none py-1">
              Context &amp; deadline details
            </summary>
            <div className="mt-3 space-y-2">
              {Context ? <Context task={task} /> : null}
              {fact("Because", goal?.whyItMatters)}
              {fact(
                "Due",
                due ? (
                  <span className="tabular-nums">
                    {countdown ? `${countdown} · ` : ""}
                    {format(due, "PPP p")}
                  </span>
                ) : null
              )}
              {fact(
                "Calendar",
                windowLabel || nextEvent ? (
                  <>
                    {windowLabel ? (
                      <p className="tabular-nums">{windowLabel}</p>
                    ) : null}
                    {nextEvent ? (
                      <p className="mt-0.5 text-muted-foreground">
                        {nextEvent.title} {nextEvent.startsIn}
                      </p>
                    ) : null}
                  </>
                ) : null
              )}
              {fact(
                "Pressure",
                (task.skipCount ?? 0) > 0
                  ? `Skipped ${task.skipCount}×${
                      task.sigwald?.lastSkippedAgo
                        ? `, ${task.sigwald.lastSkippedAgo}`
                        : ""
                    }`
                  : (task.sigwald?.effortEstimate ?? null)
              )}
            </div>
          </details>

          <div className="mt-auto hidden flex-wrap gap-2 pt-6 md:flex">
            <Button
              type="button"
              disabled={acting}
              onClick={onDone}
              className="h-9 min-w-[108px]"
            >
              Done
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={acting}
              onClick={onSkip}
              className="h-9 min-w-[88px]"
            >
              Skip
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={acting}
              onClick={onLater}
              className="h-9 min-w-[88px]"
            >
              Later
            </Button>
            {onDrop ? (
              <Button
                type="button"
                variant="quiet"
                disabled={acting}
                onClick={onDrop}
                className="h-9"
                title="Let it go without doing it (x)"
              >
                Drop
              </Button>
            ) : null}
          </div>
        </section>

        <section className="hidden border-t border-border px-4 py-4 md:block md:overflow-y-auto md:border-l md:border-t-0 md:px-5">
          {label("Book")}
          {projection ? (
            <>
              <p className="er-display mt-2 text-[52px] leading-none tracking-normal text-rust-text">
                {projection.letterCurrent}
              </p>
              <p className="mt-2 text-[14px] text-muted-foreground">
                {projection.letterIfMissed} if this is missed
              </p>
            </>
          ) : countdown ? (
            // Rust means now; a task that slipped isn't, so it reads quiet.
            <p
              className={cn(
                "er-display mt-2 text-[30px] leading-none tracking-normal tabular-nums",
                task.sigwald?.urgencyTier === "SLIPPED"
                  ? "text-muted-foreground"
                  : "text-rust-text"
              )}
            >
              {countdown}
            </p>
          ) : (
            <p className="mt-3 text-[14px] text-muted-foreground">
              No deadline
            </p>
          )}
          <div className="mt-4">
            {fact(
              "Weight",
              weight != null ? (
                <span className="tabular-nums">{weight}% of the course</span>
              ) : null
            )}
            {fact(
              "Due",
              due ? (
                <span className="tabular-nums">
                  {countdown ? `${countdown} · ` : ""}
                  {format(due, "PPP p")}
                </span>
              ) : null
            )}
            {fact(
              "Pressure",
              (task.skipCount ?? 0) > 0
                ? `Skipped ${task.skipCount}×${
                    task.sigwald?.lastSkippedAgo
                      ? `, ${task.sigwald.lastSkippedAgo}`
                      : ""
                  }`
                : (task.sigwald?.effortEstimate ?? null)
            )}
          </div>
        </section>
      </div>

      <div className="flex-none border-t border-border">
        {upNext.length === 0 ? (
          <p className="px-4 py-2 text-[13px] text-muted-foreground md:px-6 md:py-3">
            Nothing else ranked.
          </p>
        ) : (
          upNext.map((next, i) => (
            <div
              key={next.id}
              className={cn(
                "grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-2 border-t border-border px-4 py-2 text-[13px] first:border-t-0 md:grid-cols-[40px_minmax(0,1fr)_auto] md:gap-3 md:px-6 md:py-2.5 md:text-[14px]",
                i > 0 && "hidden md:grid"
              )}
            >
              <span className="text-[12px] tabular-nums text-muted-foreground">
                {String(i + 2).padStart(2, "0")}
              </span>
              <span className="truncate">{next.title}</span>
              <span className="text-[12px] text-muted-foreground">
                {[
                  next.sigwald?.countdownHuman,
                  next.courseName,
                  next.gradeWeightPercent != null
                    ? `${next.gradeWeightPercent}%`
                    : null,
                ]
                  .filter(Boolean)
                  .join("  ·  ")}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Pinned thumb-zone action bar on phones (< md) */}
      <div className="flex flex-none gap-2 border-t border-border bg-background px-4 py-2.5 md:hidden">
        <Button
          type="button"
          disabled={acting}
          onClick={onDone}
          className="h-10 flex-1"
        >
          Done
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={acting}
          onClick={onSkip}
          className="h-10 flex-1"
        >
          Skip
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={acting}
          onClick={onLater}
          className="h-10 flex-1"
        >
          Later
        </Button>
        {onDrop ? (
          <Button
            type="button"
            variant="quiet"
            disabled={acting}
            onClick={onDrop}
            className="h-10 flex-none"
          >
            Drop
          </Button>
        ) : null}
      </div>
    </div>
  );
}
