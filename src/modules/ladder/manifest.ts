import type { ModuleManifest } from "@/modules/types";

const ladder: ModuleManifest = {
  id: "ladder",
  name: "Stats",
  // Off for a new install since 1.0: as the first thing a stranger sees, a
  // character sheet of hexes and levels reads as strange before it reads as
  // useful. Everyone with an account before then keeps it on (migration
  // 20261029150000_stats_off_by_default).
  defaultOn: false,
  page: {
    href: "/goals",
    keywords: [
      "goals",
      "bosses",
      "hex",
      "ladder",
      "stats",
      "xp",
      "level",
      "build",
    ],
  },
  // Code's days (src/modules/ladder/code): commits read as finished tasks.
  claimLabels: { CODE: "All code work" },
  description: {
    synopsis:
      "Goals for each two-month block, and the XP your finished work earns toward them.",
    functions: [
      {
        id: "ladder.page",
        where: "Page",
        does: "Stats page: each block's goals, XP, levels and bosses; step between blocks and edit the running block's Build",
        hooks: ["Views", "Actions"],
      },
      {
        id: "ladder.lift",
        where: "Focus",
        does: "Lifts a task by the importance of the most important active goal it serves",
        hooks: ["rankSignals"],
        switch: true,
      },
      {
        id: "ladder.tasks-lens",
        where: "Tasks",
        does: "A tab per top goal, a Goal column and a goal picker on every task",
        hooks: ["useTasksLens"],
      },
      {
        id: "ladder.goal-facts",
        where: "Tasks",
        does: "Every task carries the goals it's filed under, wherever tasks are handed out",
        hooks: ["taskFacts", "attentionGoals"],
      },
      {
        id: "ladder.filing",
        where: "Background",
        does: "Files each changed task under every goal whose rule claims it",
        hooks: ["afterTasksChange"],
      },
      {
        id: "ladder.code-days",
        where: "Goals",
        does: "Code days: each day you commit is a done task, and a goal can claim them by repo or by GitHub owner",
        hooks: ["claimKeys", "claimOptions"],
        switch: true,
        owns: { sources: ["CODE"], claims: ["CODE", "repo:", "owner:"] },
      },
      {
        id: "ladder.bosses",
        where: "Goals",
        does: "Bosses that fall when their proof comes in, and XP and levels for finished work",
        hooks: [],
        switch: true,
      },
      {
        id: "ladder.search",
        where: "Search",
        does: "Finds goals by title",
        hooks: ["search"],
      },
    ],
    inputs: [
      {
        from: "You",
        brings: "Goals, two-month blocks and the Build",
        when: "When you set them on the Stats page",
        via: "you",
        function: "ladder.page",
      },
      {
        from: "A goal sync",
        brings: "Goals and the Build, kept somewhere else",
        when: "Whenever it sends them",
        via: { route: "/api/sigwald/goals/project" },
        function: "ladder.page",
      },
      {
        from: "A script that reads your repos",
        brings: "For each repo and day: the number of commits and their one-line messages. Never your code",
        when: "Whenever it runs",
        via: { route: "/api/sigwald/code/days" },
        function: "ladder.code-days",
        whileOff: "stored",
      },
    ],
    outputs: {
      inside: [
        { to: "Tasks", what: "One finished task per repo per day you commit", function: "ladder.code-days" },
        { to: "Tasks", what: "Which goals each task serves", function: "ladder.filing" },
        { to: "Focus", what: "A rank lift for tasks that serve a goal", function: "ladder.lift" },
      ],
      outside: [],
    },
    retained: {
      on: {
        stored: [
          { what: "Goals and what they claim", models: ["Goal", "GoalLink"] },
          { what: "Two-month blocks and their Build", models: ["GoalCycle"] },
          { what: "Which goals each task serves", models: ["TaskGoalLink"] },
          { what: "Code days, as finished tasks", models: ["Task"] },
        ],
        derived: ["XP, from finished tasks and felled bosses", "Levels, from XP"],
      },
      off: {
        kept: ["Every goal, block, Build and code day. Nothing is deleted"],
        stops: [
          "The Stats page, the Focus lift, the Goal column and tabs, and goals in search",
          "Filing tasks under goals; it catches up on every task once it's back on",
          "Code-day tasks leave every list. Code days sent meanwhile are kept, hidden",
          "The goal sync is refused until it's back on",
        ],
      },
    },
  },
};

export default ladder;
