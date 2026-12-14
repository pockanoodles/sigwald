import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import { ownedFeedRefusal } from "@/lib/owned-writes";
import { pickFields } from "@/lib/pick-fields";
import { prisma } from "@/lib/prisma";

import { loadGate } from "@/modules/gate";

const LOG_SOURCE = "calendar-feeds-route";

// Columns a person sets when adding a feed, and when editing one.
const NEW_FEED_FIELDS = [
  "name",
  "url",
  "type",
  "color",
  "enabled",
  "caldavPath",
] as const;
const EDITABLE_FEED_FIELDS = ["enabled", "color"] as const;

interface CalendarFeedUpdate {
  id: string;
  enabled?: boolean;
  color?: string | null;
}

// List all calendar feeds
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const feeds = await gate.db.calendarFeed.findMany({
      where: {
        // Filter by the current user's ID
        userId,
      },
      include: {
        account: {
          select: {
            id: true,
            provider: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return NextResponse.json(feeds);
  } catch (error) {
    logger.error(
      "Failed to fetch calendar feeds:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to fetch calendar feeds" },
      { status: 500 }
    );
  }
}

// Create a new feed
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;

    const feedData = pickFields(await request.json(), NEW_FEED_FIELDS);
    // A feed's URL and type say which module owns it, so nobody forges one.
    const refused = ownedFeedRefusal(feedData);
    if (refused) {
      return NextResponse.json({ error: refused }, { status: 400 });
    }
    const created = await prisma.calendarFeed.create({
      data: {
        ...(feedData as { name: string; type: string }),
        // Associate the feed with the current user
        userId,
      },
    });
    return NextResponse.json(created);
  } catch (error) {
    logger.error(
      "Failed to create feed:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to create feed" },
      { status: 500 }
    );
  }
}

// Batch update feeds
export async function PUT(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const { feeds } = await request.json();
    const refused = (feeds as Record<string, unknown>[])
      .map((feed) => ownedFeedRefusal(feed))
      .find(Boolean);
    if (refused) {
      return NextResponse.json({ error: refused }, { status: 400 });
    }

    // Use transaction to ensure all updates succeed or none do
    await gate.db.$transaction(
      feeds.map((feed: CalendarFeedUpdate) =>
        gate.db.calendarFeed.update({
          where: {
            id: feed.id,
            // Ensure the feed belongs to the current user
            userId,
          },
          data: pickFields(feed, EDITABLE_FEED_FIELDS),
        })
      )
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error(
      "Failed to update feeds:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to update feeds" },
      { status: 500 }
    );
  }
}

// Update calendar feed settings
export async function PATCH(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const body = await request.json();
    const { id, enabled, color } = body;
    const refused = ownedFeedRefusal(body);
    if (refused) {
      return NextResponse.json({ error: refused }, { status: 400 });
    }

    if (!id) {
      return NextResponse.json(
        { error: "Feed ID is required" },
        { status: 400 }
      );
    }

    const feed = await gate.db.calendarFeed.update({
      where: {
        id,
        // Ensure the feed belongs to the current user
        userId,
      },
      data: {
        enabled: enabled !== undefined ? enabled : undefined,
        color: color !== undefined ? color : undefined,
      },
    });

    return NextResponse.json(feed);
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2025") {
      return NextResponse.json({ error: "Feed not found" }, { status: 404 });
    }
    logger.error(
      "Failed to update calendar feed:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to update calendar feed" },
      { status: 500 }
    );
  }
}

// Delete calendar feed
export async function DELETE(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const { id } = await request.json();

    if (!id) {
      return NextResponse.json(
        { error: "Feed ID is required" },
        { status: 400 }
      );
    }

    await gate.db.calendarFeed.delete({
      where: {
        id,
        // Ensure the feed belongs to the current user
        userId,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    // Not theirs, or hidden by the gate: either way there's nothing to delete.
    if ((error as { code?: string } | null)?.code === "P2025") {
      return NextResponse.json({ error: "Feed not found" }, { status: 404 });
    }
    logger.error(
      "Failed to delete calendar feed:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to delete calendar feed" },
      { status: 500 }
    );
  }
}
