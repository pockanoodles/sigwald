import { NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { createCanvasClient } from "@/lib/canvas/canvas-client";
import { syncCanvasForUser } from "@/lib/canvas/sync-canvas";
import { DEFAULT_CANVAS_SYNC_MINUTES } from "@/lib/sigwald/sync-interval";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

import { moduleOffResponse } from "@/modules/api";

const LOG_SOURCE = "SigwaldCanvasAPI";

const credentialsSchema = z.object({
  baseUrl: z.string().min(1).url(),
  accessToken: z.string().min(1),
  name: z.string().min(1).max(100).optional(),
});

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    baseUrl: z.string().min(1).url(),
    accessToken: z.string().min(1),
    name: z.string().min(1).max(100).optional(),
  }),
  z.object({
    action: z.literal("validate"),
    baseUrl: z.string().min(1).url(),
    accessToken: z.string().min(1),
  }),
  z.object({
    action: z.literal("sync"),
    baseUrl: z.string().min(1).url().optional(),
    accessToken: z.string().min(1).optional(),
    name: z.string().min(1).max(100).optional(),
  }),
]);

/**
 * GET /api/sigwald/canvas
 * Returns Canvas provider status for the current user (no secrets).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, {
      scope: "school:read",
    });
    if ("response" in auth) {
      return auth.response;
    }
    const off = await moduleOffResponse(auth.userId, "courses");
    if (off) return off;

    const row = await prisma.taskProvider.findFirst({
      where: { userId: auth.userId, type: "CANVAS" },
    });

    if (!row) {
      return NextResponse.json({ configured: false, provider: null });
    }

    return NextResponse.json({
      configured: Boolean(row.accessToken && row.serverUrl),
      provider: {
        id: row.id,
        name: row.name,
        serverUrl: row.serverUrl,
        lastSyncedAt: row.lastSyncedAt,
        error: row.error,
        syncIntervalMinutes: row.syncIntervalMinutes,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    });
  } catch (error) {
    logger.error(
      "Sigwald Canvas GET failed",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to load Canvas settings" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/sigwald/canvas
 * Discriminated body: save | validate | sync
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }
    const off = await moduleOffResponse(auth.userId, "courses");
    if (off) return off;

    const userId = auth.userId;
    const json: unknown = await request.json();
    const parsed = postSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const body = parsed.data;

    if (body.action === "validate") {
      const client = createCanvasClient({
        baseUrl: body.baseUrl.replace(/\/+$/, ""),
        accessToken: body.accessToken,
      });
      await client.validateConnection();
      return NextResponse.json({ ok: true });
    }

    if (body.action === "save") {
      const baseUrl = body.baseUrl.replace(/\/+$/, "");
      const provider = await prisma.taskProvider.upsert({
        where: {
          userId_type: {
            userId,
            type: "CANVAS",
          },
        },
        create: {
          userId,
          type: "CANVAS",
          name: body.name ?? "Canvas LMS",
          enabled: true,
          syncEnabled: true,
          serverUrl: baseUrl,
          accessToken: body.accessToken,
          syncIntervalMinutes: DEFAULT_CANVAS_SYNC_MINUTES,
        },
        update: {
          name: body.name ?? "Canvas LMS",
          serverUrl: baseUrl,
          accessToken: body.accessToken,
          error: null,
        },
      });

      return NextResponse.json({
        ok: true,
        providerId: provider.id,
      });
    }

    // sync
    if (body.baseUrl && body.accessToken) {
      const creds = credentialsSchema.safeParse({
        baseUrl: body.baseUrl,
        accessToken: body.accessToken,
        name: body.name,
      });
      if (creds.success) {
        await prisma.taskProvider.upsert({
          where: { userId_type: { userId, type: "CANVAS" } },
          create: {
            userId,
            type: "CANVAS",
            name: creds.data.name ?? "Canvas LMS",
            enabled: true,
            syncEnabled: true,
            serverUrl: creds.data.baseUrl.replace(/\/+$/, ""),
            accessToken: creds.data.accessToken,
            syncIntervalMinutes: DEFAULT_CANVAS_SYNC_MINUTES,
          },
          update: {
            serverUrl: creds.data.baseUrl.replace(/\/+$/, ""),
            accessToken: creds.data.accessToken,
            error: null,
          },
        });
      }
    }

    // A hand-pressed sync gives materials their full pass, skipping the 6h
    // cadence (unchanged files still aren't re-downloaded).
    const result = await syncCanvasForUser(userId, { forceMaterials: true });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logger.error(
      "Sigwald Canvas POST failed",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Canvas operation failed",
      },
      { status: 500 }
    );
  }
}
