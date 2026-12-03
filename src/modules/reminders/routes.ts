/**
 * The Reminders module's HTTP handlers. The route files under
 * src/app/api/sigwald/reminders only forward here. Every handler answers 409
 * module_off while Reminders is off. The target and token are never sent back
 * to the browser: it sees whether one is set and the host it's on.
 */
import { NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import {
  REMINDER_CHANNELS,
  type ReminderChannel,
  sendReminder,
  targetHint,
  targetProblem,
} from "@/lib/notify/send";
import { prisma } from "@/lib/prisma";

import { moduleOffResponse } from "@/modules/api";

import { reminderUrl } from "./run";
import type { ReminderSettingsView } from "./types";

const LOG_SOURCE = "RemindersAPI";

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 07:30")
  .nullable();

const settingsBody = z.object({
  channel: z.enum(REMINDER_CHANNELS as [ReminderChannel, ...ReminderChannel[]]),
  /** A new target; leave it out to keep the one saved. */
  target: z.string().trim().min(1).max(500).optional(),
  /** A new ntfy token, null to remove it, absent to keep it. */
  token: z.string().trim().max(200).nullable().optional(),
  morningAt: time,
  headsUpHours: z.number().int().min(0).max(24),
  quietStart: time,
  quietEnd: time,
  dailyMax: z.number().int().min(1).max(50),
});

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function view(
  row: Awaited<ReturnType<typeof prisma.reminderSettings.findUnique>>
): ReminderSettingsView {
  return {
    channel: (row?.channel as ReminderChannel) ?? "ntfy",
    targetHint: row?.target ? targetHint(row.target) : null,
    hasToken: !!row?.token,
    morningAt: row ? row.morningAt : "07:30",
    headsUpHours: row?.headsUpHours ?? 3,
    quietStart: row ? row.quietStart : "22:00",
    quietEnd: row ? row.quietEnd : "07:00",
    dailyMax: row?.dailyMax ?? 6,
    lastError: row?.lastError ?? null,
    lastSentAt: row?.lastSentAt?.toISOString() ?? null,
  };
}

async function guard(request: NextRequest) {
  const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
  if ("response" in auth) return { response: auth.response };
  const off = await moduleOffResponse(auth.userId, "reminders");
  if (off) return { response: off };
  return { userId: auth.userId };
}

/** GET /api/sigwald/reminders: the settings, without the secret parts. */
export async function getReminderSettings(request: NextRequest) {
  const g = await guard(request);
  if ("response" in g) return g.response;
  const row = await prisma.reminderSettings.findUnique({
    where: { userId: g.userId },
  });
  return NextResponse.json(view(row));
}

/** PUT /api/sigwald/reminders: saves the settings. */
export async function putReminderSettings(request: NextRequest) {
  const g = await guard(request);
  if ("response" in g) return g.response;
  const parsed = settingsBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Those settings don't fit" },
      { status: 400 }
    );
  }
  const body = parsed.data;
  const current = await prisma.reminderSettings.findUnique({
    where: { userId: g.userId },
  });
  // A new channel needs its own address: an ntfy topic isn't a webhook.
  const target =
    body.target ?? (current?.channel === body.channel ? current.target : null);
  if (!target) {
    return NextResponse.json(
      {
        error:
          body.channel === "discord"
            ? "Paste the Discord webhook address."
            : "Paste the ntfy topic address.",
      },
      { status: 400 }
    );
  }
  const problem = targetProblem(body.channel, target);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
  }
  // A saved token belongs to the server it was made for: one moved to
  // another server is forgotten unless a new token comes with it, so it's
  // never sent to a host it wasn't meant for.
  const sameServer =
    current?.channel === body.channel &&
    !!current?.target &&
    originOf(current.target) === originOf(target);
  const token =
    body.channel === "discord"
      ? null
      : body.token !== undefined
        ? body.token || null
        : sameServer
          ? (current?.token ?? null)
          : null;
  const data = {
    channel: body.channel,
    target,
    token,
    morningAt: body.morningAt,
    headsUpHours: body.headsUpHours,
    quietStart: body.quietStart,
    quietEnd: body.quietEnd,
    dailyMax: body.dailyMax,
    // A new address starts with a clean slate.
    ...(target !== current?.target ? { lastError: null } : {}),
  };
  const row = await prisma.reminderSettings.upsert({
    where: { userId: g.userId },
    create: { userId: g.userId, ...data },
    update: data,
  });
  logger.info("Reminder settings saved", { channel: body.channel }, LOG_SOURCE);
  return NextResponse.json(view(row));
}

/** POST /api/sigwald/reminders/test: sends one now, quiet hours or not. */
export async function testReminder(request: NextRequest) {
  const g = await guard(request);
  if ("response" in g) return g.response;
  const row = await prisma.reminderSettings.findUnique({
    where: { userId: g.userId },
  });
  if (!row?.target) {
    return NextResponse.json(
      { error: "Save where to send them first." },
      { status: 400 }
    );
  }
  const result = await sendReminder(
    {
      channel: row.channel as ReminderChannel,
      target: row.target,
      token: row.token,
    },
    {
      title: "Sigwald",
      body: "Reminders reach you here. Tap to open Focus.",
      url: reminderUrl(null),
    }
  );
  await prisma.reminderSettings.update({
    where: { userId: g.userId },
    data: result.ok
      ? { lastError: null, lastSentAt: new Date() }
      : { lastError: result.error },
  });
  return result.ok
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: result.error }, { status: 502 });
}

/** DELETE /api/sigwald/reminders: forgets where to send them. */
export async function deleteReminderSettings(request: NextRequest) {
  const g = await guard(request);
  if ("response" in g) return g.response;
  await prisma.reminderSettings.deleteMany({ where: { userId: g.userId } });
  return NextResponse.json(view(null));
}
