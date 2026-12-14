/**
 * The school schedule: terms, sections and meetings own when classes meet,
 * and the calendar shows them through one read-only SCHOOL feed per person.
 * The feed's events are a projection, rebuilt from the meetings by
 * `reconcileClassEvents` (after every import, and on each sync tick, which
 * puts back anything deleted). The scheduler and availability count the feed
 * as busy whether or not it's chosen in Auto Schedule's calendars.
 */
import { z } from "zod";

import { type Db as Client, type DbTransaction, prisma } from "@/lib/prisma";
import {
  type ClassOccurrence,
  type TermBreak,
  expandMeetings,
  isCalendarDay,
  isWallTime,
} from "@/lib/school/meetings";

type Db = Client | DbTransaction;

const SCHOOL_FEED_URL = "school:classes";
/**
 * The classes feed's type: a projection of the meetings, so the core keeps
 * its events read-only (lib/feed-types.ts) and nobody can add one by hand.
 */
export const SCHOOL_FEED_TYPE = "SCHOOL";

const day = z.string().refine(isCalendarDay, "a calendar day, YYYY-MM-DD");
const time = z.string().refine(isWallTime, "a wall-clock time, HH:mm");

const meetingInput = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).min(1),
    startTime: time,
    endTime: time,
    location: z.string().trim().min(1).nullish(),
    startsOn: day.nullish(),
    endsOn: day.nullish(),
  })
  .refine((m) => m.startTime < m.endTime, "a meeting ends after it starts");

export const termInput = z
  .object({
    code: z.string().trim().min(1),
    name: z.string().trim().min(1),
    timeZone: z
      .string()
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "an IANA time zone")
      .default("America/New_York"),
    startsOn: day,
    endsOn: day,
    breaks: z
      .array(
        z.object({ from: day, to: day, label: z.string().trim().optional() })
      )
      .default([]),
    sections: z.array(
      z.object({
        crn: z.string().trim().min(1),
        subject: z.string().trim().min(1),
        number: z.string().trim().min(1),
        section: z.string().trim().min(1).nullish(),
        title: z.string().trim().min(1),
        instructor: z.string().trim().min(1).nullish(),
        meetings: z.array(meetingInput).min(1),
      })
    ),
  })
  .refine((t) => t.startsOn <= t.endsOn, "a term ends after it starts");

export type TermInput = z.infer<typeof termInput>;

/**
 * Puts a term in as given: its dates, and exactly the sections listed (a
 * section left out is dropped, with its meetings). Then rebuilds the calendar.
 */
export async function importTerm(userId: string, input: TermInput) {
  const term = await prisma.$transaction(async (tx) => {
    const data = {
      name: input.name,
      timeZone: input.timeZone,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      breaks: input.breaks,
    };
    const term = await tx.schoolTerm.upsert({
      where: { userId_code: { userId, code: input.code } },
      create: { userId, code: input.code, ...data },
      update: data,
    });
    await tx.classSection.deleteMany({
      where: {
        termId: term.id,
        crn: { notIn: input.sections.map((s) => s.crn) },
      },
    });
    for (const s of input.sections) {
      const fields = {
        subject: s.subject,
        number: s.number,
        section: s.section ?? null,
        title: s.title,
        instructor: s.instructor ?? null,
      };
      const section = await tx.classSection.upsert({
        where: { termId_crn: { termId: term.id, crn: s.crn } },
        create: { termId: term.id, crn: s.crn, ...fields },
        update: fields,
      });
      await tx.classMeeting.deleteMany({ where: { sectionId: section.id } });
      await tx.classMeeting.createMany({
        data: s.meetings.map((m) => ({
          sectionId: section.id,
          days: [...new Set(m.days)].sort(),
          startTime: m.startTime,
          endTime: m.endTime,
          location: m.location ?? null,
          startsOn: m.startsOn ?? null,
          endsOn: m.endsOn ?? null,
        })),
      });
    }
    return term;
  });
  const events = await reconcileClassEvents(userId);
  return { termId: term.id, sections: input.sections.length, events };
}

/** Every class occurrence of every term the person has. */
export async function classOccurrences(
  userId: string,
  db: Db = prisma
): Promise<ClassOccurrence[]> {
  const terms = await db.schoolTerm.findMany({
    where: { userId },
    include: { sections: { include: { meetings: true } } },
  });
  return terms.flatMap((t) =>
    expandMeetings(
      { ...t, breaks: (t.breaks as TermBreak[] | null) ?? [] },
      t.sections
    )
  );
}

