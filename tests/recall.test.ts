import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  planVariants,
  identityKey,
  extractIdentifiers,
  contentCoverage,
  buildMatcher,
  arxivIdFromUrl,
  doiFromUrl,
  buildBm25Index,
  bm25MatchedTerms,
  applyRelevanceFloor,
} from "../src/util.js";
import { fuseSources, runGather } from "../src/gather.js";
import { identityKeys } from "../src/identity.js";
import type { GatherOptions, RawSource, Source } from "../src/types.js";
import { installFetchMock } from "./fetchmock.js";

afterEach(() => vi.unstubAllGlobals());

function raw(over: Partial<RawSource>): RawSource {
  return { url: "https://x.test/a", title: "t", backend: "duckduckgo", score: 1, snippet: "", ...over };
}
function opts(over: Partial<GatherOptions>): GatherOptions {
  return {
    question: "what is rate limiting",
    mode: "topic",
    depth: "standard",
    maxSources: 25,
    perSource: 6,
    lang: "en",
    webEngine: "auto",
    excludeDomains: [],
    json: false,
    ...over,
  };
}

describe("planVariants", () => {
  it("returns 1 variant for summary, 2 for standard (adds a keyword query)", () => {
    expect(planVariants("how does HTTP rate limiting work", "summary")).toHaveLength(1);
    const std = planVariants("how does HTTP rate limiting work", "standard");
    expect(std).toHaveLength(2);
    expect(std[0]).toBe("how does HTTP rate limiting work");
    expect(std[1]).not.toContain("how"); // keyword variant drops stopwords
  });
  it("adds an identifier variant at deep when identifiers are present", () => {
    const deep = planVariants("error 429 in retryBackoff v1.2.3", "deep");
    expect(deep.length).toBeGreaterThanOrEqual(2);
    expect(deep.join(" ")).toMatch(/429/);
  });
});

// Recorded: "vitamin D" was searched as "vitamin", and papers on vitamins A and C
// outranked the ones on the subject.
describe("planVariants keeps a one-character qualifier on its word", () => {
  it("in the keyword query and in the quoted phrase", () => {
    const [, kw, phrase] = planVariants("Does vitamin D supplementation prevent colds and flu?", "deep");
    expect(kw).toMatch(/\bvitamin D\b/);
    expect(phrase).toBe('"vitamin D supplementation prevent"');
    expect(planVariants("is hepatitis B screening covered in type 2 diabetes", "standard")[1]).toMatch(/hepatitis B.*type 2|type 2.*hepatitis B/);
  });

  it("not a pronoun, nor the start of a longer number", () => {
    expect(planVariants("which tools I need for a Raspberry Pi 512 cluster", "standard")[1]).not.toMatch(/tools I|Pi 5\b/);
  });

  it("only quotes words the question holds side by side", () => {
    const q = "what is rate limiting and how do token buckets work in practice";
    for (const v of planVariants(q, "deep").filter((v) => v.startsWith('"'))) expect(q).toContain(v.slice(1, -1));
  });
});

describe("extractIdentifiers", () => {
  it("pulls versions, codes, camelCase and snake_case", () => {
    const ids = extractIdentifiers("crash 429 in retryBackoff and max_retries v2.0.1");
    expect(ids).toEqual(expect.arrayContaining(["429", "retryBackoff", "max_retries", "v2.0.1"]));
  });
});

