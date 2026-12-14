jest.mock("@/lib/prisma", () => ({
  prisma: {
    courseAnnouncement: { findMany: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
    courseActivity: { updateMany: jest.fn() },
    courseConversation: { findUnique: jest.fn(), upsert: jest.fn() },
  },
}));

import { type CanvasClient, CanvasTokenRefused } from "@/lib/canvas/canvas-client";
import type { ActivityDraft } from "@/lib/canvas/activity-plan";
import { syncCanvasNews } from "@/lib/canvas/sync-canvas-news";
import type { CanvasCourse } from "@/lib/canvas/types";
import { prisma } from "@/lib/prisma";

const db = prisma as unknown as {
  courseAnnouncement: { findMany: jest.Mock; upsert: jest.Mock; deleteMany: jest.Mock };
  courseConversation: { findUnique: jest.Mock; upsert: jest.Mock };
};

const now = new Date("2026-10-23T10:00:00Z");
const course = { id: 5, name: "DB", course_code: "X" } as CanvasCourse;
const courses = [{ rowId: "row", course }];
const announcement = { id: 11, title: "Exam", message: "<p>open notes</p>", context_code: "course_5", posted_at: "2026-10-22T10:00:00Z" };
const thread = { id: 77, context_code: "course_5", subject: "Room", last_message_at: "2026-10-23T09:00:00Z", message_count: 1, workflow_state: "unread" };
const refused = () => new CanvasTokenRefused(new Date("2026-12-07T05:00:00Z"));

// Stateful stand-ins: stored announcements and the activity dedupe set.
let stored: Set<string>;
let recorded: Map<string, ActivityDraft>;
const onActivity = async (_row: string, drafts: ActivityDraft[]) => {
  for (const d of drafts) recorded.set(d.dedupeKey, d);
};

beforeEach(() => {
  stored = new Set();
  recorded = new Map();
  db.courseAnnouncement.findMany.mockImplementation(async () => [...stored].map((canvasId) => ({ canvasId })));
  db.courseAnnouncement.upsert.mockImplementation(async (a: { create: { canvasId: string } }) => {
    stored.add(a.create.canvasId);
  });
  db.courseAnnouncement.deleteMany.mockResolvedValue({ count: 0 });
  db.courseConversation.findUnique.mockResolvedValue(null);
  db.courseConversation.upsert.mockResolvedValue({});
});

const client = (m: Record<string, jest.Mock>) => m as unknown as CanvasClient;

describe("news activity survives a refused token", () => {
  it("records the announcement's activity before listConversations throws, and the retry loses and doubles nothing", async () => {
    const bad = client({
      listAnnouncements: jest.fn().mockResolvedValue([announcement]),
      listConversations: jest.fn().mockRejectedValue(refused()),
    });
    await expect(syncCanvasNews(bad, courses, { now, selfId: 1, onActivity })).rejects.toBeInstanceOf(CanvasTokenRefused);
    expect([...recorded.keys()]).toEqual(["announcement:11"]);

    const good = client({
      listAnnouncements: jest.fn().mockResolvedValue([announcement]),
      listConversations: jest.fn().mockResolvedValue([]),
    });
    const result = await syncCanvasNews(good, courses, { now, selfId: 1, onActivity });
    expect([...recorded.keys()]).toEqual(["announcement:11"]);
    expect(result.activity.size).toBe(0);
  });

  it("keeps the announcement's activity when getConversation is refused", async () => {
    const bad = client({
      listAnnouncements: jest.fn().mockResolvedValue([announcement]),
      listConversations: jest.fn().mockResolvedValue([thread]),
      getConversation: jest.fn().mockRejectedValue(refused()),
    });
    await expect(syncCanvasNews(bad, courses, { now, selfId: 1, onActivity })).rejects.toBeInstanceOf(CanvasTokenRefused);
    expect([...recorded.keys()]).toEqual(["announcement:11"]);
  });

  it("records a thread's messages right after its upsert", async () => {
    const c = client({
      listAnnouncements: jest.fn().mockResolvedValue([]),
      listConversations: jest.fn().mockResolvedValue([thread, { ...thread, id: 78 }]),
      getConversation: jest
        .fn()
        .mockResolvedValueOnce({ ...thread, messages: [{ id: 1, author_id: 2, body: "hi", created_at: "2026-10-23T09:00:00Z" }] })
        .mockRejectedValueOnce(refused()),
    });
    await expect(syncCanvasNews(c, courses, { now, selfId: 1, onActivity })).rejects.toBeInstanceOf(CanvasTokenRefused);
    expect([...recorded.keys()]).toEqual(["message:1"]);
  });

  it("without a callback still returns the drafts, as before", async () => {
    const c = client({
      listAnnouncements: jest.fn().mockResolvedValue([announcement]),
      listConversations: jest.fn().mockResolvedValue([]),
    });
    const result = await syncCanvasNews(c, courses, { now, selfId: 1 });
    expect(result.activity.get("row")?.map((d) => d.dedupeKey)).toEqual(["announcement:11"]);
  });
});
