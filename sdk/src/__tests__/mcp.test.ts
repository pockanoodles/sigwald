import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { connect } from "../client.ts";
import { serve } from "../mcp.ts";
import { TOKEN, fakeFetch } from "./fake.ts";

async function session(answers: Parameters<typeof fakeFetch>[0]) {
  const { fetch, calls } = fakeFetch(answers);
  const server = serve(
    connect({ url: "https://s.example.com", token: TOKEN, fetch })
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  return { client, calls };
}

const textOf = (result: unknown) =>
  (result as { content: { text: string }[] }).content
    .map((c) => c.text)
    .join("\n");

describe("the MCP server", () => {
  it("offers its tools, marking which only read", async () => {
    const { client } = await session([]);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "add_task",
      "complete_task",
      "drop_task",
      "find_tasks",
      "next_task",
      "send_to_inbox",
    ]);
    const readOnly = tools
      .filter((t) => t.annotations?.readOnlyHint)
      .map((t) => t.name);
    assert.deepEqual(readOnly.sort(), ["find_tasks", "next_task"]);
    assert.equal(
      tools.find((t) => t.name === "drop_task")?.annotations?.destructiveHint,
      true
    );
  });

  it("answers what to do next with the one task first", async () => {
    const { client } = await session([
      {
        json: {
          ranked: [
            {
              id: "t1",
              title: "Send Mara the deck",
              status: "todo",
              source: "INBOX",
            },
            { id: "t2", title: "Then this", status: "todo" },
          ],
        },
      },
    ]);
    const text = textOf(
      await client.callTool({ name: "next_task", arguments: {} })
    );
    assert.match(text, /^Next: Send Mara the deck · from INBOX {2}\[id t1\]/);
    assert.match(text, /After that:\n- Then this/);
  });

  it("turns a missing scope into what to do about it", async () => {
    const { client } = await session([
      {
        status: 403,
        json: {
          error: "missing_scope",
          message: "This token wasn't given tasks:write.",
          scope: "tasks:write",
        },
      },
    ]);
    const result = await client.callTool({
      name: "drop_task",
      arguments: { id: "t1" },
    });
    assert.equal(result.isError, true);
    assert.match(
      textOf(result),
      /make one that has it in Sigwald, Settings, API tokens/
    );
  });

  it("passes busy: false through, so a free event stays free", async () => {
    const { client, calls } = await session([
      { json: { received: 1, created: 1 } },
    ]);
    await client.callTool({
      name: "send_to_inbox",
      arguments: {
        items: [
          {
            id: "e1",
            title: "Gym",
            start: "2026-12-05T18:00:00-05:00",
            busy: false,
          },
        ],
      },
    });
    assert.equal(
      (calls[0].body as { items: { busy?: boolean }[] }).items[0].busy,
      false
    );
  });

  it("refuses arguments that don't fit before asking Sigwald", async () => {
    const { client, calls } = await session([]);
    const result = await client.callTool({
      name: "add_task",
      arguments: { title: "x", priority: "whenever" },
    });
    assert.equal(result.isError, true);
    assert.equal(calls.length, 0);
  });
});
