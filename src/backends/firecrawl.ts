import type { Backend, BackendResult, RawSource } from "../types.js";
import { searchViaFirecrawl } from "../engine.js";

// Discovery via a self-hosted Firecrawl's `/search`.
//
// The CLIENT — probe, scrape, search, response mapping — now lives in the
// vendored webindex engine, because turning a URL into clean text is retrieval
// and every skill needs it. What stays here is the one part that is discovery:
// wrapping those hits as a Backend, which needs this skill's RawSource shape and
// its RunContext. That is the whole seam, and it needed no shim.
//
// An EXPLICIT engine only — not part of the `auto` cascade, because it needs a
// local Firecrawl running (the ~3GB Docker stack, or the light `firecrawl-local`
// binary) and the stack's upstream is the same SearXNG the `searxng` backend
// already queries directly. Reach for it with `--backends firecrawl` or
// `--web-engine firecrawl` when you want Firecrawl's cleaned markdown to come
// back WITH the search hits.
//
// Firecrawl Local has no search of its own: it would pass `/v2/search` on to
// Firecrawl Cloud. The engine never asks it and says why instead, and that
// `why` is the note this backend reports — like every other skip.

// Re-exported so the rest of the tree keeps its existing import path.
export {
  firecrawlBase,
  firecrawlIsExplicit,
  probeFirecrawl,
  mapScrapeResponse,
  mapSearchResponse,
  scrapeViaFirecrawl,
} from "../engine.js";

export const firecrawlBackend: Backend = async (ctx): Promise<BackendResult> => {
  const { hits, why } = await searchViaFirecrawl(ctx.question, ctx.options.perSource * 2, ctx.options);
  // No hit list: disabled, unreachable, Firecrawl Local (no local search) or an
  // error. The engine's `why` names which, so it is the note as written.
  if (!hits) return { backend: "firecrawl", items: [], notes: [why ?? "Firecrawl search returned nothing."] };
  const items: RawSource[] = hits.slice(0, ctx.options.perSource * 2).map((h, i) => ({
    url: h.url,
    title: h.title,
    backend: "firecrawl" as const,
    score: hits.length - i,
    snippet: h.description,
    // Firecrawl only returns page markdown with a search hit when asked to
    // scrape each result; when it does, the gatherer skips re-fetching the page.
    ...(h.markdown ? { text: h.markdown } : {}),
    lang: ctx.options.lang,
  }));
  return {
    backend: "firecrawl",
    items,
    notes: items.length ? [`Firecrawl search returned ${items.length} result(s).`] : [`Firecrawl search returned no results.`],
  };
};
