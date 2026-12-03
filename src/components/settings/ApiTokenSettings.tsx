"use client";

import { useCallback, useEffect, useState } from "react";

import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

import { SCOPES, SCOPE_IDS, type Scope } from "@/lib/auth/scopes";
import { cn } from "@/lib/utils";

import { SettingRow, SettingsSection } from "./SettingsSection";

interface TokenItem {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

const EXPIRY: { days: 30 | 90 | 365 | null; label: string }[] = [
  { days: null, label: "Never" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];

const SMALL_CAPS = "font-mono text-[11px] uppercase tracking-[0.08em]";

function used(item: TokenItem): string {
  return item.lastUsedAt
    ? `Used ${formatDistanceToNow(new Date(item.lastUsedAt), { addSuffix: true })}`
    : "Never used";
}

function expiry(item: TokenItem, now: Date): string | null {
  if (!item.expiresAt) return null;
  const at = new Date(item.expiresAt);
  return at <= now
    ? `Expired ${format(at, "MMM d")}`
    : `Expires ${format(at, "MMM d, yyyy")}`;
}

/**
 * API tokens: what lets a script, an AI tool or ops reach Sigwald as you,
 * with only the scopes ticked. Shown once; revoking one stops it at once.
 */
export function ApiTokenSettings() {
  const [tokens, setTokens] = useState<TokenItem[] | null>(null);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [days, setDays] = useState<30 | 90 | 365 | null>(null);
  const [working, setWorking] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/account/tokens");
      if (!response.ok) throw new Error(String(response.status));
      setTokens(((await response.json()) as { tokens: TokenItem[] }).tokens);
    } catch {
      setTokens([]);
      toast.error("Couldn't load your tokens");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (scope: Scope, on: boolean) =>
    setScopes((current) =>
      on ? [...current, scope] : current.filter((s) => s !== scope)
    );

  const make = async () => {
    setWorking(true);
    try {
      const response = await fetch("/api/account/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, scopes, expiresInDays: days }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        token?: string;
        item?: TokenItem;
        error?: string;
      };
      if (!response.ok || !data.token || !data.item) {
        throw new Error(data.error ?? "Couldn't make the token");
      }
      setMade(data.token);
      setTokens((current) => [data.item!, ...(current ?? [])]);
      setName("");
      setScopes([]);
      setDays(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't make the token"
      );
    } finally {
      setWorking(false);
    }
  };

  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy: select it and copy by hand");
    }
  };

  const revoke = async (id: string) => {
    setWorking(true);
    try {
      const response = await fetch(`/api/account/tokens/${id}`, {
        method: "DELETE",
      });
      if (!response.ok && response.status !== 404) {
        throw new Error("Couldn't revoke the token");
      }
      setTokens((current) => (current ?? []).filter((t) => t.id !== id));
      setConfirming(null);
      toast.success("Revoked. It stops working now.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't revoke the token"
      );
    } finally {
      setWorking(false);
    }
  };

  const now = new Date();

  return (
    <SettingsSection
      title="API tokens"
      description="A token lets a script, an AI tool or ops reach Sigwald as you, with only what you tick. You see it once: Sigwald keeps a fingerprint of it, never the token. Revoke one and it stops working at once. Nothing a token reaches can make another token."
    >
      <SettingRow
        label="Make a token"
        description="Name it after where it will live, and give it only what that place needs."
      >
        {made ? (
          <div className="space-y-3" role="status">
            <p className="text-[13px] text-foreground">
              Copy it now: it won&apos;t be shown again.
            </p>
            <Input
              readOnly
              value={made}
              onFocus={(e) => e.currentTarget.select()}
              className="font-mono text-xs"
              aria-label="Your new token"
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => void copy()}
                className={SMALL_CAPS}
              >
                Copy
              </Button>
              <Button
                variant="quiet"
                onClick={() => setMade(null)}
                className={SMALL_CAPS}
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ops on the Mac"
              maxLength={80}
              aria-label="Token name"
            />
            <fieldset className="space-y-2">
              <legend className="er-label mb-2">What it may do</legend>
              {SCOPE_IDS.map((scope) => (
                <label
                  key={scope}
                  className="flex cursor-pointer items-start gap-3 py-0.5"
                >
                  <Checkbox
                    checked={scopes.includes(scope)}
                    onCheckedChange={(on) => toggle(scope, on === true)}
                    className="mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-foreground">
                      {scope}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">
                      {SCOPES[scope]}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="space-y-2">
              <p className="er-label">Expires</p>
              <div className="flex flex-wrap gap-1">
                {EXPIRY.map((e) => (
                  <button
                    key={e.label}
                    type="button"
                    onClick={() => setDays(e.days)}
                    aria-pressed={days === e.days}
                    className={cn(
                      "h-8 border border-border px-3 font-mono text-xs uppercase tracking-wide transition-colors duration-150",
                      days === e.days
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {e.label}
                  </button>
                ))}
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => void make()}
              disabled={working || !name.trim() || scopes.length === 0}
              className={SMALL_CAPS}
            >
              {working ? "Making…" : "Make token"}
            </Button>
          </div>
        )}
      </SettingRow>

      <SettingRow
        label="Your tokens"
        description="When each was last used shows what's still in play."
      >
        {tokens === null ? (
          <p className="text-[13px] text-muted-foreground">Loading…</p>
        ) : tokens.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">None yet.</p>
        ) : (
          <ul className="border-t border-border">
            {tokens.map((item) => {
              const ends = expiry(item, now);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-3 border-b border-border py-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm text-foreground">{item.name}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {item.prefix}… · {item.scopes.join(" ")}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {used(item)}
                      {ends ? ` · ${ends}` : ""}
                    </p>
                  </div>
                  {confirming === item.id ? (
                    <div className="flex flex-none items-center gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void revoke(item.id)}
                        disabled={working}
                        className={SMALL_CAPS}
                      >
                        Revoke it
                      </Button>
                      <Button
                        size="sm"
                        variant="quiet"
                        onClick={() => setConfirming(null)}
                        disabled={working}
                        className={SMALL_CAPS}
                      >
                        Keep
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirming(item.id)}
                      disabled={working}
                      className={cn("flex-none", SMALL_CAPS)}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SettingRow>
    </SettingsSection>
  );
}
