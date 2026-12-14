# Modules

Sigwald's core is Focus (Now and All), Calendar, Settings and the `/modules` page. Everything else is a module that each person turns on or off, and there are exactly three: Stats (`ladder`, which includes Code), Northeastern Intramural Official (`work`) and Northeastern Undergraduate (`courses`). A module made for one place carries the place in its `name` (and a `shortName` for the rail and top bar); its id, tables and API paths keep the generic kind, so a second school would be a second module, not a rename. A removed module's id in a `UserModule` row is ignored when read (`resolveModuleStates`), and its tables stay in the schema untouched.

## Specific names, on purpose

Modules are niche and specific by design (decided 2026-12-13): a module is made for one real situation and is named for it, Northeastern's in this build. That is the point, not a leak: someone elsewhere can use a module built for their situation, or build one for their own school, team or job, the way these were built. Don't make the names generic, and don't raise it again.

A person who'd rather not see the specific name sets a nickname for the module in its dialog (`UserModule.nickname`). The rail, top bar, bottom bar and ⌘K show the nickname; the Modules page and the dialog always show the real name, so the nickname never hides what a module is. Empty goes back to the module's `shortName`.

## What a module is made of

A module is split three ways so the browser bundle never pulls in server code.

**The manifest** (`src/modules/<id>/manifest.ts`, listed in `MODULES` in `src/modules/index.ts`) is plain data that any code can import:

