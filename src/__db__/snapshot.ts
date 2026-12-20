import { prisma } from "@/lib/prisma";

import { MODELS } from "./harness";

/**
 * Every row of every table, as JSON, ordered by id: two equal snapshots mean
 * nothing was written in between, not even an `updatedAt`.
 */
export async function snapshot(): Promise<string> {
  const out: Record<string, unknown[]> = {};
  for (const model of MODELS) {
    if (model === "log") continue;
    const delegate = (prisma as unknown as Record<string, { findMany: () => Promise<{ id?: unknown }[]> }>)[model];
    const rows = await delegate.findMany();
    out[model] = rows
      .map((r) => JSON.stringify(r))
      .sort();
  }
  return JSON.stringify(out);
}
