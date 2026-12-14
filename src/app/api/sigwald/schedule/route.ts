import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { logger } from "@/lib/logger";
import { importTerm, listTerms, termInput } from "@/lib/school/schedule";

import { moduleOffResponse } from "@/modules/api";

const LOG_SOURCE = "SigwaldScheduleAPI";

/**
 * GET /api/sigwald/schedule — the person's terms, each with its sections and
 * when they meet.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request, LOG_SOURCE, {
    scope: "school:read",
  });
  if ("response" in auth) return auth.response;
  const off = await moduleOffResponse(auth.userId, "courses", "courses.classes");
  if (off) return off;
  return NextResponse.json({ terms: await listTerms(auth.userId) });
}

/**
 * PUT /api/sigwald/schedule — one term as the registrar has it: its dates,
 * breaks and every registered section with its meetings (lib/school/schedule.ts
 * `termInput`). Replaces that term's sections, keyed by term code and CRN, then
 * rebuilds the Classes calendar. Canvas has no meeting times, so this is how a
 * term's classes get in.
 */
export async function PUT(request: NextRequest) {
  const auth = await authenticateRequest(request, LOG_SOURCE, {
    scope: "school:write",
  });
  if ("response" in auth) return auth.response;
  const off = await moduleOffResponse(auth.userId, "courses", "courses.classes");
  if (off) return off;

  const parsed = termInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid term", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  try {
    return NextResponse.json(await importTerm(auth.userId, parsed.data));
  } catch (error) {
    logger.error(
      "Schedule import failed",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}
