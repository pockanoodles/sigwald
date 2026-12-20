/**
 * A gate for unit tests that mock `@/lib/prisma`: every module on, every
 * function live, and the mocked client as `gate.db`, so a route reads its
 * mocks as before. What the real gate hides is proven against a database in
 * src/__db__/; these tests check the rest of a route.
 *
 *   jest.mock("@/modules/gate", () =>
 *     jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
 *   );
 */
import type { Db } from "@/lib/prisma";

import { MODULES, resolveModuleStates } from "@/modules";
import { liveFunctionsOf } from "@/modules/functions";
import type { Gate } from "@/modules/gate";

/** Everyone's modules on, in catalog order. */
function allOn() {
  return resolveModuleStates(
    MODULES.map((m, position) => ({ moduleId: m.id, enabled: true, position }))
  );
}

/** A gate with everything live that reads through `db`. */
export function openGate(userId: string, db: unknown): Gate {
  const states = allOn();
  const live = liveFunctionsOf(states);
  return {
    userId,
    states,
    live,
    isLive: (id) => live.has(id),
    db: db as Db,
  };
}

/** A stand-in for `@/modules/gate` whose gates read the mocked `@/lib/prisma`. */
export function mockGateModule() {
  const db = () => jest.requireMock("@/lib/prisma").prisma;
  return {
    loadGate: jest.fn(async (userId: string) => openGate(userId, db())),
    gateOf: jest.fn((userId: string) => openGate(userId, db())),
    usersWithLive: jest.fn(async () => []),
  };
}
