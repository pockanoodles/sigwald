import fs from "node:fs";

import { URL_FILE } from "./global-setup.mjs";

export default async function globalTeardown() {
  const held = globalThis.__SIGWALD_DB__;
  if (held) {
    await held.server.stop();
    await held.db.close();
  }
  fs.rmSync(URL_FILE, { force: true });
}
