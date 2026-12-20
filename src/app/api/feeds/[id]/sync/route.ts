import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { isReadOnlyFeed } from "@/lib/feed-types";
import { newDate } from "@/lib/date-utils";
import { logger } from "@/lib/logger";

import { loadGate } from "@/modules/gate";

const LOG_SOURCE = "FeedSyncAPI";

interface CalendarEventInput {
  start: string | Date;
  end: string | Date;
  created?: string | Date;
  lastModified?: string | Date;
  [key: string]: unknown;
}

export async function POST(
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

    const { events } = await request.json();
    const { id: feedId } = await params;

    // Verify the feed belongs to the current user
    const feed = await gate.db.calendarFeed.findUnique({
      where: {
        id: feedId,
        userId,
      },
    });

    if (!feed) {
      return NextResponse.json({ error: "Feed not found" }, { status: 404 });
    }

    // This route replaces a feed's events with whatever the caller sends. An
    // iCal feed is synced by the server from its URL, so taking a body here
    // would let a caller wipe or forge it. Refuse before anything is deleted.
    if (isReadOnlyFeed(feed)) {
      return NextResponse.json(
        { error: "This calendar is read-only" },
        { status: 403 }
      );
    }

    // Start a transaction to ensure data consistency
    await gate.db.$transaction(async (tx) => {
      // Delete existing events for this feed
      await tx.calendarEvent.deleteMany({
        where: { feedId },
      });

      // Insert new events
      if (events && events.length > 0) {
        await tx.calendarEvent.createMany({
          data: events.map((event: CalendarEventInput) => ({
            ...event,
            feedId,
            // Convert Date objects to strings for database storage
            start: newDate(event.start).toISOString(),
            end: newDate(event.end).toISOString(),
            created: event.created
              ? newDate(event.created).toISOString()
              : undefined,
            lastModified: event.lastModified
              ? newDate(event.lastModified).toISOString()
              : undefined,
          })),
        });
      }

      // Update feed's lastSync timestamp
      await tx.calendarFeed.update({
        where: { id: feedId, userId },
        data: { lastSync: newDate() },
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error(
      "Failed to sync feed events:",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to sync feed events" },
      { status: 500 }
    );
  }
}
