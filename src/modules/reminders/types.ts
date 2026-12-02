/** The Reminders module's shapes, safe in the browser. */
import type { ReminderChannel } from "@/lib/notify/send";

/** What GET /api/sigwald/reminders answers: the settings, never the secret parts. */
export interface ReminderSettingsView {
  channel: ReminderChannel;
  /** "ntfy.sh/•••" when a target is saved, or null. */
  targetHint: string | null;
  hasToken: boolean;
  morningAt: string | null;
  headsUpHours: number;
  quietStart: string | null;
  quietEnd: string | null;
  dailyMax: number;
  lastError: string | null;
  lastSentAt: string | null;
}
