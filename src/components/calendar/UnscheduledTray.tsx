"use client";

import { useEffect, useMemo, useRef } from "react";

import { Draggable } from "@fullcalendar/interaction";
import { format } from "date-fns";

import { isDropped } from "@/components/tasks/datasheet/columns";

import { newDate, taskDay } from "@/lib/date-utils";

import { useTaskStore } from "@/store/task";
import { useTaskModalStore } from "@/store/taskModal";

import { type Task, TaskStatus } from "@/types/task";

/** Open, top-level, not dropped, and not on the calendar yet. */
export function unscheduledTasks(tasks: readonly Task[]): Task[] {
  return tasks
    .filter(
      (t) =>
        !t.parentTaskId &&
        t.status !== TaskStatus.COMPLETED &&
        !isDropped(t) &&
        !t.closedAt &&
        !t.scheduledStart
    )
    .sort((a, b) => {
      const da = a.dueDate ? newDate(a.dueDate).getTime() : Infinity;
      const db = b.dueDate ? newDate(b.dueDate).getTime() : Infinity;
      return da === db ? a.title.localeCompare(b.title) : da - db;
    });
}

/**
 * The calendar's half of the one task model: Focus says what to do now, the
 * calendar says when. Tasks that have no time yet wait here; drag one onto the
 * day or week grid to give it a time (locked, so the auto-scheduler keeps it;
 * see useTaskReschedule), or click one to open the task pane.
 */
export function UnscheduledTray() {
  const tasks = useTaskStore((s) => s.tasks);
  const openEdit = useTaskModalStore((s) => s.openEdit);
  const list = useMemo(() => unscheduledTasks(tasks), [tasks]);
  const ref = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const draggable = new Draggable(ref.current, {
      itemSelector: "[data-task-id]",
      eventData: (el) => {
        const id = el.getAttribute("data-task-id") ?? "";
        const minutes = Number(el.getAttribute("data-minutes")) || 30;
        return {
          id: `tray-${id}`,
          title: el.getAttribute("data-title") ?? "",
          duration: { minutes },
          create: true,
          extendedProps: { isTask: true, taskId: id },
        };
      },
    });
    return () => draggable.destroy();
  }, []);

  return (
    <section aria-labelledby="unscheduled-heading" className="mt-4">
      <h3
        id="unscheduled-heading"
        className="mb-1 flex items-baseline justify-between px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
      >
        <span>Unscheduled</span>
        <span className="tabular-nums">{list.length}</span>
      </h3>
      {list.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">
          Every open task has a time.
        </p>
      ) : (
        <p className="mb-1 px-1 text-xs text-muted-foreground">
          Drag onto the day or week grid.
        </p>
      )}
      <ul ref={ref} className="space-y-px">
        {list.map((t) => (
          <li
            key={t.id}
            data-task-id={t.id}
            data-title={t.title}
            data-minutes={t.duration ?? 30}
          >
            <button
              type="button"
              onClick={() => openEdit(t)}
              title={t.title}
              className="flex w-full cursor-grab items-baseline gap-2 px-1 py-1 text-left text-sm transition-colors duration-150 hover:bg-muted/50 active:cursor-grabbing"
            >
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className="flex-none text-xs tabular-nums text-muted-foreground">
                {t.dueDate ? format(taskDay(newDate(t.dueDate)), "MMM d") : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
