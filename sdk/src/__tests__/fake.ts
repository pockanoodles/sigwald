/** What the tests share: a token-shaped string and a fetch that answers from a list. */
export const TOKEN = `sgw_${"a".repeat(43)}`;

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fetch that answers from a list and remembers what it was asked. */
export function fakeFetch(
  answers: { status?: number; json?: unknown; text?: string }[]
) {
  const calls: Call[] = [];
  const fetch = (async (input: URL | string, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const answer = answers.shift() ?? { json: {} };
    const body =
      answer.text ??
      (answer.json === undefined ? "" : JSON.stringify(answer.json));
    return new Response(body, { status: answer.status ?? 200 });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}
