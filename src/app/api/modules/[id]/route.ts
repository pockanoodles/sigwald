import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";

import { cleanNickname, isModuleId, listingsOf } from "@/modules";
import { NICKNAME_MAX } from "@/modules/names";
import { updateModule } from "@/modules/state";

const LOG_SOURCE = "ModulesAPI";

/**
 * PATCH /api/modules/:id  { on?: boolean, position?: number, nickname?: string | null }
 *
 * Turns a module on or off for this person, moves it in the rail, or sets
 * what they call it (an empty string or null goes back to its own name). Off
 * hides it and pauses its work; nothing it stored is deleted. Answers with
 * the whole list, the same shape as GET /api/modules.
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
      position?: unknown;
      nickname?: unknown;
    } | null;
    const on = body?.on;
    const position = body?.position;
    const hasNickname = body !== null && "nickname" in body;
    const nickname = hasNickname ? cleanNickname(body.nickname) : undefined;
    if (
      (on !== undefined && typeof on !== "boolean") ||
      (position !== undefined &&
        !(Number.isInteger(position) && (position as number) >= 0)) ||
      (hasNickname && nickname === undefined) ||
      (on === undefined && position === undefined && !hasNickname)
    ) {
      return NextResponse.json(
        {
          error: `Send on (true or false), position (a whole number from 0), nickname (up to ${NICKNAME_MAX} characters, or null), or a mix`,
        },
        { status: 400 }
      );
    }

    const states = await updateModule(auth.userId, id, {
      on: on as boolean | undefined,
      position: position as number | undefined,
      nickname,
    });
    logger.info(
      "Module changed",
      {
        module: id,
        on: String(on),
        position: String(position),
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
