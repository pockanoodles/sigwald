"use client";

import { Suspense } from "react";

import { useSearchParams } from "next/navigation";

import { FocusAll } from "@/components/focus/FocusAll";
import { focusViewOf } from "@/components/focus/FocusTopBar";
import { SigwaldFocusMode } from "@/components/focus/SigwaldFocusMode";

function FocusViews() {
  const view = focusViewOf(useSearchParams());
  return view === "all" ? (
    <div className="h-full overflow-hidden">
      <FocusAll />
    </div>
  ) : (
    <div className="h-full overflow-hidden">
      <SigwaldFocusMode />
    </div>
  );
}

export default function FocusModePage() {
  return (
    <Suspense>
      <FocusViews />
    </Suspense>
  );
}
