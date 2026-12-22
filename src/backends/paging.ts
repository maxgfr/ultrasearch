/**
 * The note of a search cut short: page 1 answered, a later page did not. The
 * results are real and there are more the engine refused to give, so the run
 * must not read them as all there is (`partlyAnswered` in registry.ts).
 */
export function cutShort(engine: string, page: number, pages: number, r: { ok: boolean; status: number; body?: string }): string {
  const why =
    r.ok && r.body
      ? `blocked this client (HTTP ${r.status})`
      : r.status === 429 || r.status === 503
        ? `rate-limited this client (HTTP ${r.status})`
        : `was unreachable (status ${r.status})`;
  return `${engine} ${why} on page ${page} of ${pages}: only the page(s) before it are here, not everything it found.`;
}
