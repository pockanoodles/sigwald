import { fakeServiceHttp } from "@/lib/connectors/__tests__/fake-http";
import { verifyGithub } from "@/lib/connectors/github/client";
import { GITHUB } from "@/lib/connectors/github/service";

import { type PullContext, impactFromLabels } from "@/modules/connect/pull";
import { resolveSettings } from "@/modules/connect/settings";
import github from "@/modules/github/manifest";
import { pullGithub } from "@/modules/github/pull";

const now = new Date("2026-11-11T15:00:00.000Z");
const SEARCH = "https://api.github.com/search/issues";

const issue = (
  repo: string,
  number: number,
  over: Record<string, unknown> = {}
) => ({
  number,
  title: `Thing ${number}`,
  html_url: `https://github.com/${repo}/issues/${number}`,
  repository_url: `https://api.github.com/repos/${repo}`,
  state: "open",
  body: "Body",
  labels: [],
  milestone: null,
  user: { login: "someone" },
  comments: 2,
  updated_at: "2026-11-11T12:00:00Z",
  closed_at: null,
  ...over,
});

const page = (items: unknown[]) => ({
  total_count: items.length,
  incomplete_results: false,
  items,
});

const ctx = (
  http: PullContext["http"],
  over: Partial<PullContext> = {}
): PullContext => ({
  http,
  secret: { token: "ghp_abcdefghijklmnopqrstuvwxyz0123456789" },
  config: { login: "me" },
  settings: resolveSettings(github.connect!.settings, {}),
  now,
  timeZone: "America/New_York",
  cursor: null,
  open: [],
  lastSuccessAt: null,
  ...over,
});

const query = (url: string) => new URL(url).searchParams.get("q");

describe("verifyGithub", () => {
  it("names the account by its login", async () => {
    const { http, calls } = fakeServiceHttp(GITHUB, [
      { url: "https://api.github.com/user", json: { login: "octocat" } },
    ]);
    await expect(
      verifyGithub({ http, secret: { token: "ghp_x" }, config: {} })
    ).resolves.toEqual({
      label: "@octocat",
      config: { login: "octocat" },
    });
    expect(calls[0].headers.Authorization).toBe("Bearer ghp_x");
  });
});

describe("pullGithub", () => {
  it("makes review and issue tasks, keyed by repo and number, claimable by repo", async () => {
    const pr = issue("Acme/Web", 7, {
      html_url: "https://github.com/Acme/Web/pull/7",
      pull_request: { merged_at: null },
      labels: [{ name: "P1" }],
      milestone: { title: "v2", due_on: "2026-11-20T08:00:00Z" },
    });
    const { http, calls } = fakeServiceHttp(GITHUB, [
      { url: /user-review-requested/, json: page([pr]) },
      {
        url: /assignee%3A%40me/,
        json: page([issue("acme/api", 3), { ...pr, title: "dup" }]),
      },
      { url: /status%3Afailure/, json: page([]) },
    ]);
    const result = await pullGithub(ctx(http));

    expect(calls.map((c) => query(c.url))).toEqual([
      "is:open is:pr user-review-requested:@me archived:false",
      "is:open is:issue assignee:@me archived:false",
      "is:open is:pr author:@me status:failure archived:false",
    ]);
    expect(calls.every((c) => c.url.startsWith(SEARCH))).toBe(true);
    expect(result.complete).toBe(true);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      externalId: "acme/web#7",
      title: "Review: Thing 7",
      state: "open",
      impact: 0.7,
      due: { date: "2026-11-20" },
      group: { key: "repo:acme/web", label: "web" },
      claims: ["owner:acme"],
    });
    expect(result.items[1]).toMatchObject({
      externalId: "acme/api#3",
      title: "Thing 3",
      impact: null,
    });
  });

  it("finishes what it holds once it's closed or reviewed, keeping its title", async () => {
    const { http, calls } = fakeServiceHttp(GITHUB, [
      { url: /user-review-requested/, json: page([]) },
      {
        url: /is%3Aclosed\+assignee/,
        json: page([
          issue("acme/api", 3, {
            state: "closed",
            closed_at: "2026-11-11T10:00:00Z",
          }),
        ]),
      },
      {
        url: /reviewed-by/,
        json: page([
          issue("acme/web", 7, {
            updated_at: "2026-11-11T11:00:00Z",
            pull_request: {},
          }),
        ]),
      },
      { url: /author%3A%40me\+closed/, json: page([]) },
      { url: /assignee%3A%40me\+archived/, json: page([]) },
      { url: /status%3Afailure/, json: page([]) },
    ]);
    const result = await pullGithub(
      ctx(http, {
        open: [
          { externalId: "acme/api#3", kind: "task", title: "Thing 3" },
          { externalId: "acme/web#7", kind: "task", title: "Review: Thing 7" },
          { externalId: "acme/web#9", kind: "task", title: "Gone" },
        ],
        lastSuccessAt: new Date("2026-11-11T14:45:00.000Z"),
      })
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        externalId: "acme/api#3",
        title: "Thing 3",
        state: "done",
        doneAt: new Date("2026-11-11T10:00:00Z"),
      }),
      expect.objectContaining({
        externalId: "acme/web#7",
        title: "Review: Thing 7",
        state: "done",
        doneAt: new Date("2026-11-11T11:00:00Z"),
      }),
    ]);
    // Asked from the day before the last pull, in the person's zone.
    expect(calls.map((c) => query(c.url))).toContain(
      "is:closed assignee:@me closed:>=2026-11-10 archived:false"
    );
    expect(result.complete).toBe(true);
  });

  it("keeps to the repos it's told to, and says when GitHub's answer was partial", async () => {
    const { http } = fakeServiceHttp(GITHUB, [
      {
        url: /user-review-requested/,
        json: {
          total_count: 500,
          incomplete_results: false,
          items: [issue("a/one", 1)],
        },
      },
      {
        url: /assignee/,
        json: {
          ...page([issue("b/two", 2), issue("a/one", 5)]),
          incomplete_results: true,
        },
      },
      { url: /status%3Afailure/, json: page([]) },
    ]);
    const result = await pullGithub(
      ctx(http, {
        settings: resolveSettings(github.connect!.settings, {
          only: ["A/One"],
        }),
      })
    );
    expect(result.items.map((i) => i.externalId)).toEqual([
      "a/one#1",
      "a/one#5",
    ]);
    expect(result.complete).toBe(false);
  });
});