/** The person's classes feed, made when they first have a class. */
async function ensureClassFeed(db: Db, userId: string): Promise<string> {
  const found = await db.calendarFeed.findFirst({
    where: { userId, type: SCHOOL_FEED_TYPE, url: SCHOOL_FEED_URL },
    select: { id: true },
  });
  if (found) return found.id;
  const feed = await db.calendarFeed.create({
    data: {
      userId,
      type: SCHOOL_FEED_TYPE,
      url: SCHOOL_FEED_URL,
      name: "Classes",
      color: "#8E44ADFF",
      enabled: true,
    },
    select: { id: true },
  });
  return feed.id;
}

/** The ids of the person's classes feeds (none until they have a class). */
export async function classFeedIds(userId: string): Promise<string[]> {
  const feeds = await prisma.calendarFeed.findMany({
    where: { userId, type: SCHOOL_FEED_TYPE },
    select: { id: true },
  });
  return feeds.map((f) => f.id);
}

/**
 * Makes the classes feed match the meetings: adds what's missing, rewrites
 * what changed, removes what no longer meets. One read when nothing changed.
 * Returns how many events it touched.
 */
export async function reconcileClassEvents(userId: string): Promise<number> {
  const wanted = await classOccurrences(userId);
  const existingFeed = await prisma.calendarFeed.findFirst({
    where: { userId, type: SCHOOL_FEED_TYPE },
    select: { id: true },
  });
  if (wanted.length === 0 && !existingFeed) return 0;

  return prisma.$transaction(
    async (tx) => {
      const feedId = await ensureClassFeed(tx, userId);
      const have = await tx.calendarEvent.findMany({
        where: { feedId },
        select: {
          id: true,
          externalEventId: true,
          title: true,
          start: true,
          end: true,
          location: true,
          description: true,
        },
      });
      const byKey = new Map(have.map((e) => [e.externalEventId, e]));
      const wantedKeys = new Set(wanted.map((o) => o.key));
      let touched = 0;

      const stale = have.filter(
        (e) => !e.externalEventId || !wantedKeys.has(e.externalEventId)
      );
      if (stale.length > 0) {
        await tx.calendarEvent.deleteMany({
          where: { id: { in: stale.map((e) => e.id) } },
        });
        touched += stale.length;
      }

      const create = [];
      for (const o of wanted) {
        const data = {
          title: o.title,
          start: o.start,
          end: o.end,
          location: o.location,
          description: o.description,
        };
        const e = byKey.get(o.key);
        if (!e) {
          create.push({
            ...data,
            feedId,
            externalEventId: o.key,
            status: "confirmed",
            transparency: "OPAQUE",
          });
          continue;
        }
        const same =
          e.title === o.title &&
          e.start.getTime() === o.start.getTime() &&
          e.end.getTime() === o.end.getTime() &&
          e.location === o.location &&
          e.description === o.description;
        if (!same) {
          await tx.calendarEvent.update({ where: { id: e.id }, data });
          touched += 1;
        }
      }
      if (create.length > 0) {
        await tx.calendarEvent.createMany({ data: create });
        touched += create.length;
      }
      return touched;
    },
    { timeout: 30_000 }
  );
}

export type ClassToday = {
  title: string;
  location: string | null;
  start: string;
  end: string;
};

/** Classes from `from` to `to`, soonest first, as Focus shows them. */
export async function classesBetween(
  userId: string,
  from: Date,
  to: Date
): Promise<ClassToday[]> {
  const events = await prisma.calendarEvent.findMany({
    where: {
      feed: { userId, type: SCHOOL_FEED_TYPE },
      end: { gt: from },
      start: { lt: to },
    },
    orderBy: { start: "asc" },
    select: { title: true, location: true, start: true, end: true },
  });
  return events.map((e) => ({
    title: e.title,
    location: e.location,
    start: e.start.toISOString(),
    end: e.end.toISOString(),
  }));
}

/** The class in progress, or else the next to start, within two weeks. */
export async function nextClass(
  userId: string,
  now: Date
): Promise<ClassToday | null> {
  const e = await prisma.calendarEvent.findFirst({
    where: {
      feed: { userId, type: SCHOOL_FEED_TYPE },
      end: { gt: now },
      start: { lt: new Date(now.getTime() + 14 * 86_400_000) },
    },
    orderBy: { start: "asc" },
    select: { title: true, location: true, start: true, end: true },
  });
  return e
    ? {
        title: e.title,
        location: e.location,
        start: e.start.toISOString(),
        end: e.end.toISOString(),
      }
    : null;
}

/** The person's terms with their sections, for the API. */
export async function listTerms(userId: string) {
  return prisma.schoolTerm.findMany({
    where: { userId },
    orderBy: { startsOn: "desc" },
    include: {
      sections: {
        orderBy: { subject: "asc" },
        include: { meetings: true },
      },
    },
  });
}
