"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import { isModuleId, labelOf, moduleById, shortNameOf } from "@/modules";
import { CLIENT_MODULES } from "@/modules/client";
import { NICKNAME_MAX } from "@/modules/names";
import { cn } from "@/lib/utils";

import type { FunctionId, ModuleId, ModuleManifest } from "@/modules/types";

import { useModulesStore } from "@/store/modules";

import { ModuleGrid } from "./ModuleGrid";
import { type ModulesView, readView, writeView } from "./grid-logic";

/**
 * The Modules page: the three modules this build ships, as cards (the
 * default) or as a list. Either way a module opens whole in a dialog. The
 * open module lives in the URL (`?module=courses`), so other pages can link
 * here.
 */
export function ModuleCatalog() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const states = useModulesStore((s) => s.states);
  const known = useModulesStore((s) => s.known);
  const load = useModulesStore((s) => s.load);
  const reorder = useModulesStore((s) => s.reorder);
  // The grid is the default; a remembered choice is read after mount so the
  // server and first client render agree.
  const [view, setView] = useState<ModulesView>("grid");
  useEffect(() => {
    setView(readView(window.localStorage));
  }, []);
  const changeView = (v: ModulesView) => {
    setView(v);
    writeView(window.localStorage, v);
  };

  useEffect(() => {
    void load({ force: true });
  }, [load]);

  // The page lists modules in this person's order, the rail's.
  const ordered = useMemo(() => states.map((s) => moduleById(s.id)), [states]);

  const moduleParam = searchParams.get("module");
  const openId = moduleParam && isModuleId(moduleParam) ? moduleParam : null;

  const isOn = useCallback(
    (id: ModuleId) => known && states.some((s) => s.id === id && s.on),
    [known, states]
  );

  const setParams = useCallback(
    (change: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(change)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams]
  );

  return (
    <ModuleGrid
      modules={ordered}
      onReorder={(ids) => {
        void reorder(ids).then((ok) => {
          if (!ok) toast.error("Couldn't move that module. Try again.");
        });
      }}
      isOn={isOn}
      known={known}
      view={view}
      onViewChange={changeView}
      openId={openId}
      onOpenChange={(id) => setParams({ module: id })}
      renderPane={(m) => (
        <ModulePane module={m} on={isOn(m.id)} known={known} />
      )}
      renderState={(m) => <StateMark module={m} on={isOn(m.id)} />}
    />
  );
}

function ModulePane({
  module: m,
  on,
  known,
}: {
  module: ModuleManifest;
  on: boolean;
  known: boolean;
}) {
  const setOn = useModulesStore((s) => s.setOn);
  const states = useModulesStore((s) => s.states);
  const Settings = CLIENT_MODULES[m.id].Settings;

  const inRail = Boolean(m.page);
  const nickname = states.find((s) => s.id === m.id)?.nickname ?? null;

  const toggle = async (next: boolean) => {
    const ok = await setOn(m.id, next);
    if (!ok) {
      toast.error(`Couldn't turn ${m.name} ${next ? "on" : "off"}. Try again.`);
    }
  };

  return (
    <div className="space-y-6 p-5">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">{m.name}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {m.description.synopsis}
        </p>
      </div>

      {known ? (
        <div className="flex flex-wrap items-center gap-3">
          {on ? (
            <>
              {m.page ? (
                <Button asChild>
                  <Link href={m.page.href}>Open {labelOf(m, nickname)}</Link>
                </Button>
              ) : null}
              <Button variant="outline" onClick={() => void toggle(false)}>
                Turn off
              </Button>
            </>
          ) : (
            <Button onClick={() => void toggle(true)}>Turn on</Button>
          )}
        </div>
      ) : null}
      {known && inRail ? (
        <PaneSection label="Nickname">
          <NicknameField module={m} nickname={nickname} />
        </PaneSection>
      ) : null}

      <ModuleSections module={m} on={known && on} />

      {Settings ? (
        <PaneSection label="Settings">
          {on ? (
            <Settings />
          ) : (
            <p className="text-sm text-muted-foreground">
              Turn {m.name} on to set it up.
            </p>
          )}
        </PaneSection>
      ) : null}
    </div>
  );
}

/**
 * What this person calls the module in the rail, top bar and ⌘K. The page
 * here keeps the real name, so a nickname never hides what a module is.
 * Saves on Enter or when the field loses focus; empty goes back to the
 * module's own name.
 */
function NicknameField({
  module: m,
  nickname,
}: {
  module: ModuleManifest;
  nickname: string | null;
}) {
  const setNickname = useModulesStore((s) => s.setNickname);
  const [draft, setDraft] = useState(nickname ?? "");
  const editing = useRef(false);
  // A saved nickname shows in the field unless they're typing in it: a save
  // that lands mid-edit mustn't throw away what they've typed since.
  useEffect(() => {
    if (!editing.current) setDraft(nickname ?? "");
  }, [nickname]);

  const save = async () => {
    const next = draft.trim().replace(/\s+/g, " ") || null;
    if (next === nickname) return;
    const ok = await setNickname(m.id, next);
    if (!ok) {
      toast.error("Couldn't save the nickname. Try again.");
      setDraft(nickname ?? "");
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <Input
          aria-label={`Nickname for ${m.name}`}
          value={draft}
          maxLength={NICKNAME_MAX}
          placeholder={shortNameOf(m)}
          onFocus={() => {
            editing.current = true;
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            editing.current = false;
            void save();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setDraft(nickname ?? "");
              event.stopPropagation();
            }
          }}
          className="max-w-xs"
        />
        {nickname ? (
          <Button
            variant="quiet"
            // Keeps focus in the field, so its blur save doesn't race the reset.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              // Focus stays in the field (see onMouseDown), so typing after a reset is still an edit.
              setDraft("");
              void setNickname(m.id, null);
            }}
          >
            Reset
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        What the rail, top bar and search call it. This page keeps the name{" "}
        {m.name}.
      </p>
    </div>
  );
}

