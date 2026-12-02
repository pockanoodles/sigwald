/**
 * Checks a connector module against a real account, without a database: the
 * service's own account check, then the module's real pull through the real
 * egress, printing what Sigwald would make of it. Run it again after changing
 * something at the service and it prints what moved (open, done, gone).
 *
 *   VERIFY_TOKEN=… npm run verify:connector -- github
 *   op run --env-file=.verify.env -- npm run verify:connector -- jira --settings '{"jql":"…"}'
 *
 * Each of the service's connect fields comes from `VERIFY_<KEY>` (VERIFY_TOKEN,
 * VERIFY_SITE, VERIFY_EMAIL). What it held open last time, and the cursor its
 * last pull left, are kept in `.verify/<module>.json` (git-ignored), as the app
 * keeps them: ids, titles and the service's own bookmarks, never a secret.
 *
 * The checklist a connector passes before it's `ready` (src/modules/connect/
 * verified.ts): open work becomes a task; finishing it at the service makes it
 * done; unassigning it makes it gone; a wrong token gives a plain error; and
 * the service's rate limit is respected.
 */
import fs from "node:fs";
import path from "node:path";

import { createHttp } from "@/lib/connectors/egress";
import { NOTHING_LEAVES, policyFor } from "@/lib/connectors/policy";
import { needsAccount } from "@/lib/connectors/types";
import { VERIFIERS } from "@/lib/connectors/verifiers";

import { MODULES, isModuleId } from "@/modules";
import type { PulledItem } from "@/modules/connect/pull";
import { resolveSettings } from "@/modules/connect/settings";
import { SERVER_MODULES } from "@/modules/server";

interface Held {
  externalId: string;
  kind: "task" | "event";
  title: string;
}

interface State {
  at: string;
  open: Held[];
  /** What the last pull left for this one, kept as the app keeps it. */
  cursor?: unknown;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function due(item: PulledItem): string {
  if (item.kind === "event") return item.start.toISOString();
  if (!item.due) return "";
  return "date" in item.due ? item.due.date : item.due.at.toISOString();
}

async function main() {
  const id = process.argv[2];
  if (!id || !isModuleId(id)) {
    fail(
      `Name a connector module: ${MODULES.filter((m) => m.connect)
        .map((m) => m.id)
        .join(", ")}`
    );
  }
  const manifest = MODULES.find((m) => m.id === id)!;
  const spec = manifest.connect;
  const pull = SERVER_MODULES[id].connector?.pull;
  if (!spec || !pull) fail(`${manifest.name} isn't a connector module.`);
  const service = spec.service;

  const secret: Record<string, string> = {};
  let config: Record<string, string> = {};
  if (service && needsAccount(service)) {
    for (const field of service.fields) {
      const value = process.env[`VERIFY_${field.key.toUpperCase()}`];
      if (!value) {
        fail(`Set VERIFY_${field.key.toUpperCase()} (${field.label}).`);
      }
      if (field.kind === "secret") secret[field.key] = value;
      else config[field.key] = value;
    }
    const verify = VERIFIERS[service.id];
    if (!verify) fail(`${service.name} has no account check.`);
    try {
      const checked = await verify({
        http: createHttp(policyFor(service, config)),
        secret,
        config,
      });
      config = { ...config, ...checked.config };
      console.log(`Account: ${checked.label}`);
    } catch (error) {
      fail(
        `The account check refused it: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  const raw = arg("--settings");
  let given: Record<string, unknown> = {};
  try {
    given = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    fail('--settings takes JSON, like \'{"only":["owner/name"]}\'.');
  }
  const settings = resolveSettings(spec.settings, given);

  const statePath = path.join(".verify", `${id}.json`);
  const before: State | null = fs.existsSync(statePath)
    ? (JSON.parse(fs.readFileSync(statePath, "utf8")) as State)
    : null;
  const now = new Date();
  const timeZone =
    process.env.VERIFY_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;

  const http = createHttp(
    service ? policyFor(service, config) : NOTHING_LEAVES
  );

  const started = Date.now();
  const result = await pull({
    http,
    secret,
    config,
    settings,
    now,
    timeZone,
    cursor: before?.cursor ?? null,
    open: before?.open ?? [],
    lastSuccessAt: before ? new Date(before.at) : null,
  });
  const took = ((Date.now() - started) / 1000).toFixed(1);

  const listed = new Set(result.items.map((i) => i.externalId));
  console.log(
    `\n${manifest.name}: ${result.items.length} item(s), ${result.readings?.length ?? 0} reading(s), ${http.count} request(s), ${took}s, ${result.complete ? "complete" : "partial"}\n`
  );
  for (const item of result.items) {
    const was = before?.open.some((o) => o.externalId === item.externalId);
    const change =
      item.state === "open" ? (was ? "still open" : "new") : item.state;
    console.log(
      `  ${change.padEnd(10)} ${item.kind.padEnd(5)} ${due(item).padEnd(24)} ${item.title}  [${item.externalId}]`
    );
  }
  for (const held of before?.open ?? []) {
    if (listed.has(held.externalId)) continue;
    console.log(
      `  ${(result.complete ? "gone" : "unlisted").padEnd(10)} ${held.kind.padEnd(5)} ${"".padEnd(24)} ${held.title}  [${held.externalId}]`
    );
  }
  for (const reading of result.readings ?? []) {
    console.log(
      `  reading    ${reading.label}: ${reading.value} ${reading.unit}`
    );
  }

  const open: Held[] = result.items
    .filter((i) => i.state === "open")
    .map((i) => ({ externalId: i.externalId, kind: i.kind, title: i.title }));
  // Held items a partial answer didn't list are still held, as in the app.
  if (!result.complete) {
    for (const held of before?.open ?? []) {
      if (!listed.has(held.externalId)) open.push(held);
    }
  }
  fs.mkdirSync(".verify", { recursive: true });
  fs.writeFileSync(
    statePath,
    JSON.stringify(
      {
        at: now.toISOString(),
        open,
        cursor: result.cursor ?? null,
      } satisfies State,
      null,
      2
    )
  );
  console.log(
    `\nHeld for next time: ${open.length}. Finish or unassign something at ${service?.name ?? manifest.name}, then run this again.`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
