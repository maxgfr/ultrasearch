import type { Backend, BackendResult } from "../types.js";

// Reddit closed its public feeds in November 2026: search.rss, subreddit and
// thread feeds all answer 404 "Not Found" (checked 2026-12-22), and search.json
// was already a 403. Nothing keyless is left to ask, so this makes no request.
//
// It stays a backend, and stays in the modes that name it, for its note: Reddit
// is where the workaround or the working code often is, and the agent's own web
// search still reaches its threads.
export const redditBackend: Backend = async (ctx): Promise<BackendResult> => ({
  backend: "reddit",
  items: [],
  notes: [
    `Reddit is not reachable without an account: it closed its public feeds in November 2026. ` +
      `Search it with your own web search — \`site:reddit.com ${ctx.question}\` — and ingest the threads that matter.`,
  ],
});
