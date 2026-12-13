import {
  CanvasApiError,
  CanvasTokenRefused,
  createCanvasClient,
  isHiddenFromStudents,
  tokenRefusal,
} from "@/lib/canvas/canvas-client";
import { needsNewToken } from "@/lib/canvas/token-refused";

// What NEU's Canvas answered on 2026-12-09, two days after the token's expiry.
const EXPIRED = '{"errors":[{"message":"Expired access token.","expired_at":"2026-12-07T05:00:00Z"}]}';
const INVALID = '{"errors":[{"message":"Invalid access token."}]}';
const NOT_ALLOWED = '{"status":"unauthorized","errors":[{"message":"user not authorized to perform that action"}]}';

describe("a refused Canvas token", () => {
  it("says when it expired and what to do", () => {
    const refused = tokenRefusal(401, EXPIRED);
    expect(refused).toBeInstanceOf(CanvasTokenRefused);
    expect(refused?.expiredAt?.toISOString()).toBe("2026-12-07T05:00:00.000Z");
    expect(refused?.message).toBe(
      "Canvas needs a new token: this one expired Dec 7, 2026. " +
        "Make one in Canvas (Account → Settings → + New access token) and paste it in the Northeastern Undergraduate settings."
    );
    expect(needsNewToken(refused?.message)).toBe(true);
  });

  it("covers a deleted or mistyped token too", () => {
    const refused = tokenRefusal(401, INVALID);
    expect(refused?.expiredAt).toBeNull();
    expect(refused?.message).toMatch(/^Canvas needs a new token: Canvas doesn't accept this one\./);
  });

  it("is never read as a page the course hides, which would empty what the read covers", () => {
    expect(isHiddenFromStudents(tokenRefusal(401, EXPIRED))).toBe(false);
  });

  it("leaves a page a student may not see as hidden", () => {
    expect(tokenRefusal(401, NOT_ALLOWED)).toBeNull();
    expect(isHiddenFromStudents(new CanvasApiError(401, NOT_ALLOWED))).toBe(true);
    expect(tokenRefusal(403, INVALID)).toBeNull();
  });

  it("is what every read throws once the token is dead", async () => {
    const fetchMock = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(EXPIRED, { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="canvas-lms"' } }));
    try {
      const client = createCanvasClient({ baseUrl: "https://school.example.edu", accessToken: "t" });
      await expect(client.listActiveCourses()).rejects.toBeInstanceOf(CanvasTokenRefused);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("tells other stored errors apart", () => {
    expect(needsNewToken("Canvas API 500: Internal Server Error")).toBe(false);
    expect(needsNewToken(null)).toBe(false);
    expect(needsNewToken(undefined)).toBe(false);
  });
});
