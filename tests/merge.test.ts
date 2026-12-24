import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeDossier } from "../src/dossier.js";
import { runMerge } from "../src/merge.js";
import { runCheck } from "../src/check.js";
import type { Manifest, RawSource } from "../src/types.js";

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "us-merge-"));
}

// A real sub-dossier (proper 3-line extract headers) for one sub-question.
function subDossier(dir: string, question: string, raws: RawSource[], builtAt = "2026-06-14T10:00:00.000Z", depth: Manifest["depth"] = "deep"): void {
  const manifest: Manifest = {
    version: "1.2.0",
    question,
    mode: "topic",
    depth,
    lang: "en",
    backends: ["duckduckgo"],
    backendsUsed: ["duckduckgo"],
    sourceCount: raws.length,
    maxSources: 60,
    builtAt,
    slug: "sub",
    tiers: ["SUMMARY.md", "REPORT.md"],
    extras: [],
    notes: [],
    timings: {},
  };
  writeDossier(dir, raws, manifest, "## TL;DR\n## Sources");
}

// > 500 chars so SimHash near-duplicate detection engages.
function longText(seed: string): string {
  return (seed + " ").repeat(120);
}

describe("runMerge", () => {
  it("produces stable S# ids: merging the same inputs twice is byte-identical", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    subDossier(d1, "facet one", [
      { url: "https://a.test/x", title: "X", backend: "duckduckgo", score: 1, snippet: "x", text: longText("alpha unique one") },
      { url: "https://b.test/y", title: "Y", backend: "duckduckgo", score: 0.5, snippet: "y", text: longText("beta unique two") },
    ]);
    subDossier(d2, "facet two", [{ url: "https://c.test/z", title: "Z", backend: "wikipedia", score: 1, snippet: "z", text: longText("gamma unique three") }]);
    const m1 = join(root, "m1");
    const m2 = join(root, "m2");
    runMerge({ runs: [d1, d2], master: m1, question: "Q" });
    runMerge({ runs: [d1, d2], master: m2, question: "Q" });
    expect(readFileSync(join(m1, "sources.json"), "utf8")).toBe(readFileSync(join(m2, "sources.json"), "utf8"));
    rmSync(root, { recursive: true, force: true });
  });

  it("collapses a URL surfaced by two sub-questions and records both in provenance", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    const shared: RawSource = {
      url: "https://shared.test/page",
      title: "Shared",
      backend: "duckduckgo",
      score: 1,
      snippet: "s",
      text: longText("shared content here"),
    };
    subDossier(d1, "first sub-question", [
      shared,
      { url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 0.5, snippet: "a", text: longText("alpha distinct apple orchard meadow") },
    ]);
    subDossier(d2, "second sub-question", [
      shared,
      { url: "https://b.test/2", title: "B", backend: "duckduckgo", score: 0.5, snippet: "b", text: longText("beta separate zebra mountain river") },
    ]);
    const m = join(root, "m");
    runMerge({ runs: [d1, d2], master: m, question: "Q" });
    const sources = JSON.parse(readFileSync(join(m, "sources.json"), "utf8"));
    expect(sources.length).toBe(3); // shared collapses 4 → 3
    const sharedSrc = sources.find((s: any) => s.url === "https://shared.test/page");
    expect(sharedSrc.meta.provenance.map((p: any) => p.subQuestion).sort()).toEqual(["first sub-question", "second sub-question"]);
    rmSync(root, { recursive: true, force: true });
  });

  it("collapses two URLs that share a DOI via identityKey", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    subDossier(d1, "q1", [
      {
        url: "https://arxiv.org/abs/1234.5678",
        title: "Paper",
        backend: "arxiv",
        score: 1,
        snippet: "p",
        text: longText("paper text alpha"),
        meta: { doi: "10.1000/xyz" },
      },
    ]);
    subDossier(d2, "q2", [
      {
        url: "https://doi.org/10.1000/xyz",
        title: "Landing",
        backend: "crossref",
        score: 1,
        snippet: "p",
        text: longText("paper text beta"),
        meta: { doi: "10.1000/xyz" },
      },
    ]);
    const m = join(root, "m");
    runMerge({ runs: [d1, d2], master: m, question: "Q" });
    const sources = JSON.parse(readFileSync(join(m, "sources.json"), "utf8"));
    expect(sources.length).toBe(1);
    rmSync(root, { recursive: true, force: true });
  });

  it("collapses near-duplicate (syndicated) content across different URLs", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    const body = longText("the leaky bucket algorithm smooths bursty traffic into a steady rate");
    subDossier(d1, "q1", [{ url: "https://site1.test/article", title: "Orig", backend: "duckduckgo", score: 1, snippet: "o", text: body }]);
    subDossier(d2, "q2", [{ url: "https://site2.test/mirror", title: "Mirror", backend: "duckduckgo", score: 1, snippet: "m", text: body }]);
    const m = join(root, "m");
    runMerge({ runs: [d1, d2], master: m, question: "Q" });
    const sources = JSON.parse(readFileSync(join(m, "sources.json"), "utf8"));
    expect(sources.length).toBe(1);
    rmSync(root, { recursive: true, force: true });
  });

  it("round-trips extract text through the master dossier", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    subDossier(d1, "q1", [
      { url: "https://rt.test/p", title: "RT", backend: "duckduckgo", score: 1, snippet: "rt", text: longText("round trip body content alpha") },
    ]);
    const m = join(root, "m");
    runMerge({ runs: [d1], master: m, question: "Q" });
    const masterExtract = readFileSync(join(m, "sources", "S1.md"), "utf8");
    expect(masterExtract).toContain("round trip body content alpha");
    rmSync(root, { recursive: true, force: true });
  });

  it("yields a master dossier a grounded report passes check against", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    subDossier(d1, "q1", [
      { url: "https://x.test/1", title: "One", backend: "duckduckgo", score: 1, snippet: "one", text: longText("one body content") },
      { url: "https://x.test/2", title: "Two", backend: "duckduckgo", score: 0.5, snippet: "two", text: longText("two body content") },
    ]);
    const m = join(root, "m");
    const r = runMerge({ runs: [d1], master: m, question: "Q" });
    expect(r.sources.length).toBe(2);
    writeFileSync(
      join(m, "REPORT.md"),
      "# R\n## TL;DR\nA substantive grounded claim about the first matter here [S1].\n## More\nAnother substantive grounded claim about the second matter here [S2].",
    );
    expect(runCheck(m).ok).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });

  it("carries the snippet-only (fullText:false) flag through into the master dossier", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    subDossier(d1, "q1", [
      { url: "https://full.test/p", title: "Full", backend: "duckduckgo", score: 1, snippet: "f", text: longText("full text alpha"), fullText: true },
      { url: "https://thin.test/p", title: "Thin", backend: "duckduckgo", score: 0.5, snippet: "only a snippet", text: "only a snippet", fullText: false },
    ]);
    const m = join(root, "m");
    runMerge({ runs: [d1], master: m, question: "Q" });
    const sources = JSON.parse(readFileSync(join(m, "sources.json"), "utf8"));
    const thin = sources.find((s: any) => s.url === "https://thin.test/p");
    const full = sources.find((s: any) => s.url === "https://full.test/p");
    expect(thin.fullText).toBe(false); // flag survives merge
    expect(full.fullText).toBeUndefined(); // full-text source stays unmarked (byte-identical)
    expect(readFileSync(join(m, "DOSSIER.md"), "utf8")).toMatch(/snippet only/i);
    rmSync(root, { recursive: true, force: true });
  });

  it("carries mergedFrom + subQuestions in the master manifest", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    subDossier(d1, "alpha facet", [{ url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 1, snippet: "a", text: longText("a content") }]);
    subDossier(d2, "beta facet", [{ url: "https://b.test/1", title: "B", backend: "duckduckgo", score: 1, snippet: "b", text: longText("b content") }]);
    const m = join(root, "m");
    runMerge({ runs: [d1, d2], master: m, question: "Q" });
    const manifest = JSON.parse(readFileSync(join(m, "manifest.json"), "utf8"));
    expect(manifest.mergedFrom).toEqual([d1, d2]);
    expect(manifest.subQuestions.map((s: any) => s.question)).toEqual(["alpha facet", "beta facet"]);
    rmSync(root, { recursive: true, force: true });
  });

  it("writes refs.bib and honors the --mode override for a research-mode merge", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    subDossier(d1, "q1", [
      {
        url: "https://arxiv.org/abs/2201.00001",
        title: "A Paper",
        backend: "arxiv",
        score: 1,
        snippet: "p",
        text: longText("paper body content"),
        meta: { doi: "10.1/bib", authors: ["Jane Doe"], year: 2022 },
      },
    ]);
    const m = join(root, "m");
    const r = runMerge({ runs: [d1], master: m, question: "Q", mode: "research" });
    expect(r.manifest.mode).toBe("research"); // override wins over the sub-dossier's "topic"
    const bib = readFileSync(join(m, "refs.bib"), "utf8"); // research extras include bibtex
    expect(bib).toMatch(/@\w+\{/);
    rmSync(root, { recursive: true, force: true });
  });

  it("falls back to the first sub-dossier's question when --q is omitted", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    subDossier(d1, "the umbrella question", [
      { url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 1, snippet: "a", text: longText("a content") },
    ]);
    const m = join(root, "m");
    const r = runMerge({ runs: [d1], master: m });
    expect(r.manifest.question).toBe("the umbrella question");
    rmSync(root, { recursive: true, force: true });
  });

  it("pins the master builtAt to the latest input dossier for reproducibility", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    subDossier(
      d1,
      "early",
      [{ url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 1, snippet: "a", text: longText("a content") }],
      "2026-01-01T00:00:00.000Z",
    );
    subDossier(
      d2,
      "late",
      [{ url: "https://b.test/1", title: "B", backend: "duckduckgo", score: 1, snippet: "b", text: longText("b content") }],
      "2026-09-09T00:00:00.000Z",
    );
    const m = join(root, "m");
    runMerge({ runs: [d1, d2], master: m, question: "Q" });
    const manifest = JSON.parse(readFileSync(join(m, "manifest.json"), "utf8"));
    expect(manifest.builtAt).toBe("2026-09-09T00:00:00.000Z");
    rmSync(root, { recursive: true, force: true });
  });

  it("stamps the master manifest with the sub-dossiers' ACTUAL depth (a standard fan-out stays standard)", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    subDossier(
      d1,
      "q one",
      [{ url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 1, snippet: "a", text: longText("a content") }],
      undefined,
      "standard",
    );
    subDossier(
      d2,
      "q two",
      [{ url: "https://b.test/1", title: "B", backend: "duckduckgo", score: 1, snippet: "b", text: longText("b content") }],
      undefined,
      "standard",
    );
    const m = join(root, "m");
    const r = runMerge({ runs: [d1, d2], master: m, question: "Q" });
    expect(r.manifest.depth).toBe("standard");
    expect(JSON.parse(readFileSync(join(m, "manifest.json"), "utf8")).depth).toBe("standard");
    rmSync(root, { recursive: true, force: true });
  });

  it("mixed input depths stamp the deepest; a depth-less (pre-field) input falls back to deep", () => {
    const root = scratch();
    const d1 = join(root, "r1");
    const d2 = join(root, "r2");
    subDossier(
      d1,
      "q one",
      [{ url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 1, snippet: "a", text: longText("a content") }],
      undefined,
      "standard",
    );
    subDossier(
      d2,
      "q two",
      [{ url: "https://b.test/1", title: "B", backend: "duckduckgo", score: 1, snippet: "b", text: longText("b content") }],
      undefined,
      "deep",
    );
    const mixed = join(root, "m1");
    expect(runMerge({ runs: [d1, d2], master: mixed, question: "Q" }).manifest.depth).toBe("deep");
    // strip depth from d1's manifest (an old, pre-field sub-dossier)
    const manifestPath = join(d1, "manifest.json");
    const old = JSON.parse(readFileSync(manifestPath, "utf8"));
    delete old.depth;
    writeFileSync(manifestPath, JSON.stringify(old, null, 2));
    const legacy = join(root, "m2");
    expect(runMerge({ runs: [d1], master: legacy, question: "Q" }).manifest.depth).toBe("deep");
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps the text of a page one sub-question read, though another had only its snippet", () => {
    const root = scratch();
    const [d1, d2] = [join(root, "r1"), join(root, "r2")] as const;
    const page = { url: "https://shared.test/page", title: "Shared", backend: "duckduckgo" as const, score: 1, snippet: "s" };
    subDossier(d1, "refused here", [{ ...page, text: "s", fullText: false, meta: { year: 2026 } }]);
    subDossier(d2, "read here", [{ ...page, text: longText("the whole article") }]);
    for (const runs of [
      [d1, d2],
      [d2, d1],
    ]) {
      const m = join(root, `m-${runs[0] === d1 ? 1 : 2}`);
      const { sources } = runMerge({ runs, master: m, question: "Q" });
      expect(sources).toHaveLength(1);
      expect(sources[0]!.fullText).toBeUndefined();
      expect(sources[0]!.meta).toMatchObject({ year: 2026, foundBy: 2, provenance: [{ runDir: d1 }, { runDir: d2 }] });
      expect(readFileSync(join(m, "sources", "S1.md"), "utf8")).toContain("the whole article");
    }
    rmSync(root, { recursive: true, force: true });
  });
});
