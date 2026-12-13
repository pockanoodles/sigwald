"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import { MODULES, isModuleId, labelOf, shortNameOf } from "@/modules";
import { CLIENT_MODULES } from "@/modules/client";
import { NICKNAME_MAX } from "@/modules/names";
import type { ModuleId, ModuleManifest } from "@/modules/types";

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
      modules={MODULES}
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
          {m.summary}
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
