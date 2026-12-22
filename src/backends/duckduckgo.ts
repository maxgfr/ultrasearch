import type { Backend, BackendResult, RawSource } from "../types.js";
import { httpGet, sleep, pageDelayMs } from "./fetch.js";
import { cutShort } from "./paging.js";
import { canonicalizeUrl } from "../util.js";
import { ddgRegion, acceptLanguageHeader } from "../locale.js";

// Engine-owned since webindex v1.13. stripTags and the uddg redirector decode
// are provider SHAPE, not policy — the same two functions existed here, in
// construct and in ultradoc. `realUrl` is the engine's ddgRedirectTarget under
// this repo's existing name, so no call site changes.
export { stripTags, ddgRedirectTarget as realUrl } from "../engine.js";
import { looksLikeChallenge, stripTags, ddgRedirectTarget as realUrl } from "../engine.js";

// Discovery by scraping the keyless DuckDuckGo HTML endpoint (no Docker, no
// key). HTML attribute order is arbitrary, so we match the whole result anchor
// then pull href + inner text out separately; snippets are zipped by index from
// the parallel `result__snippet` anchors. A bit fragile if DDG changes markup —
// that's why the agent's own web search is the real workhorse (fed back via
// `fetch --url`).
// Parse one DDG HTML results page. Each result is a BLOCK — the title anchor
// plus everything up to the next result anchor — so a skipped result (an ad,
// DDG's own domain) cannot shift snippets onto the wrong result (index-zip
// misalignment).
function parseDdgPage(body: string, limit: number): { url: string; title: string; snippet: string }[] {
  const found: { url: string; title: string; snippet: string }[] = [];
  const blockRe = /<a\b([^>]*\bresult__a\b[^>]*)>([\s\S]*?)<\/a>([\s\S]*?)(?=<a\b[^>]*\bresult__a\b|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(body)) && found.length < limit) {
    const href0 = /\bhref="([^"]+)"/.exec(m[1]!);
    if (!href0) continue;
    const href = realUrl(href0[1]!);
    if (!/^https?:\/\//.test(href) || /duckduckgo\.com/.test(href)) continue;
    const snipM = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i.exec(m[3]!);
    found.push({ url: href, title: stripTags(m[2]!) || href, snippet: snipM ? stripTags(snipM[1]!) : "" });
  }
  return found;
}

export const duckduckgoBackend: Backend = async (ctx): Promise<BackendResult> => {
  const pages = Math.max(1, ctx.options.pages ?? 1);
  const kl = ddgRegion(ctx.options.lang, ctx.options.region);
  const acceptLanguage = acceptLanguageHeader(ctx.options.lang, ctx.options.region);
  const perPage = ctx.options.perSource * 2;
  const seen = new Set<string>();
  let cut: string | undefined;
  const found: { url: string; title: string; snippet: string }[] = [];
  // Paginate via the `s` start offset (DDG serves ~30 results/page). Accumulate
  // across pages, deduping by canonical URL, and STOP as soon as a page adds no
  // new URLs — so an engine that ignores `s` (returns page 1 again) costs at most
  // one extra request instead of looping.
  for (let p = 0; p < pages; p++) {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(ctx.question)}&kl=${encodeURIComponent(kl)}` + (p > 0 ? `&s=${p * 30}` : "");
    const r = await httpGet(url, { accept: "text/html", acceptLanguage, timeoutMs: 12000 });
    // A blocked search is not an empty one: an anti-bot page can come with a
    // success status (HTTP 202 from DuckDuckGo), and parsed as "no results".
    if (r.ok && (r.status === 202 || looksLikeChallenge(r.body))) {
      if (p === 0)
        return { backend: "duckduckgo", items: [], notes: [`DuckDuckGo blocked this client: an anti-bot page instead of results (HTTP ${r.status}).`] };
      cut = cutShort("DuckDuckGo", p + 1, pages, r);
      break;
    }
    if (!r.ok || !r.body) {
      if (p === 0) {
        const why =
          r.status === 429 || r.status === 503 ? `rate-limited (HTTP ${r.status}) — consider your own web search` : `unreachable (status ${r.status})`;
        return { backend: "duckduckgo", items: [], notes: [`DuckDuckGo ${why}.`] };
      }
      cut = cutShort("DuckDuckGo", p + 1, pages, r); // keep what the pages before it returned
      break;
    }
    const before = found.length;
    for (const f of parseDdgPage(r.body, perPage)) {
      const key = canonicalizeUrl(f.url);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(f);
    }
    if (found.length === before) break; // no new URLs → real pagination exhausted/unsupported
    if (p < pages - 1 && pageDelayMs()) await sleep(pageDelayMs());
  }

  const items: RawSource[] = found.map((f, i) => ({
    url: f.url,
    title: f.title,
    backend: "duckduckgo" as const,
    score: found.length - i,
    snippet: f.snippet.slice(0, 360),
    lang: ctx.options.lang,
  }));

  return {
    backend: "duckduckgo",
    items,
    notes: items.length ? [`DuckDuckGo returned ${items.length} result(s).`, ...(cut ? [cut] : [])] : [`DuckDuckGo returned no results.`],
  };
};
