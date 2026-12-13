"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

import { ModuleGrid, StageTag } from "./ModuleGrid";
import { type ModulesView, readView, writeView } from "./grid-logic";

import { cn } from "@/lib/utils";

import { MODULES, isModuleId, isOffered } from "@/modules";
import { CLIENT_MODULES } from "@/modules/client";
import { SHELVES, shelfName } from "@/modules/shelves";
import type {
  ModuleId,
  ModuleManifest,
  ModuleShelf,
} from "@/modules/types";

import { useModulesStore } from "@/store/modules";

/**
 * The marketplace: every module this build ships, as cards (the default) or
 * as a list, under one header, banner and row of shelf chips. Either way a
 * module opens whole in a dialog. The shelf and the open module live in the
 * URL (`?shelf=money`, `?module=courses`), so other pages can link here.
 */
export function ModuleCatalog() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const states = useModulesStore((s) => s.states);
  const known = useModulesStore((s) => s.known);
  const load = useModulesStore((s) => s.load);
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

  // What this person is offered: everything but the parked modules they've
  // never used.
  const offered = useMemo(
    () =>
      MODULES.filter((m) =>
        isOffered(
          m,
          states.find((s) => s.id === m.id)
        )
      ),
    [states]
  );

  const shelfParam = searchParams.get("shelf");
  const shelf =
    SHELVES.some((s) => s.id === shelfParam) &&
    offered.some((m) => m.shelf === shelfParam)
      ? (shelfParam as ModuleShelf)
      : null;
  const moduleParam = searchParams.get("module");
  const openId =
    moduleParam &&
    isModuleId(moduleParam) &&
    offered.some((m) => m.id === moduleParam)
      ? moduleParam
      : null;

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
      offered={offered}
      isOn={isOn}
      known={known}
      view={view}
      onViewChange={changeView}
      shelf={shelf}
      onShelfChange={(next) => setParams({ shelf: next })}
      openId={openId}
      onOpenChange={(id) => setParams({ module: id })}
      renderPane={(m) => <ModulePane module={m} on={isOn(m.id)} known={known} />}
      renderState={(m) => <StateMark module={m} on={isOn(m.id)} />}
    />
  );
}

