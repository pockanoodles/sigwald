/**
 * How a refused Canvas token's message starts: the one sync failure only the
 * person can fix. Plain strings, so the browser can read a stored error
 * without importing the Canvas client.
 */
export const NEEDS_NEW_TOKEN = "Canvas needs a new token:";

/** Whether a stored sync error is a refused token. */
export function needsNewToken(error: string | null | undefined): boolean {
  return Boolean(error?.startsWith(NEEDS_NEW_TOKEN));
}
