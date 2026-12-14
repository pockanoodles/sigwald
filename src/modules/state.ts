/**
 * Which modules a person has on, read from `UserModule` (server only: this
 * imports Prisma, so nothing the browser loads may import it). The gate
 * (src/modules/gate.ts) is built on it, and the core asks the gate.
 */
import { type Db, type DbTransaction, prisma } from "@/lib/prisma";

import { isModuleOrder, moduleById, resolveModuleStates } from "@/modules";
import type { ModuleId, ModuleState } from "@/modules/types";

/**
 * Each module as this person has it. Pass the transaction a caller is inside
 * (`db`): on the desktop's single connection, a read on the global client
 * would wait on that transaction forever.
 */
export async function loadModuleStates(
  userId: string,
  db: Pick<Db, "userModule"> | Pick<DbTransaction, "userModule"> = prisma
): Promise<ModuleState[]> {
  const rows = await db.userModule.findMany({
    where: { userId },
    select: { moduleId: true, enabled: true, position: true, nickname: true },
  });
  return resolveModuleStates(rows);
}

/**
 * Turns a module on or off or renames it for this person (`nickname`: a
 * string sets it, null clears it, absent keeps it). A module keeps its place
 * either way: the modules page shows where it sits before it's on. Turning
 * one off never deletes anything it stored.
 */
export async function updateModule(
  userId: string,
  id: ModuleId,
  change: { on?: boolean; nickname?: string | null }
): Promise<ModuleState[]> {
  const states = await loadModuleStates(userId);
  const current = states.find((s) => s.id === id);
  const position = current?.position ?? 0;
  const enabled = change.on ?? current?.on ?? moduleById(id).defaultOn;
  const nickname =
    change.nickname !== undefined
      ? change.nickname
      : (current?.nickname ?? null);

  // The update names only what this change touches: a rename and a switch
  // sent together each read the same old row, and writing the unchanged
  // fields back would let the later one undo the other.
  await prisma.userModule.upsert({
    where: { userId_moduleId: { userId, moduleId: id } },
    create: { userId, moduleId: id, enabled, position, nickname },
    update: {
      ...(change.on !== undefined ? { enabled } : {}),
      ...(change.nickname !== undefined ? { nickname } : {}),
    },
  });
  return loadModuleStates(userId);
}

/**
 * Puts every module in this order, first to last, in one transaction, so a
 * failed write never leaves the order half-moved. A module without a row of
 * its own gets one at its default on or off.
 */
export async function setModuleOrder(
  userId: string,
  ids: readonly ModuleId[]
): Promise<ModuleState[]> {
  if (!isModuleOrder(ids)) throw new Error("Not an order of every module");
  const states = await loadModuleStates(userId);
  await prisma.$transaction(
    ids.map((id, position) => {
      const current = states.find((s) => s.id === id);
      return prisma.userModule.upsert({
        where: { userId_moduleId: { userId, moduleId: id } },
        create: {
          userId,
          moduleId: id,
          enabled: current?.on ?? moduleById(id).defaultOn,
          position,
          nickname: current?.nickname ?? null,
        },
        update: { position },
      });
    })
  );
  return loadModuleStates(userId);
}
