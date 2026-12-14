/**
 * Starts an empty Postgres (PGlite, in memory) behind the wire protocol and
 * applies every migration, the way `npm run dev:local` does. The socket lives
 * in this process, so jest's workers reach it over TCP; its address goes to
 * them through a file, since a worker can't see this process's globals.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const root = path.resolve(import.meta.dirname, "../..");
export const URL_FILE = path.join(root, "node_modules/.cache/sigwald-db-tests.url");

function run(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: root,
      env: { ...process.env, ...env, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
      stdio: ["ignore", "ignore", "inherit"],
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${path.basename(script)} ${args.join(" ")} exited ${code}`))
    );
  });
}

export default async function globalSetup() {
  const db = await PGlite.create();
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 2 });
  await server.start();
  const origin = `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  // Awaited, never run synchronously: a blocked event loop can't answer the socket.
  await run(path.join(root, "node_modules/prisma/build/index.js"), ["migrate", "deploy"], {
    DATABASE_URL: origin,
  });
  fs.mkdirSync(path.dirname(URL_FILE), { recursive: true });
  // One connection with unnamed statements, as the desktop runtime uses PGlite.
  fs.writeFileSync(URL_FILE, `${origin}&connection_limit=1&pgbouncer=true`);
  globalThis.__SIGWALD_DB__ = { db, server };
}
