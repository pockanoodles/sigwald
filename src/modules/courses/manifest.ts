import type { ModuleManifest } from "@/modules/types";

const courses: ModuleManifest = {
  id: "courses",
  name: "Northeastern Undergraduate",
  shortName: "NEU Undergrad",
  summary:
    "Your Northeastern courses from Canvas: assignments ranked by what they're worth, with grades, files, announcements and your class schedule.",
  defaultOn: false,
  page: {
    href: "/courses",
    keywords: [
      "canvas",
      "courses",
      "school",
      "northeastern",
      "neu",
      "undergraduate",
      "materials",
      "library",
      "syllabus",
      "slides",
      "grades",
    ],
  },
  sources: ["CANVAS"],
  linkLabels: { CANVAS: "Open in Canvas" },
  claimLabels: { CANVAS: "All Canvas work" },
  adds: [
    "Canvas assignments in Focus and Tasks, ranked by their share of your grade",
    "The course pages, with files, grades, news and activity",
    "Your class meetings on the calendar, treated as busy time",
    "A count of new Canvas activity in the top bar",
    "Canvas grades as proof that a goal's boss fell",
  ],
  keeps:
    "Your courses, assignments, grades, files, announcements and Canvas inbox, copied from Canvas.",
  egress: [
    {
      to: "Northeastern's Canvas",
      sends: "Your Canvas access token, with each request",
      why: "To read your courses, assignments, grades, files and messages. Nothing is written back.",
    },
  ],
};

export default courses;