/**
 * A module's Function, Data inputs, Data outputs and Retained data, the same
 * for every module. While it's on, each switch can be turned off on its own;
 * the other lines are part of the module and go only with it. What an off
 * switch brings in or puts out is greyed, so the page stays true to what's live.
 */
function ModuleSections({ module: m, on }: { module: ModuleManifest; on: boolean }) {
  const d = m.description;
  const setFunction = useModulesStore((s) => s.setFunction);
  const off = new Set(
    useModulesStore((s) => s.states.find((x) => x.id === m.id)?.functionsOff ?? [])
  );
  const dim = (fn: FunctionId) => on && off.has(fn);
  const flip = async (fn: FunctionId, next: boolean) => {
    if (!(await setFunction(m.id, fn, next))) {
      toast.error(`Couldn't turn that ${next ? "on" : "off"}. Try again.`);
    }
  };
  return (
    <>
      <PaneSection label="Function">
        <Rows
          rows={d.functions.map((f) => [
            f.where,
            <span key={f.id} className="flex items-start justify-between gap-3">
              <span className={cn(dim(f.id) && "text-muted-foreground")}>{f.does}</span>
              {!on ? null : f.switch ? (
                <Switch
                  checked={!off.has(f.id)}
                  onCheckedChange={(next) => void flip(f.id, next)}
                  aria-label={`${f.does}: ${off.has(f.id) ? "off" : "on"}`}
                  className="mt-0.5 shrink-0"
                />
              ) : (
                <span className="er-label shrink-0 pt-0.5 text-muted-foreground">
                  Part of {shortNameOf(m)}
                </span>
              )}
            </span>,
          ])}
        />
      </PaneSection>

      <PaneSection label="Data inputs">
        <table className="w-full text-sm">
          <thead>
            <tr className="er-label text-left">
              <th className="w-[28%] pb-1.5 pr-3 font-normal">From</th>
              <th className="pb-1.5 pr-3 font-normal">Brings</th>
              <th className="w-[26%] pb-1.5 font-normal">When</th>
            </tr>
          </thead>
          <tbody className="align-top">
            {d.inputs.map((i) => (
              <tr
                key={`${i.from}:${i.brings}`}
                className={cn("border-t border-border", dim(i.function) && "opacity-50")}
              >
                <td className="py-1.5 pr-3 font-medium text-foreground">{i.from}</td>
                <td className="py-1.5 pr-3 text-foreground">{i.brings}</td>
                <td className="py-1.5 text-muted-foreground">
                  {dim(i.function) ? (i.whileOff === "stored" ? "Off: kept, hidden" : "Off") : i.when}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </PaneSection>

      <PaneSection label="Data outputs">
        <SubLabel>Inside Sigwald</SubLabel>
        <Rows
          rows={d.outputs.inside.map((o) => [
            o.to,
            dim(o.function) ? (
              <span className="text-muted-foreground">{o.what} · off</span>
            ) : (
              o.what
            ),
          ])}
        />
        <SubLabel>Out of Sigwald</SubLabel>
        {d.outputs.outside.length === 0 ? (
          <p className="text-sm text-foreground">Nothing leaves Sigwald.</p>
        ) : (
          <Rows
            rows={d.outputs.outside.map((e) => [
              e.to,
              <>
                {e.sends}.{" "}
                <span className="text-muted-foreground">{e.why}</span>
              </>,
            ])}
          />
        )}
      </PaneSection>

      <PaneSection label="Retained data">
        <SubLabel>While on</SubLabel>
        <Rows
          rows={[
            ...d.retained.on.stored.map(
              (x): [string, React.ReactNode] => [
                "Stored",
                <>
                  {x.what}{" "}
                  <span className="er-num text-xs text-muted-foreground">
                    {x.models.join(" · ")}
                  </span>
                </>,
              ]
            ),
            ...d.retained.on.derived.map((x): [string, React.ReactNode] => [
              "Never stored",
              x,
            ]),
          ]}
        />
        <SubLabel>While off</SubLabel>
        <Rows
          rows={[
            ...d.retained.off.kept.map((x): [string, React.ReactNode] => ["Kept", x]),
            ...d.retained.off.stops.map((x): [string, React.ReactNode] => ["Stops", x]),
          ]}
        />
      </PaneSection>
    </>
  );
}

/** Label | text rows: a fixed column of tags, then one line each. */
function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      {rows.map(([tag, text], i) => (
        <div key={i} className="contents">
          <dt className="er-label pt-0.5 text-muted-foreground">{tag}</dt>
          <dd className="text-foreground">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function SubLabel({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="pt-1 text-xs font-medium text-muted-foreground">{children}</h4>
  );
}

/**
 * Whether a module is on, in the list's State column: the switch itself, so a
 * row turns a module on or off in place (Kaito's pick, 2026-12-13, over the
 * bracketed mono [ ON ] and a dot with the word).
 */
function StateMark({ module: m, on }: { module: ModuleManifest; on: boolean }) {
  const setOn = useModulesStore((s) => s.setOn);
  return (
    <Switch
      checked={on}
      aria-label={`${m.name} ${on ? "on" : "off"}`}
      onClick={(e) => e.stopPropagation()}
      onCheckedChange={async (next) => {
        const ok = await setOn(m.id, next);
        if (!ok) {
          toast.error(
            `Couldn't turn ${m.name} ${next ? "on" : "off"}. Try again.`
          );
        }
      }}
    />
  );
}

function PaneSection({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 className="er-label">{label}</h3>
      {children}
    </section>
  );
}
