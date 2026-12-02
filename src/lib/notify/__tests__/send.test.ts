import { assertResolvesPublic } from "@/lib/net/public-host";
import { sendReminder, targetHint, targetProblem } from "@/lib/notify/send";

jest.mock("@/lib/net/public-host", () => ({
  ...jest.requireActual("@/lib/net/public-host"),
  assertResolvesPublic: jest.fn().mockResolvedValue(undefined),
}));

const MESSAGE = {
  title: "Due 5:00 PM",
  body: "Submit form",
  url: "https://sigwald.example/focus",
};
const NTFY = { channel: "ntfy" as const, target: "https://ntfy.sh/abc-123" };
const DISCORD = {
  channel: "discord" as const,
  target: "https://discord.com/api/webhooks/123/tok-en",
};

function answering(status: number) {
  return jest.fn().mockResolvedValue(new Response(null, { status }));
}

afterEach(() => {
  delete process.env.SIGWALD_REMINDERS;
  jest.clearAllMocks();
});

describe("what a target may be", () => {
  it("takes an https ntfy topic on a public host", () => {
    expect(targetProblem("ntfy", NTFY.target)).toBeNull();
    expect(targetProblem("ntfy", "http://ntfy.sh/abc")).toMatch(/https/);
    expect(targetProblem("ntfy", "https://ntfy.sh/")).toMatch(/topic/);
    expect(targetProblem("ntfy", "https://127.0.0.1/abc")).toMatch(/public/);
    expect(targetProblem("ntfy", "https://user:pw@ntfy.sh/abc")).toMatch(
      /password/
    );
  });

  it("takes only a Discord webhook on discord.com", () => {
    expect(targetProblem("discord", DISCORD.target)).toBeNull();
    expect(
      targetProblem("discord", "https://evil.example/api/webhooks/1/x")
    ).toMatch(/discord.com/);
    expect(
      targetProblem("discord", "https://discord.com/channels/1/2")
    ).toMatch(/webhook/);
  });

  it("hints at a saved target without showing it", () => {
    expect(targetHint(DISCORD.target)).toBe("discord.com/•••");
  });
});

describe("sending", () => {
  it("posts to ntfy with a title, a link and the token", async () => {
    const fetchImpl = answering(200);
    const result = await sendReminder(
      { ...NTFY, token: "tk_1" },
      MESSAGE,
      fetchImpl
    );
    expect(result).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(NTFY.target);
    expect(init).toMatchObject({
      method: "POST",
      redirect: "error",
      body: "Submit form",
    });
    expect(init.headers).toMatchObject({
      Title: "Due 5:00 PM",
      Click: MESSAGE.url,
      Authorization: "Bearer tk_1",
    });
    expect(assertResolvesPublic).toHaveBeenCalled();
  });

  it("posts to Discord with mentions off", async () => {
    const fetchImpl = answering(204);
    await sendReminder(
      DISCORD,
      { ...MESSAGE, body: "@everyone look" },
      fetchImpl
    );
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toContain("**Due 5:00 PM**");
  });

  it("says why a send was refused, and that it wasn't sent", async () => {
    const result = await sendReminder(DISCORD, MESSAGE, answering(404));
    expect(result).toEqual({
      ok: false,
      unsure: false,
      error: expect.stringMatching(/Nothing/),
    });
  });

  it("marks a timeout as unsure, so it isn't sent twice", async () => {
    const timeout = Object.assign(new Error("timed out"), {
      name: "TimeoutError",
    });
    const result = await sendReminder(
      NTFY,
      MESSAGE,
      jest.fn().mockRejectedValue(timeout)
    );
    expect(result).toMatchObject({ ok: false, unsure: true });
  });

  it("treats a connection that dropped as maybe delivered", async () => {
    const reset = Object.assign(new TypeError("fetch failed"), {
      cause: { code: "ECONNRESET" },
    });
    const result = await sendReminder(
      NTFY,
      MESSAGE,
      jest.fn().mockRejectedValue(reset)
    );
    expect(result).toMatchObject({ ok: false, unsure: true });
  });

  it("knows nothing left when nobody was listening", async () => {
    const refused = Object.assign(new TypeError("fetch failed"), {
      cause: { code: "ECONNREFUSED" },
    });
    const result = await sendReminder(
      NTFY,
      MESSAGE,
      jest.fn().mockRejectedValue(refused)
    );
    expect(result).toMatchObject({ ok: false, unsure: false });
  });

  it("refuses everything when the server turns reminders off", async () => {
    process.env.SIGWALD_REMINDERS = "off";
    const fetchImpl = answering(200);
    const result = await sendReminder(NTFY, MESSAGE, fetchImpl);
    expect(result.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