describe("identityKey", () => {
  it("keys by normalized DOI, then arXiv id, then URL", () => {
    expect(identityKey(raw({ meta: { doi: "https://doi.org/10.1/ABC" } }))).toBe("doi:10.1/abc");
    expect(identityKey(raw({ meta: { arxivId: "1706.03762v5" } }))).toBe("arxiv:1706.03762");
    expect(identityKey(raw({ url: "https://x.test/a/" }))).toBe("https://x.test/a");
  });

  it("spells a DOI the way identityKeys does, however it was written", () => {
    // gather/enrich fuse on identityKey, merge on identityKeys: one paper must
    // get one key from both, or it stays two sources in one of them.
    const shapes: [string, Partial<RawSource>][] = [
      ["a resolver URL, encoded, ending the sentence", { url: "https://doi.org/10.1000/ABC%2Fdef." }],
      ["a recorded DOI with trailing punctuation", { meta: { doi: "10.1000/ABC/def." } }],
      ["a recorded DOI, percent-encoded", { meta: { doi: "10.1000%2FABC%2Fdef" } }],
      ["a publisher /doi/ path", { url: "https://journals.test/doi/full/10.1000/abc/def" }],
    ];
    for (const [what, shape] of shapes) {
      const item = raw(shape);
      expect(identityKey(item), what).toBe("doi:10.1000/abc/def");
      expect(identityKeys(item.url, item.meta), what).toContain("doi:10.1000/abc/def");
    }
  });

  it("collapses arXiv abs/pdf/html URL variants (no backend meta) to one key", () => {
    const abs = identityKey(raw({ url: "https://arxiv.org/abs/2405.12345v2" }));
    expect(abs).toBe("arxiv:2405.12345");
    expect(identityKey(raw({ url: "https://arxiv.org/pdf/2405.12345.pdf" }))).toBe(abs);
    expect(identityKey(raw({ url: "https://arxiv.org/html/2405.12345" }))).toBe(abs);
    expect(identityKey(raw({ url: "https://export.arxiv.org/abs/2405.12345" }))).toBe(abs);
    expect(identityKey(raw({ meta: { arxivId: "2405.12345" } }))).toBe(abs);
  });

  it("collapses a DOI-in-path URL to the DOI key even without backend meta", () => {
    const canonical = identityKey(raw({ meta: { doi: "10.1145/3576915" } }));
    expect(identityKey(raw({ url: "https://doi.org/10.1145/3576915" }))).toBe(canonical);
    expect(identityKey(raw({ url: "https://dl.acm.org/doi/10.1145/3576915" }))).toBe(canonical);
    expect(identityKey(raw({ url: "https://dl.acm.org/doi/full/10.1145/3576915" }))).toBe(canonical);
  });

  it("does NOT collapse a non-arXiv host that merely has an /abs/ path", () => {
    const k = identityKey(raw({ url: "https://example.com/abs/2405.12345" }));
    expect(k).not.toMatch(/^arxiv:/);
  });
});

describe("arxivIdFromUrl / doiFromUrl", () => {
  it("extracts the modern arXiv id, stripping version and .pdf", () => {
    expect(arxivIdFromUrl("https://arxiv.org/abs/2405.12345v3")).toBe("2405.12345");
    expect(arxivIdFromUrl("https://arxiv.org/pdf/2405.12345.pdf")).toBe("2405.12345");
    expect(arxivIdFromUrl("https://example.com/x")).toBeUndefined();
  });

  it("extracts a DOI from doi.org and publisher /doi/ paths", () => {
    expect(doiFromUrl("https://doi.org/10.1145/3576915")).toBe("10.1145/3576915");
    expect(doiFromUrl("https://dl.acm.org/doi/full/10.1145/3576915")).toBe("10.1145/3576915");
    expect(doiFromUrl("https://example.com/no/doi/here")).toBeUndefined();
  });
});

describe("bm25MatchedTerms", () => {
  it("returns the distinct query terms present in the doc", () => {
    const idx = buildBm25Index("token bucket rate limiting", [
      { id: "a", title: "", headings: "", body: "the token bucket controls the request rate" },
      { id: "b", title: "", headings: "", body: "gardening and weather in spring" },
      { id: "c", title: "", headings: "", body: "" },
    ]);
    const matched = (body: string) => bm25MatchedTerms(idx, { id: "x", title: "", headings: "", body }).sort();
    expect(matched("the token bucket controls the request rate")).toEqual(["bucket", "rate", "token"].sort());
    expect(matched("gardening and weather in spring")).toEqual([]);
  });
});

