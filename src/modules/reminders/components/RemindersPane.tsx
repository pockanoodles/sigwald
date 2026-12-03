"use client";

import { useCallback, useEffect, useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { cn } from "@/lib/utils";

import type { ReminderSettingsView } from "../types";

type Channel = ReminderSettingsView["channel"];

const CHANNELS: {
  id: Channel;
  name: string;
  placeholder: string;
  how: string;
}[] = [
  {
    id: "ntfy",
    name: "ntfy",
    placeholder: "https://ntfy.sh/a-topic-only-you-know",
    how: "Install the ntfy app, subscribe to a topic name nobody would guess, and paste its address here. Anyone who knows the topic can read it, so make it long, or use your own ntfy server with an access token.",
  },
  {
    id: "discord",
    name: "Discord",
    placeholder: "https://discord.com/api/webhooks/…",
    how: "In a server only you're in: Server settings, Integrations, Webhooks, New webhook, Copy webhook URL. Reminders never mention anyone.",
  },
];

/** "07:30" for an <input type="time">, or "" for none. */
const asTime = (v: string | null) => v ?? "";
const fromTime = (v: string) => (v ? v.slice(0, 5) : null);

/**
 * Where reminders go and when: a morning note naming the one task to start,
 * and a heads-up before a real deadline. Never anything about late work, and
 * nothing in quiet hours.
 */
export function RemindersPane() {
  const [saved, setSaved] = useState<ReminderSettingsView | null>(null);
  const [form, setForm] = useState<ReminderSettingsView | null>(null);
  const [target, setTarget] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/sigwald/reminders");
    if (!res.ok) return;
    const body = (await res.json()) as ReminderSettingsView;
    setSaved(body);
    setForm(body);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!form || !saved) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }

  const channel = CHANNELS.find((c) => c.id === form.channel) ?? CHANNELS[0];
  const switching = form.channel !== saved.channel;
  const set = (change: Partial<ReminderSettingsView>) =>
    setForm({ ...form, ...change });

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/sigwald/reminders", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: form.channel,
          ...(target.trim() ? { target: target.trim() } : {}),
          ...(form.channel === "ntfy" && token.trim()
            ? { token: token.trim() }
            : {}),
          morningAt: form.morningAt,
          headsUpHours: form.headsUpHours,
          quietStart: form.quietStart,
          quietEnd: form.quietEnd,
          dailyMax: form.dailyMax,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        toast.error((body as { error?: string }).error ?? "Couldn't save");
        return;
      }
      setSaved(body as ReminderSettingsView);
      setForm(body as ReminderSettingsView);
      setTarget("");
      setToken("");
      toast.success("Saved");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/sigwald/reminders/test", {
        method: "POST",
      });
      const body = (await res.json()) as { error?: string };
      if (res.ok) toast.success("Sent. It should be on your phone now.");
      else toast.error(body.error ?? "It didn't go through");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const forget = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/sigwald/reminders", { method: "DELETE" });
      if (res.ok) {
        const body = (await res.json()) as ReminderSettingsView;
        setSaved(body);
        setForm(body);
        setTarget("");
        setToken("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3 border-t border-border pt-4">
        <h3 className="er-label">Where they go</h3>
        <div className="flex gap-1">
          {CHANNELS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => set({ channel: c.id })}
              className={cn(
                "h-8 border border-border px-3 font-mono text-xs uppercase tracking-wide transition-colors duration-150",
                form.channel === c.id
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {channel.how}
        </p>
        <Input
          type="password"
          autoComplete="off"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder={
            saved.targetHint && !switching
              ? `Saved: ${saved.targetHint} (paste a new one to replace it)`
              : channel.placeholder
          }
          className="font-mono text-xs"
          aria-label={`${channel.name} address`}
        />
        {form.channel === "ntfy" ? (
          <Input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={
              saved.hasToken
                ? "Access token saved (paste a new one to replace it)"
                : "Access token, only for a protected topic"
            }
            className="font-mono text-xs"
            aria-label="ntfy access token"
          />
        ) : null}
        {saved.lastError ? (
          <p className="text-[13px] text-muted-foreground">
            Last try didn&apos;t go through: {saved.lastError}
          </p>
        ) : saved.lastSentAt ? (
          <p className="text-[13px] text-muted-foreground">
            Last sent {new Date(saved.lastSentAt).toLocaleString()}.
          </p>
        ) : null}
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <h3 className="er-label">When</h3>
        <Row
          label="Morning note"
          hint="The one task to start, and how many more are due today."
        >
          <Input
            type="time"
            value={asTime(form.morningAt)}
            onChange={(e) => set({ morningAt: fromTime(e.target.value) })}
            className="w-32"
            aria-label="Morning note time"
          />
        </Row>
        <Row
          label="Heads-up"
          hint="Hours before a deadline with a time. 0 for none."
        >
          <Input
            type="number"
            min={0}
            max={24}
            value={form.headsUpHours}
            onChange={(e) => set({ headsUpHours: Number(e.target.value) || 0 })}
            className="w-20"
            aria-label="Heads-up hours"
          />
        </Row>
        <Row label="Quiet hours" hint="Nothing is sent in between.">
          <div className="flex items-center gap-2">
            <Input
              type="time"
              value={asTime(form.quietStart)}
              onChange={(e) => set({ quietStart: fromTime(e.target.value) })}
              className="w-32"
              aria-label="Quiet from"
            />
            <span className="text-muted-foreground">to</span>
            <Input
              type="time"
              value={asTime(form.quietEnd)}
              onChange={(e) => set({ quietEnd: fromTime(e.target.value) })}
              className="w-32"
              aria-label="Quiet until"
            />
          </div>
        </Row>
        <Row label="At most" hint="Reminders in one day.">
          <Input
            type="number"
            min={1}
            max={50}
            value={form.dailyMax}
            onChange={(e) =>
              set({ dailyMax: Math.max(1, Number(e.target.value) || 1) })
            }
            className="w-20"
            aria-label="Most reminders a day"
          />
        </Row>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          Save
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !saved.targetHint}
          onClick={() => void test()}
        >
          Send a test
        </Button>
        {saved.targetHint ? (
          <Button variant="quiet" disabled={busy} onClick={() => void forget()}>
            Stop sending
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <p className="text-sm text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}
