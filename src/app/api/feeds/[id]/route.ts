import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import { ownedFeedRefusal } from "@/lib/owned-writes";
import { pickFields } from "@/lib/pick-fields";

import { loadGate } from "@/modules/gate";

const LOG_SOURCE = "calendar-feed-route";

// The only columns a person edits on a feed.
const EDITABLE_FEED_FIELDS = ["name", "color", "enabled"] as const;

// Get a specific feed
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const { id } = await params;
    const feed = await gate.db.calendarFeed.findUnique({
      where: {
        id,
        // Ensure the feed belongs to the current user
        userId,
      },
      include: { events: true },
    });

    if (!feed) {
      return NextResponse.json({ error: "Feed not found" }, { status: 404 });
    }

    return NextResponse.json(feed);
  } catch (error) {
    logger.error(
      "Failed to fetch feed:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to fetch feed" },
      { status: 500 }
    );
  }
}

// Update a specific feed
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const { id } = await params;
    const body = await request.json();
    // A feed's URL and type say which module owns it, so nobody moves one.
    const refused = ownedFeedRefusal(body);
    if (refused) {
      return NextResponse.json({ error: refused }, { status: 400 });
    }
    const updates = pickFields(body, EDITABLE_FEED_FIELDS);
    const updated = await gate.db.calendarFeed.update({
      where: {
        id,
        // Ensure the feed belongs to the current user
        userId,
      },
      data: updates,
    });
    return NextResponse.json(updated);
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2025") {
      return NextResponse.json({ error: "Feed not found" }, { status: 404 });
    }
    logger.error(
      "Failed to update feed:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to update feed" },
      { status: 500 }
    );
  }
}

// Delete a specific feed
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const gate = await loadGate(userId);

    const { id } = await params;
    // The feed's events will be automatically deleted due to the cascade delete in the schema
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
      "Failed to delete feed:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to delete feed" },
      { status: 500 }
    );
  }
}
