import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import { pickFields } from "@/lib/pick-fields";
import { prisma } from "@/lib/prisma";

const LOG_SOURCE = "IntegrationSettingsAPI";

const SETTINGS_FIELDS = [
  "googleCalendarEnabled",
  "googleCalendarAutoSync",
  "googleCalendarInterval",
  "outlookCalendarEnabled",
  "outlookCalendarAutoSync",
  "outlookCalendarInterval",
] as const;

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;

    // Get the integration settings or create default ones if they don't exist
    const settings = await prisma.integrationSettings.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
      },
    });

    return NextResponse.json(settings);
  } catch (error) {
    logger.error(
      "Failed to fetch integration settings",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to fetch integration settings" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;

    const updates = pickFields(await request.json(), SETTINGS_FIELDS);

    const settings = await prisma.integrationSettings.upsert({
      where: { userId },
      update: updates,
      create: {
        userId,
        ...updates,
      },
    });

    return NextResponse.json(settings);
  } catch (error) {
    logger.error(
      "Failed to update integration settings",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to update integration settings" },
      { status: 500 }
    );
  }
}
