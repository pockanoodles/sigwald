import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SigwaldError, connect, dueOf } from "../client.ts";
import { TOKEN, fakeFetch } from "./fake.ts";

const row = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  title: "Send Mara the deck",
  dueDate: "2026-12-05T04:59:00.000Z",
  source: "INBOX",
  externalUrl: "https://crm.example.com/1",
  duration: 30,
  status: "todo",
  userId: "u1",
  syncHash: "ignored",
  ...over,
});

describe("connect", () => {
  it("sends the token only over https, or plain http to this machine", () => {
    assert.throws(
      () => connect({ url: "http://sigwald.example.com", token: TOKEN }),
      /https/
    );
    connect({ url: "http://localhost:3939", token: TOKEN });
    connect({ url: "https://sigwald.example.com", token: TOKEN });
  });

  it("wants an API token, not a password or a session", () => {
    assert.throws(
      () => connect({ url: "https://s.example.com", token: "hunter2" }),
      /API token/
    );
  });
});

describe("the calls", () => {
  it("asks for the next task with the token, and hands back what matters", async () => {
    const { fetch, calls } = fakeFetch([
      { json: { ranked: [row(), row({ id: "t2", title: "Then this" })] } },
    ]);
    const next = await connect({
      url: "https://s.example.com/",
      token: TOKEN,
      fetch,
    }).next();
    assert.equal(calls[0].url, "https://s.example.com/api/sigwald/focus/queue");
    assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
    assert.deepEqual(next.top, {
      id: "t1",
      title: "Send Mara the deck",
      due: "2026-12-05T04:59:00.000Z",
      source: "INBOX",
      url: "https://crm.example.com/1",
      minutes: 30,
      status: "todo",
    });
    assert.equal(next.then[0].title, "Then this");
  });

  it("finds open tasks as Today lists them, by title, with their effective due", async () => {
    const { fetch, calls } = fakeFetch([
      {
        json: {
          inventory: [
            row({ sigwald: { dueAt: "2026-12-06T04:59:59.999Z" } }),
            row({
              id: "t8",
              title: "Other deck",
              closedAt: "2026-12-01T00:00:00Z",
            }),
            row({
              id: "t9",
              title: "Old deck",
              droppedAt: "2026-12-01T00:00:00Z",
            }),
            row({ id: "t3", title: "Unrelated" }),
          ],
        },
      },
    ]);
    const tasks = await connect({
      url: "https://s.example.com",
      token: TOKEN,
      fetch,
    }).tasks("DECK");
    assert.equal(new URL(calls[0].url).pathname, "/api/sigwald/focus/queue");
    assert.deepEqual(
      tasks.map((t) => [t.id, t.due]),
      [["t1", "2026-12-06T04:59:59.999Z"]]
    );
  });

  it("adds a task with only the fields it means to set", async () => {
    const { fetch, calls } = fakeFetch([{ json: row() }]);
    await connect({ url: "https://s.example.com", token: TOKEN, fetch }).add({
      title: "  Send Mara the deck ",
      due: "2026-12-05T10:00:00-05:00",
      minutes: 30,
      priority: "high",
      note: "the Q4 one",
    });
    assert.deepEqual(calls[0].body, {
      title: "Send Mara the deck",
      status: "todo",
      dueDate: "2026-12-05T15:00:00.000Z",
      duration: 30,
      priority: "high",
      description: "the Q4 one",
    });
  });

  it("finishes and drops through Focus, as the app does", async () => {
    const { fetch, calls } = fakeFetch([{ json: {} }, { json: {} }]);
    const s = connect({ url: "https://s.example.com", token: TOKEN, fetch });
    await s.done("t1");
    await s.drop("t2");
    assert.deepEqual(
      calls.map((c) => [
        c.method,
        new URL(c.url).pathname,
        (c.body as { action: string }).action,
      ]),
      [
        ["POST", "/api/sigwald/focus/interact", "COMPLETED"],
        ["POST", "/api/sigwald/focus/interact", "DROPPED"],
      ]
    );
  });

  it("sends to the Inbox with a revision when given one", async () => {
    const { fetch, calls } = fakeFetch([
      { json: { received: 1, created: 1, revision: 4 } },
    ]);
    const sent = await connect({
      url: "https://s.example.com",
      token: TOKEN,
      fetch,
    }).send([{ id: "a", title: "A" }], 4);
    assert.deepEqual(calls[0].body, {
      items: [{ id: "a", title: "A" }],
      revision: 4,
    });
    assert.equal(sent.created, 1);
  });

  it("says why Sigwald refused, with the scope it wanted", async () => {
    const { fetch } = fakeFetch([
      {
        status: 403,
        json: {
          error: "missing_scope",
          message: "This token wasn't given tasks:write.",
          scope: "tasks:write",
        },
      },
    ]);
    await assert.rejects(
      connect({ url: "https://s.example.com", token: TOKEN, fetch }).done("t1"),
      (error: unknown) =>
        error instanceof SigwaldError &&
        error.status === 403 &&
        error.code === "missing_scope" &&
        error.scope === "tasks:write" &&
        /tasks:write/.test(error.message)
    );
  });
});

describe("dueOf", () => {
  it("takes a day as the end of that day here, and a time as given", () => {
    const end = new Date(dueOf("2026-12-05"));
    assert.deepEqual(
      [end.getFullYear(), end.getMonth(), end.getDate(), end.getHours()],
      [2026, 11, 5, 23]
    );
    assert.equal(dueOf("2026-12-05T10:00:00Z"), "2026-12-05T10:00:00.000Z");
  });

  it("refuses a day that doesn't exist and a time without its offset", () => {
    assert.throws(() => dueOf("2026-02-31"), /real day/);
    assert.throws(() => dueOf("2026-12-05T10:00"), /offset/);
    assert.throws(() => dueOf("next friday"), /day/);
  });
});
