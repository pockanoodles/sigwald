/**
 * Copy only the named keys that are present on a request body. Routes pass the
 * result to Prisma instead of the raw body, so a caller can't write columns or
 * relations the form never offers.
 */
// Values stay `any`: Prisma checks the types of the picked columns at the call
// site, and the body is only ever read key by key from the allow-list.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function pickFields<K extends string>(
  body: unknown,
  allowed: readonly K[]
): Partial<Record<K, any>> {
  const out: Partial<Record<K, any>> = {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return out;
  }
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      out[key] = (body as Record<string, unknown>)[key];
    }
  }
  return out;
}
