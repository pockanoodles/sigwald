import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { newTask, parse, run } from "../cli.ts";
import { connect } from "../client.ts";
import { TOKEN, fakeFetch } from "./fake.ts";

describe("parse", () => {
  it("splits a command, its words and its flags", () => {
    assert.deepEqual(
      parse([
        "add",
        "Send",
        "the",
        "deck",
        "--due",
        "2026-12-05",
        "--minutes=30",
        "--json",
      ]),
      {
        command: "add",
        args: ["Send", "the", "deck"],
        flags: { due: "2026-12-05", minutes: "30" },
        json: true,
      }
    );
  });

  it("keeps everything after the first = in an inline value", () => {
    assert.equal(
      parse(["add", "x", "--note=https://example.com/?id=123&a=b"]).flags.note,
      "https://example.com/?id=123&a=b"
    );
  });

  it("refuses a flag it doesn't know, or one missing its value", () => {
    assert.throws(
      () => parse(["add", "x", "--force"]),
      /Unknown option --force/
    );
    assert.throws(() => parse(["add", "x", "--due"]), /needs a value/);
  });
});

describe("newTask", () => {
  it("checks what it can before asking Sigwald", () => {
    assert.throws(() => newTask(parse(["add"])), /Name it/);
    assert.throws(
      () => newTask(parse(["add", "x", "--minutes", "0"])),
      /1 to 1440/
    );
    assert.throws(
      () => newTask(parse(["add", "x", "--priority", "urgent"])),
      /high, medium or low/
    );
    assert.deepEqual(
      newTask(parse(["add", "Call", "Mom", "--priority", "low"])),
      {
        title: "Call Mom",
        priority: "low",
      }
    );
  });
});

describe("run", () => {
  it("prints the next task, or a clear plate", async () => {
    const { fetch } = fakeFetch([
      {
        json: {
          ranked: [{ id: "t1", title: "Send Mara the deck", status: "todo" }],
        },
      },
      { json: { ranked: [] } },
    ]);
    const s = connect({ url: "https://s.example.com", token: TOKEN, fetch });
    const out: string[] = [];
    await run(parse(["next"]), s, (t) => out.push(t));
    await run(parse(["next"]), s, (t) => out.push(t));
    assert.match(out[0], /Send Mara the deck\n {2}t1/);
    assert.equal(out[1], "Nothing is open. A clear plate.");
  });

  it("prints what Sigwald answered with --json", async () => {
    const { fetch } = fakeFetch([{ json: {} }]);
    const s = connect({ url: "https://s.example.com", token: TOKEN, fetch });
    const out: string[] = [];
    await run(parse(["drop", "t1", "--json"]), s, (t) => out.push(t));
    assert.deepEqual(JSON.parse(out[0]), { ok: true });
  });

  it("asks which one before finishing nothing", async () => {
    const { fetch, calls } = fakeFetch([]);
    const s = connect({ url: "https://s.example.com", token: TOKEN, fetch });
    await assert.rejects(
      run(parse(["done"]), s, () => {}),
      /Which one/
    );
    assert.equal(calls.length, 0);
  });
});