describe("failing checks", () => {
  const mine = (number: number, over: Record<string, unknown> = {}) =>
    issue("acme/web", number, {
      html_url: `https://github.com/acme/web/pull/${number}`,
      pull_request: { merged_at: null },
      ...over,
    });
  const quiet = [
    { url: /user-review-requested/, json: page([]) },
    { url: /assignee%3A%40me\+archived/, json: page([]) },
  ];

  it("makes its own task beside a review of the same pull request", async () => {
    const { http } = fakeServiceHttp(GITHUB, [
      { url: /user-review-requested/, json: page([mine(4)]) },
      { url: /assignee%3A%40me\+archived/, json: page([]) },
      { url: /status%3Afailure/, json: page([mine(4)]) },
    ]);
    const result = await pullGithub(ctx(http));
    expect(result.items.map((i) => [i.externalId, i.title])).toEqual([
      ["acme/web#4", "Review: Thing 4"],
      ["acme/web#4:checks", "Fix checks: Thing 4"],
    ]);
    expect(result.items[1]).toMatchObject({ impact: 0.6, state: "open" });
  });

  it("stays open while checks run again, and finishes once they pass", async () => {
    const { http, calls } = fakeServiceHttp(GITHUB, [
      ...quiet,
      { url: /status%3Afailure/, json: page([]) },
      { url: /status%3Apending/, json: page([mine(4)]) },
      {
        url: /status%3Asuccess/,
        json: page([mine(5, { updated_at: "2026-11-11T14:50:00Z" })]),
      },
      {
        url: /is%3Amerged/,
        json: page([
          mine(6, { state: "closed", closed_at: "2026-11-11T14:55:00Z" }),
        ]),
      },
    ]);
    const result = await pullGithub(
      ctx(http, {
        open: [
          {
            externalId: "acme/web#4:checks",
            kind: "task",
            title: "Fix checks: Thing 4",
          },
          {
            externalId: "acme/web#5:checks",
            kind: "task",
            title: "Fix checks: Thing 5",
          },
          {
            externalId: "acme/web#6:checks",
            kind: "task",
            title: "Fix checks: Thing 6",
          },
        ],
        lastSuccessAt: new Date("2026-11-11T14:45:00.000Z"),
      })
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        externalId: "acme/web#4:checks",
        state: "open",
      }),
      expect.objectContaining({
        externalId: "acme/web#5:checks",
        title: "Fix checks: Thing 5",
        state: "done",
        doneAt: new Date("2026-11-11T14:50:00Z"),
      }),
      // Merged with its checks still failing: the work is over, and it counts.
      expect.objectContaining({
        externalId: "acme/web#6:checks",
        state: "done",
        doneAt: new Date("2026-11-11T14:55:00Z"),
      }),
    ]);
    // Nothing but checks went missing, so the closed and reviewed asks aren't made.
    expect(calls.some((c) => /reviewed-by/.test(c.url))).toBe(false);
    expect(result.complete).toBe(true);
  });

  it("lets go of what it holds once checks are off or the repo is left out", async () => {
    const held = [
      {
        externalId: "acme/web#4:checks",
        kind: "task" as const,
        title: "Fix checks: Thing 4",
      },
    ];
    const off = fakeServiceHttp(GITHUB, quiet);
    const turnedOff = await pullGithub(
      ctx(off.http, {
        open: held,
        settings: resolveSettings(github.connect!.settings, { checks: false }),
      })
    );
    expect(turnedOff.items).toEqual([]);
    expect(off.calls.some((c) => /status%3Apending/.test(c.url))).toBe(false);

    const skipped = fakeServiceHttp(GITHUB, [
      ...quiet,
      { url: /status%3Afailure/, json: page([]) },
      { url: /status%3Apending/, json: page([mine(4)]) },
      { url: /status%3Asuccess/, json: page([]) },
      { url: /is%3Amerged/, json: page([]) },
    ]);
    const leftOut = await pullGithub(
      ctx(skipped.http, {
        open: held,
        settings: resolveSettings(github.connect!.settings, {
          skip: ["acme/web"],
        }),
      })
    );
    expect(leftOut.items).toEqual([]);
  });

  it("is off when its setting is", async () => {
    const { http, calls } = fakeServiceHttp(GITHUB, quiet);
    await pullGithub(
      ctx(http, {
        settings: resolveSettings(github.connect!.settings, { checks: false }),
      })
    );
    expect(calls.some((c) => /status%3A/.test(c.url))).toBe(false);
  });
});

describe("impactFromLabels", () => {
  it("reads common priority labels", () => {
    expect(impactFromLabels(["P0"], null)).toBe(0.9);
    expect(impactFromLabels(["priority: high"], null)).toBe(0.7);
    expect(impactFromLabels(["p2"], null)).toBe(0.4);
    expect(impactFromLabels(["low"], 0.5)).toBe(0.15);
    expect(impactFromLabels(["docs"], 0.5)).toBe(0.5);
  });
});
