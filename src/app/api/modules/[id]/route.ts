import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

import { cleanNickname, isModuleId, listingsOf } from "@/modules";
import { functionsCameOn } from "@/modules/hooks";
import { NICKNAME_MAX } from "@/modules/names";
import { updateModule } from "@/modules/state";

const LOG_SOURCE = "ModulesAPI";

/**
 * PATCH /api/modules/:id  { on?: boolean, nickname?: string | null }
 *
 * Turns a module on or off for this person, or sets what they call it (an empty string or null goes back to its own name). Off
 * hides it and pauses its work; nothing it stored is deleted. On again
 * catches it up in the background (`functionsCameOn`). Answers with
 * the whole list, the same shape as GET /api/modules. The order is PUT
 * /api/modules/order's.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }
    const { id } = await params;
    if (!isModuleId(id)) {
      return NextResponse.json(
        { error: `No module called ${id}` },
        { status: 404 }
      );
    }

    const parsed: unknown = await request.json().catch(() => null);
    const body = (
      parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : null
    ) as {
      on?: unknown;
      nickname?: unknown;
    } | null;
    const on = body?.on;
    const hasNickname = body !== null && "nickname" in body;
    const nickname = hasNickname ? cleanNickname(body.nickname) : undefined;
    if (
      (on !== undefined && typeof on !== "boolean") ||
      (hasNickname && nickname === undefined) ||
      (on === undefined && !hasNickname)
    ) {
      return NextResponse.json(
        {
          error: `Send on (true or false), nickname (up to ${NICKNAME_MAX} characters, or null), or both`,
        },
        { status: 400 }
      );
    }

    const states = await updateModule(auth.userId, id, {
      on: on as boolean | undefined,
      nickname,
    });
    if (on === true) {
      void functionsCameOn(prisma, auth.userId).catch((error: unknown) =>
        logger.error(
          "Catching up a module that came back on failed",
          { module: id, error: error instanceof Error ? error.message : String(error) },
          LOG_SOURCE
        )
      );
    }
    logger.info(
      "Module changed",
      {
        module: id,
        on: String(on),
        renamed: String(hasNickname),
      },
      LOG_SOURCE
    );

    const modules = listingsOf(states);
    return NextResponse.json({ modules });
  } catch (error) {
    logger.error(
      "Failed to change module",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to change module" },
      { status: 500 }
    );
  }
}