describe("applyRelevanceFloor", () => {
  const q = ["token", "bucket", "rate"]; // ≥2 terms, alphabetic
  it("drops a zero-overlap candidate but keeps on-topic ones", () => {
    const items = [
      { id: "on", m: ["token", "bucket"] },
      { id: "off", m: [] },
      { id: "on2", m: ["rate"] },
    ];
    const r = applyRelevanceFloor(items, (x) => x.m, q, 0);
    expect(r.kept.map((x) => x.id)).toEqual(["on", "on2"]);
    expect(r.dropped.map((x) => x.id)).toEqual(["off"]);
  });

  it("drops a candidate matched ONLY on a numeric term (year / PR-number false friend)", () => {
    const items = [
      { id: "real", m: ["rate", "limit"] },
      { id: "prbump", m: ["2024"] },
    ];
    const r = applyRelevanceFloor(items, (x) => x.m, ["rate", "limit", "2024"], 0);
    expect(r.dropped.map((x) => x.id)).toEqual(["prbump"]);
  });

  it("never drops below the recall floor — keeps the best off-topic ones", () => {
    const items = [
      { id: "a", m: ["token"] },
      { id: "b", m: [] },
      { id: "c", m: [] },
    ];
    const r = applyRelevanceFloor(items, (x) => x.m, q, 3); // floor 3, pool 3 → keep all
    expect(r.kept).toHaveLength(3);
    expect(r.dropped).toHaveLength(0);
  });

  it("is inactive for a single-term or all-numeric query", () => {
    const items = [
      { id: "a", m: [] },
      { id: "b", m: ["rate"] },
    ];
    expect(applyRelevanceFloor(items, (x) => x.m, ["rate"], 0).dropped).toHaveLength(0);
    expect(applyRelevanceFloor(items, (x) => x.m, ["429", "2024"], 0).dropped).toHaveLength(0);
  });
});

