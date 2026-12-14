import type { ModuleManifest } from "@/modules/types";

const work: ModuleManifest = {
  id: "work",
  name: "Northeastern Intramural Official",
  shortName: "NEU IM Official",
  defaultOn: false,
  page: {
    href: "/work",
    keywords: [
      "work",
      "intramural",
      "intramurals",
      "official",
      "referee",
      "northeastern",
      "neu",
      "job",
      "shifts",
      "schedule",
      "hours",
      "timesheet",
      "pay",
    ],
  },
  repeats: ["WORK"],
  description: {
    synopsis:
      "Your shifts officiating Northeastern intramurals: every shift on the calendar, the hours and pay they add up to, and a reminder to hand in your timesheet.",
    functions: [
      {
        id: "work.page",
        where: "Page",
        does: "Shifts page: Shifts, Hours, Contacts and Jobs views; add a shift or a job by hand",
        hooks: ["Views", "Actions"],
      },
      {
        id: "work.calendar",
        where: "Calendar",
        does: "Each job's shifts as their own calendar; a shift deleted from the calendar comes back",
        hooks: ["work.calendar"],
        switch: true,
        owns: { feeds: ["work:"] },
      },
      {
        id: "work.timesheets",
        where: "Focus",
        does: 'One "Submit hours" task per pay period, held until the period ends; it can be put off but not dropped',
        hooks: ["work.timesheets"],
        switch: true,
        owns: { sources: ["WORK"] },
      },
      {
        id: "work.timesheet-details",
        where: "Focus",
        does: "The timesheet task shows the period's shifts, hours, pay and the timesheet link",
        hooks: ["TaskBody", "TaskPane"],
      },
      {
        id: "work.status",
        where: "Top bar",
        does: "The shift you're on, or the next one when it's within a day and a half",
        hooks: ["Status"],
      },
      {
        id: "work.search",
        where: "Search",
        does: "Finds jobs by name, and contacts by name or role",
        hooks: ["search"],
      },
    ],
    inputs: [
      {
        from: "A schedule import",
        brings: "One week of shifts",
        when: "Whenever it sends one",
        via: { route: "/api/sigwald/shifts" },
        function: "work.page",
      },
      {
        from: "A contacts import",
        brings: "The roster of people to call for a job",
        when: "Whenever it sends one",
        via: { route: "/api/sigwald/work/import/contacts" },
        function: "work.page",
      },
      {
        from: "You",
        brings: "Jobs, shifts, pay periods and contacts",
        when: "When you add or edit them on the Shifts page",
        via: "you",
        function: "work.page",
      },
    ],
    outputs: {
      inside: [
        { to: "Calendar", what: "One calendar per job, holding its shifts", function: "work.calendar" },
        { to: "Tasks", what: 'A "Submit hours" task per pay period', function: "work.timesheets" },
        { to: "Top bar", what: "The current or next shift", function: "work.status" },
      ],
      outside: [],
    },
    retained: {
      on: {
        stored: [
          { what: "Jobs and their pay periods", models: ["Job"] },
          { what: "Every shift and how it went", models: ["Shift"] },
          { what: "Contacts for each job", models: ["JobContact"] },
          { what: "Shifts as calendar events", models: ["CalendarFeed", "CalendarEvent"] },
        ],
        derived: ["Hours against your weekly cap", "Pay so far"],
      },
      off: {
        kept: ["Every job, shift and contact. Nothing is deleted"],
        stops: [
          "The Shifts page, the top-bar shift and search",
          "New timesheet tasks, and bringing back deleted shift events",
          "Timesheet tasks leave every list",
          "Each job's shift calendar leaves the calendar and stops counting as busy",
          "Schedule and contact imports are refused until it's back on",
        ],
      },
    },
  },
};

export default work;
