/**
 * Points Prisma at the test database global-setup started, and stubs the
 * logger, which writes through Prisma into a Log table these tests don't own.
 */
import fs from "node:fs";
import path from "node:path";

process.env.DATABASE_URL = fs
  .readFileSync(path.resolve(__dirname, "../../node_modules/.cache/sigwald-db-tests.url"), "utf8")
  .trim();
process.env.SIGWALD_SECRET_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.TZ ??= "America/New_York";

jest.mock("@/lib/logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
