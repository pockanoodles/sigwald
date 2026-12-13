import type { ModuleManifest } from "@/modules/types";

const ladder: ModuleManifest = {
  id: "ladder",
  name: "Stats",
  summary:
    "Goals for each two-month block, and the XP your finished work earns toward them.",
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
  sources: ["CODE"],
  claimLabels: { CODE: "All code work" },
  adds: [
    "Tasks that serve an important goal rank higher in Focus and Tasks",
    "A goal on each task, picked by hand or claimed by a rule",
    "The Stats page, with goals, XP, levels and bosses",
    "A finished task for each day you commit to a repo, which a goal can claim by repo or GitHub owner",
  ],
  keeps:
    "Your goals, two-month blocks and Build. XP is worked out from finished tasks and never stored. For each repo and day you committed: how many commits and their one-line messages, sent in by a script that reads your repos (ops' worklog pump); Sigwald never reads your code.",
  egress: [],
};

export default ladder;
