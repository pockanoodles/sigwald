"use client";

import { Suspense } from "react";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { BsListUl, BsLightning } from "react-icons/bs";
import { HiOutlinePlus } from "react-icons/hi";

import {
  BarButton,
  type BarSegment,
  BarSegmented,
} from "@/components/navigation/top-bar-parts";

import { useTasksLenses } from "@/components/tasks/use-tasks-lenses";

import { useFocusQuickAddStore } from "@/store/focusQuickAdd";
import { useTaskModalStore } from "@/store/taskModal";

/** Focus's two views: Now (what to do next) and All (every task, the sheet
 *  that was the Tasks page). The URL holds the choice, so ⌘K and links can
 *  land on either one. */
export type FocusView = "now" | "all";

const VIEW_SEGMENTS: ReadonlyArray<BarSegment<FocusView>> = [
  { id: "now", label: "Now", icon: BsLightning },
  { id: "all", label: "All", icon: BsListUl },
];

export function focusViewOf(params: URLSearchParams | null): FocusView {
  return params?.get("view") === "all" ? "all" : "now";
}

function Views() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/focus";
  return (
    <BarSegmented
      label="Focus view"
      segments={VIEW_SEGMENTS}
      value={focusViewOf(params)}
      onChange={(view) =>
        router.replace(view === "all" ? `${pathname}?view=all` : pathname)
      }
    />
  );
}

export function FocusTopBarViews() {
  return (
    <Suspense>
      <Views />
    </Suspense>
  );
}

/** Focus's one action, Add Task, in the same place in both views: on Now the
 *  quick add that hangs under the bar, on All the task pane (linked to the
 *  open goal tab, if one is). */
function Actions() {
  const isOpen = useFocusQuickAddStore((s) => s.isOpen);
  const setOpen = useFocusQuickAddStore((s) => s.setOpen);
  const openCreate = useTaskModalStore((s) => s.openCreate);
  const newTaskGoalId = useTasksLenses().find(
    (lens) => lens.newTaskGoalId
  )?.newTaskGoalId;
  const all = focusViewOf(useSearchParams()) === "all";

  return (
    <BarButton
      emphasis="loud"
      icon={HiOutlinePlus}
      aria-expanded={all ? undefined : isOpen}
      aria-controls={all ? undefined : "focus-quick-add"}
      onClick={() => (all ? openCreate(newTaskGoalId) : setOpen(!isOpen))}
    >
      Add Task
    </BarButton>
  );
}

export function FocusTopBarActions() {
  return (
    <Suspense>
      <Actions />
    </Suspense>
  );
}
