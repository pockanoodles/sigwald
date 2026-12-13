/**
 * A term's class meetings as occurrences: each weekly pattern walked day by day
 * over the term's calendar days, skipping breaks, and each day's wall-clock
 * start and end turned into instants in the term's own zone. The walk is on
 * calendar days, never on instants, so it doesn't depend on the server's zone,
 * and a class at 10:30 stays at 10:30 local on both sides of a DST change.
 */
import { fromZonedTime } from "date-fns-tz";

export type TermBreak = { from: string; to: string; label?: string };

export type ScheduleTerm = {
  code: string;
  timeZone: string;
  startsOn: string;
  endsOn: string;
  breaks: TermBreak[];
};

export type ScheduleSection = {
  id: string;
  crn: string;
  subject: string;
  number: string;
  section: string | null;
  title: string;
  instructor: string | null;
};

export type ScheduleMeeting = {
  id: string;
  days: number[];
  startTime: string;
  endTime: string;
  location: string | null;
  startsOn: string | null;
  endsOn: string | null;
};

export type ClassOccurrence = {
  /** Stable per meeting and day: the calendar event's key. */
  key: string;
  sectionId: string;
  day: string;
  start: Date;
  end: Date;
  title: string;
  location: string | null;
  description: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isCalendarDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isWallTime(value: string): boolean {
  return TIME.test(value);
}

/** The calendar day after `day`, by UTC arithmetic on the date alone. */
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

function inBreak(day: string, breaks: TermBreak[]): boolean {
  return breaks.some((b) => day >= b.from && day <= b.to);
}

/** "ECON 1116" — what the calendar calls a section. */
export function sectionLabel(s: Pick<ScheduleSection, "subject" | "number">) {
  return `${s.subject} ${s.number}`;
}

export function expandMeetings(
  term: ScheduleTerm,
  sections: (ScheduleSection & { meetings: ScheduleMeeting[] })[]
): ClassOccurrence[] {
  const out: ClassOccurrence[] = [];
  for (const section of sections) {
    const description = [
      section.title,
      section.instructor,
      `CRN ${section.crn}${section.section ? ` · section ${section.section}` : ""}`,
    ]
      .filter(Boolean)
      .join("\n");
    for (const m of section.meetings) {
      const first = m.startsOn ?? term.startsOn;
      const last = m.endsOn ?? term.endsOn;
      const days = new Set(m.days);
      for (let day = first; day <= last; day = nextDay(day)) {
        if (!days.has(weekday(day)) || inBreak(day, term.breaks)) continue;
        out.push({
          key: `class:${m.id}:${day}`,
          sectionId: section.id,
          day,
          start: fromZonedTime(`${day}T${m.startTime}:00`, term.timeZone),
          end: fromZonedTime(`${day}T${m.endTime}:00`, term.timeZone),
          title: `${sectionLabel(section)} · ${section.title}`,
          location: m.location,
          description,
        });
      }
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}
