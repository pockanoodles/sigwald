import { NextResponse } from "next/server";

import { labelOf, moduleById } from "@/modules";
import { functionById } from "@/modules/functions";
import { type Gate, loadGate } from "@/modules/gate";
import type { FunctionId, ModuleId } from "@/modules/types";

/**
 * What a module's API answers while it's off, or while the function an input
 * feeds is off: a 409 that says so, so a script calling it (ops) fails
 * loudly instead of writing into something nobody can see. Null when it's
 * live. An input declared `whileOff: "stored"` doesn't ask this: it keeps
 * what it's sent, hidden.
 */
export async function moduleOffResponse(
  userIdOrGate: string | Gate,
  module: ModuleId,
  fn?: FunctionId
): Promise<NextResponse | null> {
  const gate =
    typeof userIdOrGate === "string" ? await loadGate(userIdOrGate) : userIdOrGate;
  const state = gate.states.find((s) => s.id === module);
  if (fn !== undefined && functionById(fn).module !== module) {
    throw new Error(`${fn} isn't one of ${module}'s functions`);
  }
  const live = fn !== undefined ? gate.isLive(fn) : state?.on === true;
  if (live) return null;
  const m = moduleById(module);
  const name = labelOf(m, state?.nickname);
  return NextResponse.json(
    {
      error: "module_off",
      module,
      ...(fn !== undefined ? { function: fn } : {}),
      message:
        fn !== undefined && state?.on
          ? `This part of ${name} is off. Turn it on in Modules.`
          : `${name} is off. Turn it on in Modules.`,
    },
    { status: 409 }
  );
}