| Field | What it is |
|---|---|
| `id`, `name` | How the catalog names it. The id is one of `ModuleId` in `src/modules/types.ts`. |
| `defaultOn` | Whether it's on for someone who never touched it. |
| `page` | Its one entry in the rail: a path and the words ⌘K finds it by. |
| `sources` | The `Task.source` values it owns. While it's off, those tasks leave every list. |
| `repeats` | Its sources whose tasks it plans again on its own cadence (Work's timesheet). Nobody can drop one (`canDrop`): the module keeps one open task per routine, so a dropped one would stall it. |
| `linkLabels` | What a task's link says, per source ("Open in Canvas"). |
| `claimLabels` | What the goal form calls claiming every task of a source ("All Canvas work"). A source without one can't be claimed whole. |
| `description` | Exactly what it does, in five fixed sections (below). |

**The browser side** (`CLIENT_MODULES` in `src/modules/client.tsx`) holds its components. Each is optional and draws only while the module is on.

| Slot | Where it shows |
|---|---|
| `command` | Its "Go to" entry in ⌘K. |
| `Views`, `Actions` | The top bar, on its own page. Below desktop width a view switcher is one menu and an action with an icon shows only the icon. |
| `headingInViews` | Set when `Views` carries a heading of its own (Ladder: the cycle), so a narrow bar drops the page name for room. |
| `Settings` | Its row in `/modules`. |
| `Status` | One count in the top bar's status strip, on every page. |
| `FirstRun` | What Focus offers before there's anything to rank. |
| `TaskBody`, `TaskContext`, `TaskPane` | Focus's work column, Focus's context column, and the task sheet's reading pane, for tasks from its own sources. |
| `useTasksLens` | What it adds to Focus › All (below). |

**The server side** (`SERVER_MODULES` in `src/modules/server.ts`) holds what touches the database. The core calls these through `src/modules/hooks.ts`.

| Hook | What the core does with it |
|---|---|
| `jobs` | The background sync loop runs each one for everyone who has the module on, every tick. |
| `afterTasksChange` | Called whenever tasks are created or changed (`tasksChanged`), on or off. |
| `taskFacts` | Fields the module adds to tasks wherever the core hands them out (below). |
| `rankSignals` | What it tells Focus's ranking about tasks (below). |
| `claimKeys`, `claimOptions` | Keys a goal can claim a task by beyond its source and project, and the claims the goal form offers. |
| `proofItems` | Things it keeps that a boss can name as its proof, and how each one stands. |
| `search` | What the top bar's search finds among what it keeps (Courses: a course or a file; Work: a job or a shift), a group per kind of thing. Each hit links to the module's page opened on it, so the page reads its own param (`UrlAsk`). Asked only while it's on. |

Which modules a person has on lives in the `UserModule` table, one row per module they've touched (`src/modules/state.ts`). No row means the module's default.

## On and off

Turning a module off deletes nothing. While it's off:

- its rail entry is gone, and its page says it's off (`ModuleGate`);
- its sources' tasks leave the task list, Focus and the scheduler (`visibleSourceWhere`);
- its jobs don't run;
- its API routes answer 409 `module_off` (`moduleOffResponse` in `src/modules/api.ts`), so a script calling them fails loudly instead of reading stale data;
- its top bar and status count don't draw, and its task facts, rank signals and Tasks lens aren't asked.

`afterTasksChange`, `claimKeys`, `claimOptions` and `proofItems` still run while a module is off, so its data stays consistent and turning it back on finds everything in step.

## How a module talks to the core

**Task facts.** `taskFacts` returns fields per task, and the core spreads them onto the task in `GET /api/tasks`, `GET` and `PUT /api/tasks/:id`, the Focus queue and the briefing without reading them. Courses adds the course, Canvas's submission state, the share of the grade, the grade if a task in danger is missed, and the material count. Ladder adds the goals a task serves. Writes to a task keep only `Task`'s own columns, since clients send whole tasks back, facts included.

**Ranking.** The ranker (`src/lib/sigwald/rank-stage1.ts`) names no module. It reads three things a module can supply:

- `Task.impact`, how much a task matters from 0 to 1, set by the module that owns it (Courses: its share of the grade);
- `Task.closedAt`, set when the source closed a task without it being done (Canvas: missed, or the course ended);
- `rankSignals`: a `lift` from 0 to 1 for tasks the module vouches for (Ladder: the importance of a task's most important active goal), and `stakes` with a `stakesGroup` for the boost given to large work due far out (Courses: the share of the grade, within a course).

**Focus › All.** `useTasksLens` is a hook that returns the module's lens while it's on and null while it's off (`src/components/tasks/lens.ts`). A lens can narrow the list, add tabs along the bottom, add sheet columns placed after a core column with their own sort, put a word on each task's row, add a control to a row's toolbar, and say which goal a new task starts with. Ladder's lens carries all of its goal UI on that page (a tab per top goal, the Goal column and picker); Courses' carries the Mat column.

## The boundary

`src/modules/__tests__/boundary.test.ts` reads every import in `src/`. Code outside a module may reach it only through the registries (`index.ts`, `client.tsx`, `server.ts`, `hooks.ts`). `OWNED` maps each module to the paths it owns, including Courses' and Ladder's files outside `src/modules/`. A coupling that has to exist for a while goes in `KNOWN` with what will remove it, and the test fails both on a new coupling and on a listed one that's gone. `KNOWN` is empty.

Two rules keep the bundles apart. `src/modules/index.ts` and the manifests are plain data, safe in the browser, and `server.ts` and `hooks.ts` are server only. `src/modules/state.ts` has no Next.js imports, so the sync worker can load it.

## The Modules page

`/modules` lists the three modules as a card grid or a list (the choice is remembered), each with an on/off switch, in the person's own order. Picking one opens it whole in a dialog, and `?module=<id>` links straight to that dialog. The dialog shows the module's description, takes a nickname, and holds its settings.

**Order.** Dragging a card or a row moves the module; the keyboard drags by the grip (Space picks it up, the arrows move it, Space drops it, Escape puts it back). `PUT /api/modules/order` takes every module's id once, in order, and writes `UserModule.position` for all of them in one transaction, so a failed write never leaves the order half-moved. Off modules have a place too: the rail lists the ones that are on in this order, and turning one on keeps its place. On a phone the first also sits in the bottom bar. The order is per account, so every device shows the same rail. Focus and Calendar sit above the modules and don't move.

## Descriptions

Every module is described in the same five sections, as fields of `description` in its manifest (`ModuleDescription` in `src/modules/types.ts`), not as copy. The dialog draws them the same way for every module.

| Section | Field | Shape |
|---|---|---|
| Synopsis | `synopsis` | One concrete line. The cards and the first-run offer use it too. |
| Function | `functions` | One line per function, tagged with where it shows (Page, Focus, Tasks, Calendar, Top bar, Search, Goals, Modules, Background), each naming the slots and jobs that do it (`hooks`). |
| Data inputs | `inputs` | Each source: what it brings, how often, and how it arrives (`via`: a job's id, an API route, or `you` for the page's forms). |
| Data outputs | `outputs.inside`, `outputs.outside` | What it writes into the rest of Sigwald, and everything it sends out of Sigwald (`ModuleEgress`; empty means nothing leaves). |
| Retained data | `retained.on`, `retained.off` | While on: what it stores, with the tables it lives in, and what it works out and never stores. While off: what's kept, what stops, and what continues. |

`src/modules/__tests__/descriptions.test.ts` checks every part that can be checked against the code, so the text can't drift. Function must name every slot the module fills in `server.ts` and `client.tsx` and every job it runs, and nothing else (`jobs`, `command` and `headingInViews` are plumbing). Every input's job or route must exist. An empty `outside` holds only if no file the module owns (`OWNED`) calls `fetch` anywhere but Sigwald's own API; a call through a variable that reaches only Sigwald is read once and listed in `OWN_API`. Every stored table must exist in the schema. A description describes behavior and never changes it: a module that does something its description doesn't say is noted and fixed on its own.

## Code is part of Stats

Code (`src/modules/ladder/code/`) reads a person's commits as finished work: `PUT /api/sigwald/code/days` (scope `code:write`) takes each repo's day and writes one done task with source `CODE`. It has no manifest of its own. Stats' manifest owns the `CODE` source and its "All code work" claim, Stats' server contribution supplies the `repo:` and `owner:` claim keys and options (`claimKeys`, `claimOptions`), and the route answers 409 `module_off` while Stats is off.

## Adding a module

1. Add its id to `ModuleId`, write its manifest and add it to `MODULES`.
2. Add its tables to `prisma/schema.prisma` with an additive migration.
3. Put its page under `src/app/(common)/` with a layout that wraps it in `ModuleGate`. Make its API routes call `moduleOffResponse` before anything else.
4. Fill the slots and hooks it needs in `client.tsx` and `server.ts`. If it owns tasks, give them their own `source`, list it in `sources`, and set `impact` on them if they have stakes.
5. Add its paths to `OWNED` in the boundary test.
6. Write its `description`; the description test says what's missing. If it sends anything out of Sigwald, list it in `outputs.outside` and in `DATAFLOW.md`.

Work (`src/modules/work/`) is a complete small module: a page, its own tables, jobs, tasks it owns, and a source goals can claim.

A module's tasks that fall on a day (a timesheet) are due at the end of that day in the person's time zone (`endOfDayIn` in `src/lib/date-utils.ts`), the way a Canvas deadline at 11:59 PM is, so they read as that day everywhere and aren't late before it's over.