describe("fuseSources (identity dedup + meta merge)", () => {
  it("collapses the same DOI across two backends into one entry, preferring text and merging meta", () => {
    const a = raw({ url: "https://arxiv.org/abs/1", backend: "arxiv", score: 3, text: "the abstract", meta: { doi: "10.1/x" } });
    const b = raw({ url: "https://doi.org/10.1/X", backend: "crossref", score: 2, meta: { doi: "https://doi.org/10.1/x", year: 2020 } });
    const out = fuseSources([[a], [b]]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toBe("the abstract"); // text-bearing copy preferred
    expect(out[0]!.meta?.year).toBe(2020); // metadata merged from the other copy
  });
});

describe("contentCoverage", () => {
  it("is higher for text that covers more of the question's keywords", () => {
    const m = buildMatcher("token bucket rate limiting algorithm");
    const rich = contentCoverage(m, "the token bucket algorithm is a rate limiting strategy");
    const poor = contentCoverage(m, "an unrelated paragraph about cats");
    expect(rich).toBeGreaterThan(poor);
  });
});

describe("E1: multi-query fan-out (runGather)", () => {
  it("issues each planned variant to a multi-query backend", async () => {
    const SEARCH = JSON.stringify({ pages: [{ key: "Rate_limiting", title: "Rate limiting", excerpt: "x" }] });
    const SUMMARY = JSON.stringify({
      extract: "Rate limiting controls request rate.",
      content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Rate_limiting" } },
    });
    const spy = installFetchMock((url) => {
      if (url.includes("/search/page")) return { body: SEARCH, contentType: "application/json" };
      if (url.includes("/summary/")) return { body: SUMMARY, contentType: "application/json" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-recall-"));
    await runGather(opts({ backends: ["wikipedia"], depth: "standard", out: dir }));
    const searchUrls = spy.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("/search/page"));
    expect(searchUrls.some((u) => u.includes("what%20is%20rate%20limiting"))).toBe(true); // full question
    expect(searchUrls.some((u) => /q=[^&]*limiting/.test(u) && !u.includes("what"))).toBe(true); // stopword-free keyword variant
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("E2: content-aware re-rank promotes the on-topic page over backend rank", () => {
  it("ranks the keyword-rich page first even when the backend ranked it lower", async () => {
    installFetchMock((url) => {
      if (url.includes("page-a")) return { body: "<p>completely unrelated text about gardening and weather</p>" };
      if (url.includes("page-b")) return { body: "<p>rate limiting caps requests; the token bucket and leaky bucket control the request rate</p>" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-rerank-"));
    // generic preserves --url order, so page-a starts ranked above page-b.
    await runGather(opts({ backends: ["generic"], urls: ["https://t.test/page-a", "https://t.test/page-b"], out: dir }));
    const sources = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[];
    expect(sources[0]!.url).toContain("page-b"); // content relevance wins
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("E2b: relevance floor drops an off-topic page from a pool above the floor", () => {
  it("drops a zero-overlap page and records a manifest note (summary depth, floor 3)", async () => {
    installFetchMock((url) => {
      if (url.includes("off")) return { body: "<p>sanctions during the Venezuelan crisis and diplomatic relations</p>" };
      const n = url.match(/on(\d)/)?.[1] ?? "";
      return { body: `<p>rate limiting token bucket leaky bucket controls the request rate ${n}</p>` };
    });
    const dir = mkdtempSync(join(tmpdir(), "us-floor-"));
    const r = await runGather(
      opts({
        question: "rate limiting token bucket leaky bucket",
        depth: "summary", // floor 3
        backends: ["generic"],
        urls: ["https://t.test/on1", "https://t.test/on2", "https://t.test/on3", "https://t.test/off"],
        out: dir,
      }),
    );
    const sources = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[];
    expect(sources.some((s) => s.url.includes("off"))).toBe(false);
    expect(r.manifest.notes.join(" ")).toMatch(/relevance floor/i);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("E3: BM25 re-rank resists keyword stuffing", () => {
  it("a page covering many distinct query terms beats one repeating a single keyword", async () => {
    const stuff = "rate ".repeat(50);
    installFetchMock((url) => {
      if (url.includes("page-stuff")) return { body: `<p>${stuff}</p>` };
      if (url.includes("page-cover")) return { body: "<p>the token bucket and leaky bucket algorithms control the request rate for limiting traffic</p>" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-bm25-"));
    // generic preserves --url order, so page-stuff starts ranked above page-cover;
    // BM25 must promote the page that covers more distinct query terms.
    await runGather(
      opts({
        question: "token bucket leaky bucket rate limiting requests",
        backends: ["generic"],
        urls: ["https://t.test/page-stuff", "https://t.test/page-cover"],
        out: dir,
      }),
    );
    const sources = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[];
    expect(sources[0]!.url).toContain("page-cover");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("E5: --queries overrides the planner and drives the multi-query fan-out", () => {
  it("issues the agent-supplied queries instead of the planned variants", async () => {
    const SEARCH = JSON.stringify({ pages: [{ key: "X", title: "X", excerpt: "x" }] });
    const SUMMARY = JSON.stringify({ extract: "Some text.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/X" } } });
    const spy = installFetchMock((url) => {
      if (url.includes("/search/page")) return { body: SEARCH, contentType: "application/json" };
      if (url.includes("/summary/")) return { body: SUMMARY, contentType: "application/json" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-queries-"));
    await runGather(
      opts({
        backends: ["wikipedia"],
        depth: "standard",
        queries: ["leaky bucket smoothing", "sliding window counter"],
        out: dir,
      }),
    );
    const searchUrls = spy.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("/search/page"));
    expect(searchUrls.some((u) => u.includes("leaky%20bucket%20smoothing"))).toBe(true);
    expect(searchUrls.some((u) => u.includes("sliding%20window%20counter"))).toBe(true);
    expect(searchUrls.some((u) => u.includes("rate%20limiting"))).toBe(false); // planner NOT used
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("E6: --rounds 2 issues a gap-driven follow-up web search", () => {
  it("searches once more for under-covered terms and records a gap note", async () => {
    const DDG_ONE = `
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Fpage-a">Token bucket</a>
<a class="result__snippet">token bucket only</a>`;
    const mock = () =>
      installFetchMock((url) => {
        if (url.includes("/search/page")) return { body: JSON.stringify({ pages: [] }), contentType: "application/json" };
        if (url.includes("html.duckduckgo.com")) return { body: DDG_ONE };
        if (url.includes("real.test")) return { body: "<p>token bucket token bucket token bucket</p>" }; // misses sliding/window/rate/counter
        return undefined;
      });
    const ddgCalls = (spy: any) => spy.mock.calls.map((c: any[]) => String(c[0])).filter((u: string) => u.includes("html.duckduckgo.com")).length;
    const q = "token bucket sliding window rate counter";

    const d1 = mkdtempSync(join(tmpdir(), "us-r1-"));
    let spy = mock();
    await runGather(opts({ question: q, webEngine: "ddg", rounds: 1, out: d1 }));
    const c1 = ddgCalls(spy);
    vi.unstubAllGlobals();

    const d2 = mkdtempSync(join(tmpdir(), "us-r2-"));
    spy = mock();
    const r2 = await runGather(opts({ question: q, webEngine: "ddg", rounds: 2, out: d2 }));
    const c2 = ddgCalls(spy);

    expect(c2).toBeGreaterThan(c1); // the gap round issued an extra search
    expect(r2.manifest.notes.join(" ")).toMatch(/Gap round/);
    rmSync(d1, { recursive: true, force: true });
    rmSync(d2, { recursive: true, force: true });
  });
});

describe("E6b: --seed-domains issues targeted site: web searches", () => {
  it("adds a site:<domain> query for each seed domain and records a note", async () => {
    const DDG = `
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.aws.amazon.com%2Fpage">AWS quotas</a><a class="result__snippet">rate limiting quotas</a>`;
    const spy = installFetchMock((url) => {
      if (url.includes("/search/page")) return { body: JSON.stringify({ pages: [] }), contentType: "application/json" };
      if (url.includes("html.duckduckgo.com")) return { body: DDG };
      if (url.includes("docs.aws.amazon.com")) return { body: "<p>API Gateway rate limiting quotas and throttling</p>" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-seed-"));
    const r = await runGather(
      opts({
        question: "API Gateway rate limiting quotas",
        webEngine: "ddg",
        seedDomains: ["docs.aws.amazon.com"],
        out: dir,
      }),
    );
    const ddgQueries = spy.mock.calls.map((c) => decodeURIComponent(String(c[0]))).filter((u) => u.includes("html.duckduckgo.com"));
    expect(ddgQueries.some((u) => /site:docs\.aws\.amazon\.com/.test(u))).toBe(true);
    expect(r.manifest.notes.join(" ")).toMatch(/seed domain/i);
    rmSync(dir, { recursive: true, force: true });
  });

  // Live (issue #77): `--web-results` makes `auto` resolve to `light`, which
  // runs no discovery engine — and the seed search silently did not happen,
  // while the notes still said "Ran a targeted site: search".
  const seedRun = async (search?: "light") => {
    const DDG = `
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.jwpei.fr%2Fpages%2Fcodes">JW PEI codes</a><a class="result__snippet">code promo jwpei</a>`;
    const spy = installFetchMock((url) => {
      if (url.includes("/search/page")) return { body: JSON.stringify({ pages: [] }), contentType: "application/json" };
      if (url.includes("duckduckgo.com")) return { body: DDG };
      if (url.includes("jwpei.fr") || url.includes("hits.test")) return { body: "<p>Code promo jwpei.fr : avec le code HELLO10, 10 % de réduction.</p>" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-seed-light-"));
    const r = await runGather(
      opts({
        question: "code promo jwpei.fr",
        webResults: [{ url: "https://hits.test/jwpei" }],
        seedDomains: ["jwpei.fr"],
        ...(search ? { search } : {}),
        out: dir,
      }),
    );
    const siteQueries = spy.mock.calls.map((c) => decodeURIComponent(String(c[0]))).filter((u) => /site:jwpei\.fr/.test(u));
    rmSync(dir, { recursive: true, force: true });
    return { siteQueries, notes: r.manifest.notes.join("\n") };
  };

  it("still runs the site: search when --web-results made the profile light", async () => {
    const { siteQueries, notes } = await seedRun();
    expect(siteQueries.length).toBeGreaterThan(0);
    expect(notes).toMatch(/Ran a targeted site: search for seed domain\(s\): jwpei\.fr — on the keyless engines/);
    expect(notes).not.toMatch(/was NOT searched/);
  });

  it("keeps a typed --search light as typed, and says the seed search did not run", async () => {
    const { siteQueries, notes } = await seedRun("light");
    expect(siteQueries).toEqual([]);
    expect(notes).toMatch(/--seed-domains was NOT searched/);
    expect(notes).not.toMatch(/Ran a targeted site: search/);
  });
});

describe("E7: web cascade fuses multiple engines at standard/deep, short-circuits at summary", () => {
  const DDG = `
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Fddg1">D1</a><a class="result__snippet">rate limiting d1</a>
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Fddg2">D2</a><a class="result__snippet">rate limiting d2</a>`;
  const LITE = `
<table>
<tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Flite1">L1</a></td></tr><tr><td class="result-snippet">rate limiting l1</td></tr>
<tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Flite2">L2</a></td></tr><tr><td class="result-snippet">rate limiting l2</td></tr>
</table>`;
  const mock = () =>
    installFetchMock((url) => {
      if (url.includes("/search/page")) return { body: JSON.stringify({ pages: [] }), contentType: "application/json" };
      if (url.includes("html.duckduckgo.com")) return { body: DDG };
      if (url.includes("lite.duckduckgo.com")) return { body: LITE };
      if (url.includes("real.test")) return { body: "<p>rate limiting content about token buckets and leaky buckets</p>" };
      return undefined; // searxng unconfigured (skipped); mojeek/marginalia → 404
    });

  it("standard depth fuses DuckDuckGo + DDG Lite (breadth 2) and records enginesFused", async () => {
    mock();
    const dir = mkdtempSync(join(tmpdir(), "us-fuse-"));
    const r = await runGather(opts({ depth: "standard", perSource: 2, out: dir }));
    const sources = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[];
    const engines = new Set(sources.map((s) => s.backend));
    expect(engines.size).toBeGreaterThan(1); // sources span more than one engine
    expect(r.manifest.enginesFused!.length).toBeGreaterThan(1);
    expect(r.manifest.notes.join(" ")).toMatch(/fused/i);
    rmSync(dir, { recursive: true, force: true });
  });

  it("summary depth short-circuits at the first engine (breadth 1) — backward compatible", async () => {
    mock();
    const dir = mkdtempSync(join(tmpdir(), "us-summary-"));
    const r = await runGather(opts({ depth: "summary", perSource: 2, out: dir }));
    const sources = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[];
    expect(new Set(sources.map((s) => s.backend))).toEqual(new Set(["duckduckgo"]));
    expect(r.manifest.enginesFused).toEqual(["duckduckgo"]);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("E4: web cascade falls through a blocked engine to a working fallback", () => {
  it("uses DuckDuckGo Lite when DuckDuckGo is blocked, and records provenance", async () => {
    const LITE_HTML = `
<table>
<tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Fone">One</a></td></tr>
<tr><td class="result-snippet">rate limiting one</td></tr>
<tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freal.test%2Ftwo">Two</a></td></tr>
<tr><td class="result-snippet">rate limiting two</td></tr>
</table>`;
    installFetchMock((url) => {
      if (url.includes("/search/page")) return { body: JSON.stringify({ pages: [] }), contentType: "application/json" };
      if (url.includes("html.duckduckgo.com")) return { status: 503, body: "" }; // primary blocked
      if (url.includes("lite.duckduckgo.com")) return { body: LITE_HTML }; // fallback works
      if (url.includes("real.test")) return { body: "<p>rate limiting content about token buckets</p>" };
      return undefined;
    });
    const dir = mkdtempSync(join(tmpdir(), "us-cascade-"));
    // mode topic + auto cascade; perSource 2 so the Lite results short-circuit
    // before mojeek/marginalia are queried. searxng is unconfigured (skipped).
    const r = await runGather(opts({ depth: "standard", perSource: 2, out: dir }));
    const sources = JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[];
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((s) => s.url.includes("real.test"))).toBe(true);
    expect(sources.some((s) => s.backend === "ddglite")).toBe(true);
    expect(r.manifest.notes.join(" ")).toMatch(/cascade.*ddglite/i);
    rmSync(dir, { recursive: true, force: true });
  });
});
