import { describe, expect, it } from "vitest";
import { writeFileSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { renderHtml, mdToHtml, buildReportMarkdown, writeReportMarkdown, writeHtml, loadRenderContext } from "../src/render.js";
import { writeDossier } from "../src/dossier.js";
import { runVerify, applyVerdicts } from "../src/verify.js";
import { writeFixtureDossier } from "./dossierfix.js";
import { codeMask } from "../src/claims.js";
import type { Manifest, RawSource } from "../src/types.js";

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "us-render-"));
}

function baseManifest(over: Partial<Manifest> = {}): Manifest {
  return {
    version: "1.2.0",
    question: "rate limiting",
    mode: "topic",
    depth: "deep",
    lang: "en",
    backends: ["duckduckgo"],
    backendsUsed: ["duckduckgo"],
    sourceCount: 0,
    maxSources: 60,
    builtAt: "2026-06-14T10:00:00.000Z",
    slug: "topic-rl",
    tiers: ["SUMMARY.md", "REPORT.md"],
    extras: [],
    notes: [],
    timings: {},
    ...over,
  };
}

// Fill the worklist's verdicts by sourceId and apply them.
function applyBySource(dir: string, map: Record<string, string>): void {
  const todo = JSON.parse(readFileSync(join(dir, "VERIFY.todo.json"), "utf8"));
  const pairs = todo.pairs.map((p: any) => ({ ...p, verdict: map[p.sourceId] ?? "supported", note: "" }));
  writeFileSync(join(dir, "verdicts.json"), JSON.stringify({ pairs }));
  applyVerdicts(dir, join(dir, "verdicts.json"));
}

describe("mdToHtml", () => {
  it("renders headings, lists, tables and links and collects h2 headings", () => {
    const { html, headings } = mdToHtml(`## Section One\nSome **bold** and \`code\`.\n\n- item one\n- item two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n`, "report");
    expect(html).toContain('<h2 id="report-section-one">Section One</h2>');
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<ul><li>item one</li>");
    expect(html).toContain("<table>");
    expect(headings.find((h) => h.level === 2)?.text).toBe("Section One");
  });

  it("turns [S#] into a citation anchor and [M] into a badge", () => {
    const { html } = mdToHtml("A claim [S3] and a hint [M].", "full");
    expect(html).toContain('<a class="cite" href="#src-S3"');
    expect(html).toContain('<sup class="mhint"');
  });

  it("renders a model-hint blockquote as a callout", () => {
    const { html } = mdToHtml("> [model-hint] token buckets are common", "report");
    expect(html).toContain('class="model-hint"');
    expect(html).toContain("model hint");
  });

  it("renders a fenced code block verbatim (no inline formatting inside)", () => {
    const { html } = mdToHtml("```\nconst x = **not bold**;\n```", "report");
    expect(html).toContain("<pre><code>");
    expect(html).toContain("const x = **not bold**;"); // asterisks stay literal
    expect(html).not.toContain("<strong>");
  });

  it("renders a horizontal rule, an ordered list, and underscore emphasis", () => {
    const { html } = mdToHtml("intro\n\n---\n\n1. first\n2. second\n\nan _emphasized_ word", "report");
    expect(html).toContain("<hr>");
    expect(html).toContain("<ol><li>first</li><li>second</li></ol>");
    expect(html).toContain("<em>emphasized</em>");
  });

  it("renders a plain (non-hint) blockquote without the callout class", () => {
    const { html } = mdToHtml("> just a normal quotation here", "report");
    expect(html).toContain("<blockquote>just a normal quotation here</blockquote>");
    expect(html).not.toContain("model-hint");
  });
});

