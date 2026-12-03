import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const LOG_SOURCE = "api-tokens";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Revokes a token: it stops working on its next request. The row stays, so a
 * caller still holding it is told it was revoked rather than that it's unknown.
 */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    const { count } = await prisma.apiToken.updateMany({
      where: { id, userId: auth.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      return NextResponse.json({ error: "No such token" }, { status: 404 });
    }
    logger.info("API token revoked", { tokenId: id }, LOG_SOURCE);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logger.error(
      "Couldn't revoke an API token",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Couldn't revoke the token" },
      { status: 500 }
    );
  }
}
