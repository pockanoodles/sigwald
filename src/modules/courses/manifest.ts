import type { ModuleManifest } from "@/modules/types";

const courses: ModuleManifest = {
  id: "courses",
  name: "Northeastern Undergraduate",
  shortName: "NEU Undergrad",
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
  linkLabels: { CANVAS: "Open in Canvas" },
  claimLabels: { CANVAS: "All Canvas work" },
  description: {
    synopsis:
      "Your Northeastern courses from Canvas: assignments ranked by what they're worth, with grades, files, announcements and your class schedule.",
    functions: [
      {
        id: "courses.pages",
        where: "Page",
        does: "Course pages: Activity, Grades, News and Library; fetch from Canvas now",
        hooks: ["Views", "Actions"],
      },
      {
        id: "courses.canvas-sync",
        where: "Background",
        does: "Copies your courses from Canvas and turns assignments into tasks",
        hooks: ["courses.canvas-sync", "openTaskWhere"],
        owns: { sources: ["CANVAS"] },
      },
      {
        id: "courses.grade-rank",
        where: "Focus",
        does: "Ranks an assignment by its share of the course grade",
        hooks: ["rankSignals"],
        switch: true,
      },
      {
        id: "courses.task-details",
        where: "Focus",
        does: "An assignment's grading rules, instructions, rubric and files beside the task; for one in danger, the grade you'd get if it's missed",
        hooks: ["TaskBody", "TaskContext", "TaskPane", "taskFacts"],
      },
      {
        id: "courses.first-run",
        where: "Focus",
        does: "Offers to connect Canvas before there's anything to rank",
        hooks: ["FirstRun"],
      },
      {
        id: "courses.tasks-lens",
        where: "Tasks",
        does: "Course and file-count columns, and Course and Submission filters",
        hooks: ["useTasksLens"],
      },
      {
        id: "courses.classes",
        where: "Calendar",
        does: "Your class meetings as a Classes calendar, counted as busy time",
        hooks: ["courses.classes", "briefing"],
        switch: true,
        owns: { feeds: ["school:"] },
      },
      {
        id: "courses.status",
        where: "Top bar",
        does: "A count of new Canvas activity, or a warning when Canvas refuses your token",
        hooks: ["Status"],
      },
      {
        id: "courses.boss-proof",
        where: "Goals",
        does: "A gradebook item handed in, graded or excused fells the boss that names it",
        hooks: ["proofItems"],
      },
      {
        id: "courses.claims",
        where: "Goals",
        does: "A goal can claim a whole course, or all Canvas work",
        hooks: ["claimKeys", "claimOptions"],
        switch: true,
        owns: { claims: ["CANVAS", "course:"] },
      },
      {
        id: "courses.search",
        where: "Search",
        does: "Finds courses by name or code, and files, pages and links by title",
        hooks: ["search"],
      },
      {
        id: "courses.settings",
        where: "Modules",
        does: "Settings: your Canvas token and its sync",
        hooks: ["Settings"],
      },
    ],
    inputs: [
      {
        from: "Canvas",
        brings: "Courses, assignments, grades, announcements, inbox messages, modules, files and your profile",
        when: "Every 15 minutes",
        via: { job: "courses.canvas-sync" },
        function: "courses.canvas-sync",
      },
      {
        from: "You",
        brings: "Your Canvas token, and a fetch right now",
        when: "When you save the token or press Fetch",
        via: { route: "/api/sigwald/canvas" },
        function: "courses.settings",
      },
      {
        from: "A schedule import",
        brings: "One term's sections and their meeting times",
        when: "Whenever it sends one",
        via: { route: "/api/sigwald/schedule" },
        function: "courses.classes",
      },
    ],
    outputs: {
      inside: [
        { to: "Tasks", what: "One task per Canvas assignment", function: "courses.canvas-sync" },
        { to: "Calendar", what: "A Classes calendar with every class meeting", function: "courses.classes" },
        { to: "Focus", what: "Each assignment's grade weight, for ranking", function: "courses.grade-rank" },
        { to: "Top bar", what: "The count of new Canvas activity", function: "courses.status" },
        { to: "Goals", what: "Gradebook items as proof for bosses", function: "courses.boss-proof" },
      ],
      outside: [
        {
          to: "Northeastern's Canvas",
          sends: "Your Canvas access token, with each request",
          why: "To read your courses, assignments, grades, files and messages. Nothing is written back.",
        },
      ],
    },
    retained: {
      on: {
        stored: [
          {
            what: "Courses, assignments and their groups",
            models: ["Course", "CourseAssignment", "CourseAssignmentGroup"],
          },
          {
            what: "Announcements and inbox conversations",
            models: ["CourseAnnouncement", "CourseConversation"],
          },
          {
            what: "Modules, files and which tasks they belong to",
            models: ["CourseModule", "CourseMaterial", "TaskMaterialLink"],
          },
          { what: "Canvas activity and what you've seen", models: ["CourseActivity"] },
          { what: "Grade corrections", models: ["CanvasCorrection"] },
          {
            what: "Terms, sections and class meetings",
            models: ["SchoolTerm", "ClassSection", "ClassMeeting"],
          },
          { what: "The Canvas connection and its last sync", models: ["TaskProvider"] },
        ],
        derived: ["The grade you'd get if a task is missed"],
      },
      off: {
        kept: ["Every course, assignment, file and message. Nothing is deleted"],
        stops: [
          "The Canvas sync and the class-meeting rebuild",
          "The course pages, the Focus ranking, the top-bar count and search",
          "Canvas tasks leave every list",
          "The Classes calendar leaves the calendar and stops counting as busy",
          "A boss on a gradebook item, and a goal claiming a course or all Canvas work, wait on School: nothing is felled, missed or unfiled until it's back",
        ],
      },
    },
  },
};

export default courses;
