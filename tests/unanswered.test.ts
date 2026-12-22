// A search engine that blocks, throttles or drops a request says nothing about
// the question. Seen on 2026-12-22: DuckDuckGo served its anti-bot page under
// HTTP 202 and the run reported "DuckDuckGo returned no results".
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFailure } from "../src/backends/backoff.js";
import { ddgliteBackend } from "../src/backends/ddglite.js";
import { duckduckgoBackend } from "../src/backends/duckduckgo.js";
import { mojeekBackend } from "../src/backends/mojeek.js";
import { unanswered } from "../src/backends/registry.js";
import { wikipediaBackend } from "../src/backends/wikipedia.js";
import { buildGatherOptions, gatherReport, parseCli } from "../src/cli.js";
import { renderDossierMarkdown } from "../src/dossier.js";
import type { BackendKind, Manifest } from "../src/types.js";
import { makeCtx } from "./ctx.js";
import { installFetchMock } from "./fetchmock.js";

afterEach(() => vi.unstubAllGlobals());

const ANOMALY = `<!DOCTYPE html><html><head><title>DuckDuckGo</title></head><body><div class="anomaly-modal__mask"><div class="anomaly-modal__title">Unfortunately, bots use DuckDuckGo too.</div></div></body></html>`;
const note = (backend: string, ...notes: string[]) => ({ backend: backend as BackendKind, items: [], notes });

describe("a blocked engine is not an empty one", () => {
  for (const [name, backend] of [
    ["duckduckgo", duckduckgoBackend],
    ["ddglite", ddgliteBackend],
    ["mojeek", mojeekBackend],
  ] as const) {
    it(`${name}: an anti-bot page under a success status is a block`, async () => {
      for (const status of [200, 202]) {
        installFetchMock(() => ({ status, body: ANOMALY }));
        const r = await backend(makeCtx("token bucket"));
        expect(r.items).toEqual([]);
        expect(r.notes.join(" ")).toMatch(/blocked this client/);
        expect(r.notes.join(" ")).not.toMatch(/returned no results/);
        expect(unanswered([r]).map((u) => u.backend)).toEqual([name]);
      }
    });
    it(`${name}: a page that really has no result stays "no results"`, async () => {
      installFetchMock(() => ({ body: "<html><body>No results found for zzqx.</body></html>" }));
      const r = await backend(makeCtx("zzqx"));
      expect(r.notes.join(" ")).toMatch(/returned no results/);
      expect(unanswered([r])).toEqual([]);
    });
  }

  it("wikipedia names the tool: Wikimedia answers 429 to a browser User-Agent from a script", async () => {
    const spy = installFetchMock((url, init) => {
      const ua = (init?.headers as Record<string, string> | undefined)?.["user-agent"] ?? "";
      if (/^Mozilla/.test(ua)) return { status: 429, body: "Wikimedia Error" };
      return url.includes("/search/page")
        ? { body: JSON.stringify({ pages: [{ key: "Token_bucket", title: "Token bucket", excerpt: "x" }] }), contentType: "application/json" }
        : { body: JSON.stringify({ extract: "The token bucket is an algorithm." }), contentType: "application/json" };
    });
    const r = await wikipediaBackend(makeCtx("token bucket"));
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.text).toBe("The token bucket is an algorithm.");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("a 200 that is not JSON is a failure, never an empty answer", () => {
    expect(apiFailure("OpenAlex search", { status: 200, rateLimited: false, attempts: 1, data: "<html>moved</html>" }, "x")).toMatch(/other than its JSON/);
    expect(apiFailure("OpenAlex search", { status: 200, rateLimited: false, attempts: 1, data: { results: [] } }, "x")).toMatch(/returned nothing/);
  });
});

describe("unanswered", () => {
  it("reads every way a backend words a refusal, and none of the ways it words an empty answer", () => {
    const refused = [
      "Mojeek unreachable (status 403).",
      "Marginalia rate-limited (HTTP 429).",
      "Wikipedia search failed (status 429).",
      "Reddit search answered with a page that is not a feed (a login or challenge wall).",
      "SearXNG at http://x did not return JSON (the instance likely disables format=json).",
      "SearXNG returned no results — its upstream engines are throttling this instance, which is transient.",
      "dblp answered with an anti-bot wall (HTTP 202) — it is refusing automated clients. Search it yourself.",
      "www.dealabs.com returned a page with 0 parsable threads — markup changed?",
      "arxiv backend failed: boom",
    ];
    for (const n of refused) expect(unanswered([note("generic", n)]), n).toHaveLength(1);
    const answered = [
      "DuckDuckGo returned no results.",
      'Crossref search returned nothing for "why was my request blocked and rate-limited after it failed".',
      "SearXNG not running at http://localhost:8888 — start it with `ultrasearch searxng up`. Skipping.",
      "SearXNG disabled (--searxng off / ULTRASEARCH_SEARXNG=off). Skipping.",
      "Hacker News returned no results.",
    ];
    for (const n of answered) expect(unanswered([note("generic", n)]), n).toEqual([]);
  });

  it("does not list a backend that answered on another call of the same run", () => {
    const item = { url: "https://a.test", title: "a", backend: "mojeek", score: 1, snippet: "" } as never;
    expect(unanswered([note("mojeek", "Mojeek unreachable (status 403)."), { backend: "mojeek", items: [item], notes: [] }])).toEqual([]);
  });

  it("the empty-dossier report and DOSSIER.md say who never answered", () => {
    const manifest = {
      backendsUsed: [],
      notes: [],
      extras: [],
      question: "q",
      mode: "topic",
      unanswered: [{ backend: "mojeek", why: "Mojeek unreachable (status 403)." }],
    } as unknown as Manifest;
    const options = buildGatherOptions(parseCli(["gather", "--q", "x"]));
    const out = gatherReport({ dir: "/tmp/run", sources: [], manifest } as never, options).lines.join("\n");
    expect(out).toContain("Mojeek unreachable (status 403).");
    expect(out).toMatch(/nor conclude that nothing exists/);
    expect(renderDossierMarkdown([], manifest, "## TL;DR")).toMatch(/No answer from\*\* mojeek[\s\S]*UNKNOWN/);
  });
});