function makesText(m: ModuleManifest): string | null {
  const makes = m.connect?.makes;
  if (!makes?.length) return null;
  const words = makes.map((x) =>
    x === "tasks" ? "tasks" : x === "events" ? "calendar events" : "numbers"
  );
  return words.length === 1
    ? words[0]
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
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
  const move = useModulesStore((s) => s.move);
  const states = useModulesStore((s) => s.states);
  const Settings = CLIENT_MODULES[m.id].Settings;

  // The rail lists only modules with a page, so that's what a place counts.
  const onIds = useMemo(
    () =>
      states
        .filter((s) => s.on && MODULES.find((x) => x.id === s.id)?.page)
        .map((s) => s.id),
    [states]
  );
  const railIndex = onIds.indexOf(m.id);
  const inRail = Boolean(m.page);
  const makes = makesText(m);

  const toggle = async (next: boolean) => {
    const ok = await setOn(m.id, next);
    if (!ok) {
      toast.error(`Couldn't turn ${m.name} ${next ? "on" : "off"}. Try again.`);
    }
  };

  return (
    <div className="space-y-6 p-5">
      <div className="space-y-2">
        <h2 className="flex items-baseline gap-2.5 text-lg font-semibold text-foreground">
          {m.name}
          <StageTag stage={m.stage} />
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {m.summary}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pt-1 text-[13px]">
          <dt className="text-muted-foreground">Shelf</dt>
          <dd className="text-foreground">{shelfName(m.shelf)}</dd>
          <dt className="text-muted-foreground">Made for</dt>
          <dd className="text-foreground">{m.madeFor.join(" · ")}</dd>
          {m.connect ? (
            <>
              <dt className="text-muted-foreground">Reads</dt>
              <dd className="text-foreground">
                {m.connect.service ? (
                  <a
                    href={m.connect.service.homepage}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-border underline-offset-4 hover:text-rust-text"
                  >
                    {m.connect.service.name}
                  </a>
                ) : (
                  "Nothing outside Sigwald"
                )}
              </dd>
            </>
          ) : null}
          {makes ? (
            <>
              <dt className="text-muted-foreground">Makes</dt>
              <dd className="text-foreground">{makes}</dd>
            </>
          ) : null}
        </dl>
      </div>

      {known ? (
        <div className="flex flex-wrap items-center gap-3">
          {on ? (
            <>
              {m.page ? (
                <Button asChild>
                  <Link href={m.page.href}>Open {m.name}</Link>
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
      {m.stage === "parked" ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Parked: it isn&apos;t offered to anyone new while the modules that are
          offered get checked against real accounts. It keeps working for you,
          and stays here for you whether it&apos;s on or off.
        </p>
      ) : null}

      <PaneSection label="Adds">
        <ul className="space-y-1.5 text-sm text-foreground">
          {m.adds.map((line) => (
            <li key={line} className="flex gap-2">
              <span aria-hidden className="text-muted-foreground">
                ·
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </PaneSection>

      <PaneSection label="Keeps">
        <p className="text-sm text-foreground">{m.keeps}</p>
      </PaneSection>

      <PaneSection label="Sends out of Sigwald">
        {m.egress.length === 0 ? (
          <p className="text-sm text-foreground">
            Nothing. Everything it does stays in Sigwald.
          </p>
        ) : (
          <ul className="space-y-3">
            {m.egress.map((e) => (
              <li key={e.to} className="text-sm">
                <p className="font-medium text-foreground">{e.to}</p>
                <p className="text-muted-foreground">
                  {e.sends}. {e.why}
                </p>
              </li>
            ))}
          </ul>
        )}
      </PaneSection>

      {on && inRail && railIndex >= 0 && onIds.length > 1 ? (
        <PaneSection label="Place in the rail">
          <div className="flex items-center gap-3">
            <span className="er-num text-xs text-muted-foreground">
              {railIndex + 1} of {onIds.length}
            </span>
            <Button
              variant="quiet"
              disabled={railIndex === 0}
              onClick={() => void move(m.id, -1)}
            >
              Up
            </Button>
            <Button
              variant="quiet"
              disabled={railIndex === onIds.length - 1}
              onClick={() => void move(m.id, 1)}
            >
              Down
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            The #1 module also sits in the bottom bar on a phone.
          </p>
        </PaneSection>
      ) : null}

      {Settings ? (
        m.connect ? (
          // A connector module's pane brings its own sections: account,
          // settings, reading, numbers, what it holds.
          on ? (
            <Settings />
          ) : (
            <PaneSection label="Set up">
              <p className="text-sm text-muted-foreground">
                Turn {m.name} on to connect it and pick its settings.
              </p>
            </PaneSection>
          )
        ) : (
          <PaneSection label="Settings">
            {on ? (
              <Settings />
            ) : (
              <p className="text-sm text-muted-foreground">
                Turn {m.name} on to set it up.
              </p>
            )}
          </PaneSection>
        )
      ) : null}
    </div>
  );
}

/**
 * Whether a module is on, in the list's State column. Two candidates for
 * Kaito's look (2026-12-13), replacing the bracketed mono [ ON ]:
 * - "toggle": the switch itself, so a row turns a module on or off in place;
 * - "dot": a dot and the word, as on the grid's cards.
 */
const STATE_MARK: "toggle" | "dot" = "toggle";

function StateMark({ module: m, on }: { module: ModuleManifest; on: boolean }) {
  const setOn = useModulesStore((s) => s.setOn);
  if (STATE_MARK === "dot") {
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
  return (
    <Switch
      checked={on}
      aria-label={`${m.name} ${on ? "on" : "off"}`}
      onClick={(e) => e.stopPropagation()}
      onCheckedChange={async (next) => {
        const ok = await setOn(m.id, next);
        if (!ok) {
          toast.error(`Couldn't turn ${m.name} ${next ? "on" : "off"}. Try again.`);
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
