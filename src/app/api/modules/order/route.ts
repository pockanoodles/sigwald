import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";

import { isModuleOrder, listingsOf } from "@/modules";
import { setModuleOrder } from "@/modules/state";

const LOG_SOURCE = "ModulesAPI";

/**
 * PUT /api/modules/order  { ids: ModuleId[] }
 *
 * Puts this person's modules in this order, first to last: every module,
 * once each, on or off. The rail lists the ones that are on in this order.
 * Answers with the whole list, the same shape as GET /api/modules.
 */
export async function PUT(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }
    const parsed: unknown = await request.json().catch(() => null);
    const ids =
      parsed !== null && typeof parsed === "object" && "ids" in parsed
        ? (parsed as { ids: unknown }).ids
        : null;
    if (!Array.isArray(ids) || !isModuleOrder(ids)) {
      return NextResponse.json(
        { error: "Send ids: every module's id, once each, in order" },
        { status: 400 }
      );
    }

    const states = await setModuleOrder(auth.userId, ids);
    logger.info("Modules reordered", { order: ids.join(",") }, LOG_SOURCE);
    return NextResponse.json({ modules: listingsOf(states) });
  } catch (error) {
    logger.error(
      "Failed to reorder modules",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to reorder modules" },
      { status: 500 }
    );
  }
}
