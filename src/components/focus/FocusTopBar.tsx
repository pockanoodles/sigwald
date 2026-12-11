"use client";

import { HiOutlinePlus } from "react-icons/hi";

import { BarButton } from "@/components/navigation/top-bar-parts";

import { useFocusQuickAddStore } from "@/store/focusQuickAdd";

/** Focus's one action, in the bar's right slot like Tasks' Create Task. It
 *  used to be a round + floating over the page's bottom-right corner, where it
 *  covered the end of the up-next rows. */
export function FocusTopBarActions() {
  const isOpen = useFocusQuickAddStore((s) => s.isOpen);
  const setOpen = useFocusQuickAddStore((s) => s.setOpen);

  return (
    <BarButton
      emphasis="loud"
      icon={HiOutlinePlus}
      aria-expanded={isOpen}
      aria-controls="focus-quick-add"
      onClick={() => setOpen(!isOpen)}
    >
      Add Task
    </BarButton>
  );
}