describe("renderHtml", () => {
  it("produces a self-contained page with TOC, citations and sources, no external assets", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(join(dir, "REPORT.md"), `# Rate limiting\n## How it works\nA token bucket refills at a steady rate [S1] and bursts up to its size [S2].`);
    const html = renderHtml(dir);

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain("<style>");
    expect(html).not.toMatch(/<script\s+src=/i);
    expect(html).not.toMatch(/<link\s+href=/i);
    expect(html).toContain("<nav>");
    expect(html).toContain('href="#src-S1"');
    expect(html).toContain('id="src-S1"');
    expect(html).toContain("Rate limiting");
    rmSync(dir, { recursive: true, force: true });
  });

  it("flags a source no report tier cites as uncited (HTML)", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 3);
    writeFileSync(join(dir, "REPORT.md"), `# R\n## How it works\nA token bucket refills at a steady rate [S1] and bursts up to size [S2].`);
    const html = renderHtml(dir);
    // S3 is never cited → its <li> is marked uncited; S1/S2 are not.
    expect(html).toMatch(/id="src-S3"[^>]*class="[^"]*s-uncited/);
    expect(html).toContain("chip-uncited");
    expect(html).not.toMatch(/id="src-S1"[^>]*class="[^"]*s-uncited/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("does not mark anything uncited before any report tier cites a source", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(join(dir, "REPORT.md"), `# R\nNothing cited yet in this draft.`);
    const html = renderHtml(dir);
    // the CSS rule mentions the class names; assert no <li> carries it and no
    // chip is actually rendered in the sources list
    expect(html).not.toMatch(/<li[^>]*class="[^"]*s-uncited/);
    expect(html).not.toMatch(/class="chip-uncited"[^>]*>uncited</);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("buildReportMarkdown / writeReportMarkdown", () => {
  it("assembles a title, the tiers, and a Sources appendix into one markdown doc", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(join(dir, "SUMMARY.md"), "TL;DR about rate limiting [S1].");
    writeFileSync(join(dir, "REPORT.md"), "# Rate limiting\n## How it works\nToken bucket refills [S1].");
    const md = buildReportMarkdown(dir);
    expect(md).toMatch(/^# /); // a title heading
    expect(md).toContain("## Summary");
    expect(md).toContain("## Report");
    expect(md).toContain("Token bucket refills [S1].");
    expect(md).toContain("## Sources");
    expect(md).toContain("**[S1]**");
    rmSync(dir, { recursive: true, force: true });
  });

  it("marks an uncited source in the markdown appendix", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 3);
    writeFileSync(join(dir, "REPORT.md"), "# Rate limiting\n## How it works\nToken bucket refills [S1] and leaky bucket smooths [S2].");
    const md = buildReportMarkdown(dir);
    expect(md).toMatch(/\*\*\[S3\]\*\*.*· uncited/);
    expect(md).not.toMatch(/\*\*\[S1\]\*\*.*· uncited/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes index.md to the dossier directory (not report.md — avoids clobbering REPORT.md)", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 1);
    const path = writeReportMarkdown(dir);
    expect(path).toMatch(/index\.md$/);
    expect(readFileSync(path, "utf8")).toContain("## Sources");
    rmSync(dir, { recursive: true, force: true });
  });

  it("includes a verification table when VERIFY.json exists", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(join(dir, "REPORT.md"), "# R\n## A\nA grounded claim about token buckets and request bursts here [S1].");
    runVerify(dir);
    applyBySource(dir, { S1: "supported" });
    const md = buildReportMarkdown(dir);
    expect(md).toContain("## Verification");
    expect(md).toMatch(/\| Claim \| Source \| Verdict \| Note \|/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("skips an empty tier file and shows lang/region in the meta line", () => {
    const dir = scratch();
    writeDossier(
      dir,
      [{ url: "https://a.test/1", title: "A", backend: "duckduckgo", score: 1, snippet: "a", text: "alpha body" }],
      baseManifest({ region: "us", sourceCount: 1 }),
      "## T",
    );
    writeFileSync(join(dir, "SUMMARY.md"), "   \n"); // whitespace-only → skipped
    writeFileSync(join(dir, "REPORT.md"), "# R\nA claim [S1].");
    const md = buildReportMarkdown(dir);
    expect(md).not.toContain("## Summary"); // empty tier dropped
    expect(md).toContain("## Report");
    expect(md).toContain("lang en/us");
    rmSync(dir, { recursive: true, force: true });
  });

  it("shows a placeholder when the dossier has no sources", () => {
    const dir = scratch();
    writeDossier(dir, [], baseManifest({ sourceCount: 0 }), "## T");
    writeFileSync(join(dir, "REPORT.md"), "# R\nNothing grounded yet.");
    const md = buildReportMarkdown(dir);
    expect(md).toContain("_No sources in this dossier yet._");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("renderHtml — deep-research enrichment", () => {
  it("tints citations by verdict and renders a verification section when VERIFY.json exists", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(
      join(dir, "REPORT.md"),
      "# R\n## A\nA grounded claim about token buckets and request bursts here [S1].\n## B\nAnother grounded claim about leaky buckets and steady rates here [S2].",
    );
    runVerify(dir);
    applyBySource(dir, { S1: "supported", S2: "refuted" });
    const html = renderHtml(dir);
    expect(html).toContain('id="verification"');
    expect(html).toContain('class="cite v-supported" href="#src-S1"');
    expect(html).toContain('class="cite v-refuted" href="#src-S2"');
    expect(html).toMatch(/vbadge v-refuted/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("renders a Contradictions panel when a claim's cited sources disagree", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(join(dir, "REPORT.md"), "# R\n## A\nA grounded claim about token buckets and bursts citing both sources here [S1][S2].");
    runVerify(dir);
    applyBySource(dir, { S1: "supported", S2: "refuted" });
    const html = renderHtml(dir);
    expect(html).toContain('id="contradictions"');
    expect(html).toContain("Contradictions");
    // the top callout points at the data-driven panel
    expect(html).toContain('href="#contradictions"');
    rmSync(dir, { recursive: true, force: true });
  });

  it("renders the sub-question tree from a merge manifest + provenance", () => {
    const dir = scratch();
    const raws: RawSource[] = [
      {
        url: "https://a.test/1",
        title: "A",
        backend: "duckduckgo",
        score: 1,
        snippet: "a",
        text: "alpha",
        meta: { provenance: [{ subQuestion: "facet alpha", runDir: "r1" }] },
      },
      {
        url: "https://b.test/2",
        title: "B",
        backend: "duckduckgo",
        score: 0.5,
        snippet: "b",
        text: "beta",
        meta: { provenance: [{ subQuestion: "facet beta", runDir: "r2" }] },
      },
    ];
    writeDossier(
      dir,
      raws,
      baseManifest({
        subQuestions: [
          { id: "Q1", question: "facet alpha" },
          { id: "Q2", question: "facet beta" },
        ],
      }),
      "## TL;DR\n## Sources",
    );
    writeFileSync(join(dir, "REPORT.md"), "# R\nA grounded claim about the first facet here [S1].");
    const html = renderHtml(dir);
    expect(html).toContain('id="subquestions"');
    expect(html).toContain("facet alpha");
    expect(html).toContain("facet beta");
    rmSync(dir, { recursive: true, force: true });
  });

  it("marks a sub-question that surfaced no sources with a (no sources) placeholder", () => {
    const dir = scratch();
    const raws: RawSource[] = [
      {
        url: "https://a.test/1",
        title: "A",
        backend: "duckduckgo",
        score: 1,
        snippet: "a",
        text: "alpha",
        meta: { provenance: [{ subQuestion: "facet alpha", runDir: "r1" }] },
      },
    ];
    writeDossier(
      dir,
      raws,
      baseManifest({
        subQuestions: [
          { id: "Q1", question: "facet alpha" },
          { id: "Q2", question: "facet with nothing" }, // no source cites this facet
        ],
      }),
      "## TL;DR\n## Sources",
    );
    writeFileSync(join(dir, "REPORT.md"), "# R\nA grounded claim about the first facet here [S1].");
    const html = renderHtml(dir);
    expect(html).toContain("(no sources)");
    rmSync(dir, { recursive: true, force: true });
  });

  it("renders citations exactly as before when there is no VERIFY.json (back-compat)", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 2);
    writeFileSync(join(dir, "REPORT.md"), "# R\nA grounded factual claim about request windows here [S1].");
    const html = renderHtml(dir);
    expect(html).toContain('<a class="cite" href="#src-S1"');
    expect(html).not.toContain('class="cite v-'); // no verdict-tinted citations
    expect(html).not.toContain('id="verification"');
    expect(html).not.toContain('id="subquestions"');
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("loadRenderContext", () => {
  // The shared context must be a pure refactor: the ctx form and the dir form
  // have to produce the exact same bytes, for HTML and for markdown.
  function fullDossier(): string {
    const dir = scratch();
    writeFixtureDossier(dir, 3);
    writeFileSync(join(dir, "SUMMARY.md"), "## TL;DR\nA short summary about request windows citing [S1].\n");
    writeFileSync(join(dir, "REPORT.md"), "# R\nA grounded factual claim about request windows here [S2].\n");
    writeFileSync(join(dir, "glossary.md"), "## Terms\n- **window**: a period of time, see [S1].\n");
    runVerify(dir);
    applyBySource(dir, { S1: "supported", S2: "partial", S3: "supported" });
    return dir;
  }

  it("renders byte-identical HTML and markdown from a context and from a directory", () => {
    const dir = fullDossier();
    const ctx = loadRenderContext(dir);
    expect(renderHtml(ctx)).toBe(renderHtml(dir));
    expect(buildReportMarkdown(ctx)).toBe(buildReportMarkdown(dir));
    rmSync(dir, { recursive: true, force: true });
  });

  it("collects the sources cited across every present tier", () => {
    const dir = fullDossier();
    const ctx = loadRenderContext(dir);
    expect(ctx.dir).toBe(dir);
    expect(ctx.tiers.map((t) => t.tier.file)).toEqual(["SUMMARY.md", "REPORT.md", "glossary.md"]);
    expect([...ctx.cited].sort()).toEqual(["S1", "S2"]);
    expect(ctx.verify?.pairs).toBeGreaterThan(0);
    expect(ctx.sources).toHaveLength(3);
    expect(ctx.manifest.question).toBe("what is rate limiting");
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes the same bytes whether the writers get a context or a directory", () => {
    const dir = fullDossier();
    const ctx = loadRenderContext(dir);
    const htmlA = readFileSync(writeHtml(ctx, join(dir, "a.html")), "utf8");
    const htmlB = readFileSync(writeHtml(dir, join(dir, "b.html")), "utf8");
    expect(htmlA).toBe(htmlB);
    const mdA = readFileSync(writeReportMarkdown(ctx, join(dir, "a.md")), "utf8");
    const mdB = readFileSync(writeReportMarkdown(dir, join(dir, "b.md")), "utf8");
    expect(mdA).toBe(mdB);
    // The default output paths still come from the dossier directory.
    expect(writeHtml(ctx)).toBe(join(dir, "index.html"));
    expect(writeReportMarkdown(ctx)).toBe(join(dir, "index.md"));
    rmSync(dir, { recursive: true, force: true });
  });

  it("has no tiers, no citations and no verify record on a bare dossier", () => {
    const dir = scratch();
    writeFixtureDossier(dir, 1);
    const ctx = loadRenderContext(dir);
    expect(ctx.tiers).toEqual([]);
    expect(ctx.cited.size).toBe(0);
    expect(ctx.verify).toBeUndefined();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("mdToHtml — audit regressions", () => {
  it("terminates on an empty heading, a bare hash and CRLF input", () => {
    // Each of these used to stall the block loop: the paragraph rule refused the
    // line the heading/fence rule had also refused, so the cursor never moved.
    expect(mdToHtml("Intro.\n\n# \n\nAfter.", "t").html).toContain("<p>After.</p>");
    expect(mdToHtml("#\r\n\r\nAfter.\r\n", "t").html).toContain("<p>After.</p>");
    const crlf = mdToHtml("Text.\r\n\r\n```\r\ncode [S1]\r\n```\r\n\r\n## Title\r\n", "t");
    expect(crlf.html).toContain("<pre><code>code [S1]</code></pre>");
    expect(crlf.headings).toEqual([{ level: 2, text: "Title", id: "t-title" }]);
    expect(crlf.html).not.toContain("\r");
  });

  it("closes a fence where check closes it, never earlier", () => {
    // check masks all five lines as code (a 4-backtick fence is closed only by
    // 4+ backticks). Rendering the inner line as prose would show a reader a
    // claim the grounding gate never scored.
    const md = ["````", "```", "Drug X cures 99% of patients.", "```", "````", "", "Real prose."].join("\n");
    const { html } = mdToHtml(md, "t");
    expect(codeMask(md.split("\n")).slice(0, 5)).toEqual([true, true, true, true, true]);
    expect(html).toContain("<pre><code>```\nDrug X cures 99% of patients.\n```</code></pre>");
    expect(html).not.toContain("<p>Drug X");
    expect(html).toContain("<p>Real prose.</p>");
    // A fence line with an info string does not close an open block either.
    const info = mdToHtml(["```", "```python", "still code", "```", "after"].join("\n"), "t").html;
    expect(info).toContain("<pre><code>```python\nstill code</code></pre>");
    expect(info).toContain("<p>after</p>");
  });

  it("keeps a trailing hash that belongs to the heading text", () => {
    expect(mdToHtml("## Why C#", "t").headings[0]!.text).toBe("Why C#");
    expect(mdToHtml("## Closed ##", "t").headings[0]!.text).toBe("Closed");
  });
});

describe("renderHtml — untrusted values never reach the markup raw", () => {
  it("escapes a verdict's source id and verdict, and a source's id, backend and domain", () => {
    const dir = scratch();
    try {
      const sources = writeFixtureDossier(dir, 1);
      const tampered = [{ ...sources[0]!, id: `S1"><i>`, backend: "<b>be</b>", domain: "<u>dom</u>", url: "javascript:alert(1)" }];
      writeFileSync(join(dir, "sources.json"), JSON.stringify(tampered));
      writeFileSync(join(dir, "REPORT.md"), "A claim. [S1]\n");
      writeFileSync(
        join(dir, "VERIFY.json"),
        JSON.stringify({
          ok: true,
          pairs: 1,
          adjudicated: 1,
          supported: 1,
          partial: 0,
          refuted: 0,
          unsupported: 0,
          failures: [],
          unadjudicated: [],
          verdicts: [{ claimId: "C1", sourceId: `x"><img src=x onerror=alert(1)>`, verdict: `supported" onmouseover="x`, claim: "A claim.", note: "" }],
        }),
      );
      const html = renderHtml(dir);
      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain(`onmouseover="x"`);
      expect(html).not.toContain(`S1"><i>`);
      expect(html).not.toContain("<b>be</b>");
      expect(html).not.toContain("<u>dom</u>");
      expect(html).not.toContain(`href="javascript:`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the verification badge", () => {
  const badges = (dir: string) =>
    [renderHtml(dir), buildReportMarkdown(dir)].map(
      (out) => /<span class="vbadge v-[a-z]+">[^<]*(?:grounded|verified|judged)[^<]*<\/span>|\*\*[^*]*(?:grounded|judged)[^*]*\*\*/.exec(out)?.[0] ?? "",
    );

  it("says grounded only when every claim was judged, on the text the report has now", () => {
    const dir = mkdtempSync(join(tmpdir(), "us-badge-"));
    try {
      writeFixtureDossier(dir, 2);
      const report = "# Report\n\nRate limiting restricts requests. [S1]\n\nA token bucket allows bursts. [S2]\n";
      writeFileSync(join(dir, "REPORT.md"), report);
      runVerify(dir);
      applyVerdicts(dir, join(dir, "VERIFY.todo.json"));
      for (const badge of badges(dir)) expect(badge).toContain("2 claim(s) not judged");
      applyBySource(dir, {});
      for (const badge of badges(dir)) expect(badge).toContain("grounded");
      writeFileSync(join(dir, "REPORT.md"), report.replace("restricts requests", "never restricts requests"));
      for (const badge of badges(dir)) expect(badge).toContain("1 claim(s) not judged");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
