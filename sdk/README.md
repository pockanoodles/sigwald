# sigwald

Your [Sigwald](https://kaitosoeno.com/sigwald) from a script, a terminal or an AI tool, over a scoped API token. Make the token in Sigwald under Settings, API tokens, and give it only what this place needs.

```sh
export SIGWALD_URL=https://your-sigwald
export SIGWALD_TOKEN=sgw_...

sigwald next                       # the one task to do now
sigwald tasks deck                 # open tasks with "deck" in the title, with ids
sigwald add "Send Mara the deck" --due 2026-12-05 --minutes 30 --priority high
sigwald done <id>
sigwald drop <id>                  # it leaves your lists; Sigwald can put it back
sigwald inbox items.json           # { "items": [...], "revision": 3 } to the Inbox
```

## For an AI tool

`sigwald mcp` serves MCP over stdio. Its tools are `next_task` and `find_tasks` (they only read), plus `add_task`, `complete_task`, `drop_task` and `send_to_inbox`. Each is told to act only on what you say.

```sh
claude mcp add sigwald -e SIGWALD_URL=https://your-sigwald -e SIGWALD_TOKEN=sgw_... -- node /path/to/sdk/dist/cli.js mcp
```

What it can do is what the token's scopes allow:

| Scope | What it opens |
|---|---|
| `tasks:read` | `next`, `tasks` |
| `tasks:write` | `add`, `done`, `drop` |
| `inbox:write` | `inbox` (turn on the Inbox module first) |

## In code

```ts
import { connect } from "sigwald";

const sigwald = connect({ url: "https://your-sigwald", token: process.env.SIGWALD_TOKEN! });
const { top } = await sigwald.next();
```

A refusal throws `SigwaldError` with Sigwald's reason in `code` (`missing_scope`, `token_revoked`, `stale_revision`, …) and, for a missing scope, the scope it wanted in `scope`.

The token is only ever sent to the address you give, over https (or plain http to this machine).
