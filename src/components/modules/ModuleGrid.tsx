"use client";

import { useMemo, useState } from "react";

import { HiOutlineCube, HiOutlineViewGrid, HiViewList } from "react-icons/hi";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import { cn } from "@/lib/utils";

import { CLIENT_MODULES } from "@/modules/client";
import { SHELVES, shelfName } from "@/modules/shelves";
import type { ModuleId, ModuleManifest, ModuleShelf } from "@/modules/types";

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
              ? "bg-surface text-foreground shadow-sm"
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
 * The Modules tab as cards: header, an explainer banner, a chip per shelf, and
 * a card per module. A card opens what a row opens in the list view: the
 * module's full pane, here in a dialog.
 */
export function ModuleGrid({
  offered,
  isOn,
  known,
  view,
  onViewChange,
  renderPane,
}: {
  offered: readonly ModuleManifest[];
  isOn: (id: ModuleId) => boolean;
  known: boolean;
  view: ModulesView;
  onViewChange: (v: ModulesView) => void;
  renderPane: (m: ModuleManifest) => React.ReactNode;
}) {
  const [shelf, setShelf] = useState<ModuleShelf | null>(null);
  const [openId, setOpenId] = useState<ModuleId | null>(null);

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
          <div className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight text-foreground">
              Modules
            </h1>
            <p className="text-sm text-muted-foreground">
              Optional parts of Sigwald. Turn on the ones you want; each adds to
              the core and can be turned off at any time.
            </p>
          </div>
          <ViewToggle view={view} onChange={onViewChange} />
        </header>

        <section className="rounded-xl border border-border bg-gradient-to-r from-rust/10 to-background p-5">
          <h2 className="text-base font-bold text-foreground">
            Make Sigwald yours
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Focus, Today, Calendar and Tasks are always there. Pick a module
            below to see what it adds, what it keeps and what it sends out,
            then turn it on.
          </p>
        </section>

        <div role="group" aria-label="Categories" className="flex flex-wrap gap-2">
          <Chip selected={shelf === null} onClick={() => setShelf(null)}>
            All
          </Chip>
          {chips.map((s) => (
            <Chip
              key={s.id}
              selected={shelf === s.id}
              onClick={() => setShelf(s.id)}
            >
              {s.name}
            </Chip>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((m) => (
            <ModuleCard
              key={m.id}
              module={m}
              on={isOn(m.id)}
              known={known}
              onOpen={() => setOpenId(m.id)}
            />
          ))}
        </div>
      </div>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpenId(null)}>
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
        "rounded-full border px-3.5 py-1.5 text-sm transition-colors duration-150",
        selected
          ? "border-rust/30 bg-rust/10 font-medium text-rust-text"
          : "border-border text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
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
  const Icon = CLIENT_MODULES[m.id].command?.icon ?? HiOutlineCube;
  const count = functionsLabel(functionCount(m));
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border bg-background text-left transition-colors duration-150 hover:border-foreground/30",
        on
          ? "border-ok/30 bg-gradient-to-b from-ok/10 to-background to-40%"
          : "border-border"
      )}
    >
      <div className="flex-1 space-y-1 p-5">
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-surface shadow-sm">
          <Icon className="h-6 w-6 text-foreground" aria-hidden />
        </span>
        <h3 className="font-semibold text-foreground">{m.name}</h3>
        <p className="line-clamp-3 min-h-[3.75rem] text-sm text-muted-foreground">
          {m.summary}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
        <span className="text-xs text-rust-text">{count}</span>
        {known ? (
          <span className="ml-auto flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs text-foreground">
            <span
              aria-hidden
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                on ? "bg-ok" : "bg-muted-foreground/50"
              )}
            />
            {on ? "On" : "Off"}
          </span>
        ) : null}
      </div>
    </button>
  );
}
