import type { ModuleManifest } from "@/modules/types";

const reminders: ModuleManifest = {
  id: "reminders",
  name: "Reminders",
  summary:
    "A morning note with the one task to start, and a heads-up before a deadline, on your phone through ntfy or Discord. Never anything about late work.",
  defaultOn: false,
  stage: "beta",
  shelf: "calendar",
  madeFor: ["Anyone who wants a nudge", "Phone-first people", "Students"],
  sources: [],
  adds: [
    "A morning note naming the task to start first, and how many more are due today",
    "One heads-up before each deadline that has a time, hours ahead as you choose",
    "Quiet hours and a daily limit, and every reminder opens Focus",
  ],
  keeps:
    "Where to send reminders (the address is stored encrypted), your times, and which reminders went out, for a month.",
  egress: [
    {
      to: "The ntfy server in the address you give (ntfy.sh or your own)",
      sends:
        "A short title, one line (a task's title and when it's due) and a link to Sigwald, plus your access token if you set one",
      why: "To put the reminder on your phone",
    },
    {
      to: "Discord (the webhook you give)",
      sends:
        "A short title, one line (a task's title and when it's due) and a link to Sigwald",
      why: "To post the reminder in your channel",
    },
  ],
};

export default reminders;
