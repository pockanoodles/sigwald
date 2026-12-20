/**
 * The database tests: the core's rules that only a real database can prove
 * (nothing is deleted, a sync run twice writes nothing, what an off function
 * owns leaves every surface). Postgres runs in this process as PGlite, built
 * from the migrations, so no server and no developer's database is involved.
 * One database, so one worker; each test file starts from empty tables.
 */
const base = require("./jest.config.js");

/** @type {import('jest').Config} */
const config = {
  ...base,
  testMatch: ["<rootDir>/src/__db__/**/*.db.test.ts"],
  setupFiles: ["<rootDir>/src/__db__/setup-env.ts"],
  globalSetup: "<rootDir>/src/__db__/global-setup.mjs",
  globalTeardown: "<rootDir>/src/__db__/global-teardown.mjs",
  maxWorkers: 1,
  testTimeout: 60_000,
};

module.exports = config;
