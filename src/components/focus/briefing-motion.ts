"use client";

import { flushSync } from "react-dom";

/**
 * How the morning briefing leaves and comes back: it lifts off Focus like a
 * cover, sliding up out of the window, and drops back down over it (Kaito's
 * pick, 2026-12-14, over a title hand-off, a staggered settle, a button
 * wipe, a fold into the strip, an iris, a focus pull and a plain crossfade).
 *
 * One curve (`--er-ease`); leaving runs faster than arriving. Under reduced
 * motion nothing moves: the sheet crossfades instead.
 */

const LEAVE_MS = 240;
const ENTER_MS = 320;
const FADE_LEAVE_MS = 150;
const FADE_ENTER_MS = 200;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

const LIFT: Keyframe[] = [
  { transform: "translateY(0)" },
  { transform: "translateY(-100%)" },
];
const FADE: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];

/** One move at a time: a second tap mid-lift is ignored. */
let moving = false;

function briefingSheet(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-briefing-sheet]");
}

/**
 * Show or hide the briefing. `update` makes the state change. Leaving lifts
 * the sheet away, then changes the view; arriving changes the view, then
 * drops the new sheet in before its first paint.
 */
export async function moveBriefing(
  direction: "enter" | "leave",
  update: () => void
): Promise<void> {
  if (moving) return;
  moving = true;
  try {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frames = still ? FADE : LIFT;

    if (direction === "leave") {
      const sheet = briefingSheet();
      if (!sheet) {
        update();
        return;
      }
      const lift = sheet.animate(frames, {
        duration: still ? FADE_LEAVE_MS : LEAVE_MS,
        easing: EASE,
        fill: "forwards",
      });
      try {
        // Cancelled (the page went away mid-lift): the view still changes.
        await lift.finished.catch(() => undefined);
        flushSync(update);
      } finally {
        // Never leave an invisible sheet over Focus if it's still mounted.
        lift.cancel();
      }
      return;
    }

    flushSync(update);
    const sheet = briefingSheet();
    if (!sheet) return;
    await sheet
      .animate([...frames].reverse(), {
        duration: still ? FADE_ENTER_MS : ENTER_MS,
        easing: EASE,
      })
      .finished.catch(() => undefined);
  } finally {
    moving = false;
  }
}
