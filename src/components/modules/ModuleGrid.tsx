"use client";

import { useMemo } from "react";

import { HiOutlineCube, HiOutlineViewGrid, HiViewList } from "react-icons/hi";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import { cn } from "@/lib/utils";

import { CLIENT_MODULES } from "@/modules/client";
import { SHELVES, shelfName } from "@/modules/shelves";
import type {
  ModuleId,
  ModuleManifest,
  ModuleShelf,
  ModuleStage,
} from "@/modules/types";

import {
  type ModulesView,
  filterByShelf,
  functionCount,
  functionsLabel,
} from "./grid-logic";

/** The grid | list switch, for the page header and for the list view's strip. */
export function ViewToggle({
  view,
  onChange,
}: {
  view: ModulesView;
  onChange: (v: ModulesView) => void;
}) {
  const options = [
    { id: "grid" as const, label: "Grid view", Icon: HiOutlineViewGrid },
    { id: "list" as const, label: "List view", Icon: HiViewList },
  ];
  return (
    <div
      role="group"
      aria-label="Modules view"
      className="flex flex-none rounded-lg border border-border bg-background p-0.5"
    >
      {options.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={view === id}
          onClick={() => onChange(id)}
          className={cn(
            "flex h-7 w-8 items-center justify-center rounded-md transition-colors duration-150",
            view === id
              ? "bg-surface text-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}

/**
 * The Modules tab: header, an explainer banner, a chip per shelf, then the
 * modules as cards (the default) or as a list. Both open what a module is in
 * full, its pane, in a dialog. The shelf and the open module are the URL's
 * (ModuleCatalog), so links from other pages land here.
 */
export function ModuleGrid({
  offered,
  isOn,
  known,
  view,
  onViewChange,
  shelf,
  onShelfChange,
  openId,
  onOpenChange,
  renderPane,
  renderState,
}: {
  offered: readonly ModuleManifest[];
  isOn: (id: ModuleId) => boolean;
  known: boolean;
  view: ModulesView;
  onViewChange: (v: ModulesView) => void;
  shelf: ModuleShelf | null;
  onShelfChange: (shelf: ModuleShelf | null) => void;
  openId: ModuleId | null;
  onOpenChange: (id: ModuleId | null) => void;
  renderPane: (m: ModuleManifest) => React.ReactNode;
  renderState: (m: ModuleManifest) => React.ReactNode;
}) {
  const chips = useMemo(
    () => SHELVES.filter((s) => offered.some((m) => m.shelf === s.id)),
    [offered]
  );
  const shown = filterByShelf(offered, shelf);
  const open = offered.find((m) => m.id === openId) ?? null;

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
        <header className="flex items-start justify-between gap-4">
          {/* The top bar already titles the page MODULES. */}
          <div>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Optional parts of Sigwald. Turn on the ones you want; each adds to
              the core and can be turned off at any time.
            </p>
          </div>
          <ViewToggle view={view} onChange={onViewChange} />
        </header>

        <section className="rounded-lg border border-border bg-surface p-5">
          <h2 className="text-base font-semibold text-foreground">
            Make Sigwald yours
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Focus, Calendar and Tasks are always there. Pick a module
            below to see what it adds, what it keeps and what it sends out,
            then turn it on.
          </p>
        </section>

        <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
          <Chip selected={shelf === null} onClick={() => onShelfChange(null)}>
            All
          </Chip>
          {chips.map((s) => (
            <Chip
              key={s.id}
              selected={shelf === s.id}
              onClick={() => onShelfChange(s.id)}
            >
              {s.name}
            </Chip>
          ))}
        </div>

        {view === "grid" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((m) => (
              <ModuleCard
                key={m.id}
                module={m}
                on={isOn(m.id)}
                known={known}
                onOpen={() => onOpenChange(m.id)}
              />
            ))}
          </div>
        ) : (
          <ModuleList
            modules={shown}
            isOn={isOn}
            known={known}
            onOpen={(id) => onOpenChange(id)}
            renderState={renderState}
          />
        )}
      </div>

      <Dialog open={open !== null} onOpenChange={(o) => !o && onOpenChange(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto p-0">
          <DialogTitle className="sr-only">
            {open ? `${open.name} (${shelfName(open.shelf)})` : "Module"}
          </DialogTitle>
          {open ? renderPane(open) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "rounded-md border px-3 py-1.5 text-sm transition-colors duration-150",
        selected
          ? "border-foreground bg-foreground font-medium text-background"
          : "border-border text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function ModuleIcon({ module: m, size }: { module: ModuleManifest; size: "lg" | "sm" }) {
  const Icon = CLIENT_MODULES[m.id].command?.icon ?? HiOutlineCube;
  return (
    <span
      className={cn(
        "flex flex-none items-center justify-center rounded-md border border-border bg-surface",
        size === "lg" ? "mb-3 h-11 w-11" : "h-9 w-9"
      )}
    >
      <Icon
        className={cn("text-foreground", size === "lg" ? "h-6 w-6" : "h-[18px] w-[18px]")}
        aria-hidden
      />
    </span>
  );
}

/** On or off as a dot and the word, the cards' footer mark. */
function OnDot({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-xs",
        on ? "text-foreground" : "text-muted-foreground"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          on ? "bg-ok" : "bg-muted-foreground/50"
        )}
      />
      {on ? "On" : "Off"}
    </span>
  );
}

function ModuleCard({
  module: m,
  on,
  known,
  onOpen,
}: {
  module: ModuleManifest;
  on: boolean;
  known: boolean;
  onOpen: () => void;
}) {
  const count = functionsLabel(functionCount(m));
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border text-left transition-colors duration-150 hover:border-foreground/30",
        on ? "border-ok/40 bg-ok/5" : "border-border bg-background"
      )}
    >
      <div className="flex-1 space-y-1 p-5">
        <ModuleIcon module={m} size="lg" />
        <h3 className="flex items-baseline gap-2 font-semibold text-foreground">
          {m.name}
          <StageTag stage={m.stage} />
        </h3>
        <p className="line-clamp-3 min-h-[3.75rem] text-sm text-muted-foreground">
          {m.summary}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
        <span className="text-xs text-muted-foreground">{count}</span>
        {known ? (
          <span className="ml-auto">
            <OnDot on={on} />
          </span>
        ) : null}
      </div>
    </button>
  );
}

/** Columns of the list, shared by its head and its rows. */
const LIST_COLS =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 md:grid-cols-[minmax(0,1fr)_7.5rem_9rem_4.5rem] lg:grid-cols-[minmax(0,1fr)_7.5rem_9rem_minmax(0,12rem)_4.5rem]";

/**
 * The cards as rows: the same icon, name, summary, count and state, one line
 * each, for reading down a long shelf. A row opens the module's dialog; the
 * state cell is its own control, raised above the row's click.
 */
function ModuleList({
  modules,
  isOn,
  known,
  onOpen,
  renderState,
}: {
  modules: readonly ModuleManifest[];
  isOn: (id: ModuleId) => boolean;
  known: boolean;
  onOpen: (id: ModuleId) => void;
  renderState: (m: ModuleManifest) => React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div
        aria-hidden
        className={cn(LIST_COLS, "er-label border-b border-border bg-surface px-4 py-2.5")}
      >
        <span>Module</span>
        <span className="hidden md:block">Shelf</span>
        <span className="hidden md:block">Adds</span>
        <span className="hidden lg:block">Sends data to</span>
        <span>State</span>
      </div>
      <ul className="divide-y divide-border">
        {modules.map((m) => {
          const on = isOn(m.id);
          return (
            <li
              key={m.id}
              className={cn(
                LIST_COLS,
                "relative px-4 py-3 transition-colors duration-150 hover:bg-hover",
                on ? "bg-ok/5" : "bg-background"
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <ModuleIcon module={m} size="sm" />
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpen(m.id)}
                    className="flex items-baseline gap-2 text-left font-semibold text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[var(--er-accent)]"
                  >
                    {m.name}
                    <StageTag stage={m.stage} />
                  </button>
                  <p className="truncate text-sm text-muted-foreground">
                    {m.summary}
                  </p>
                </div>
              </div>
              <span className="hidden truncate text-sm text-muted-foreground md:block">
                {shelfName(m.shelf)}
              </span>
              <span className="hidden truncate text-sm text-muted-foreground md:block">
                {functionsLabel(functionCount(m)) ?? "\u2014"}
              </span>
              <span className="hidden truncate text-sm text-muted-foreground lg:block">
                {m.egress.length > 0
                  ? m.egress.map((e) => e.to).join(", ")
                  : "Nothing leaves Sigwald"}
              </span>
              <span className="relative z-10 flex justify-start">
                {known ? renderState(m) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const STAGE_TAGS = {
  beta: {
    label: "Beta",
    title: "In beta: it works, but what it does may still change",
  },
  parked: {
    label: "Parked",
    title:
      "Parked: it keeps working for you, but it isn't offered to anyone new",
  },
} as const;

/**
 * A module that's in beta or parked. Faint stencil caps beside the name, not
 * a coloured badge: it's a note about the module, not a status to act on, so
 * it stays out of the rust and out of the State column. Ready modules carry
 * none.
 */
export function StageTag({
  stage,
  className,
}: {
  stage: ModuleStage;
  className?: string;
}) {
  if (stage === "ready") return null;
  const tag = STAGE_TAGS[stage];
  return (
    <span
      title={tag.title}
      className={cn(
        "text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint",
        className
      )}
    >
      {tag.label}
    </span>
  );
}

