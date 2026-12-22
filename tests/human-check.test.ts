import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gatherReport, main } from "../src/cli.js";
import { runGather } from "../src/gather.js";
import { runCheck } from "../src/check.js";
import { readDossier } from "../src/dossier.js";
import { buildReportMarkdown, renderHtml } from "../src/render.js";
import { HOST_READ_CAP, humanCheckIn, pagesToReadYourself } from "../src/human-check.js";
import { parseWebResults } from "../src/backends/websearch.js";
import type { Source } from "../src/types.js";
import { makeCtx } from "./ctx.js";

// A page that answers with a human check, read by the HOST agent's own tools and
// folded back in with `ingest --text`. The web is stubbed at the one seam every
// page read goes through (src/cache.js).

const { fetchPage, scrape, wayback } = vi.hoisted(() => ({ fetchPage: vi.fn(), scrape: vi.fn(), wayback: vi.fn() }));
vi.mock("../src/cache.js", async (original) => ({
  ...(await original<typeof import("../src/cache.js")>()),
  cachedFetchAndExtract: fetchPage,
}));
vi.mock("../src/backends/firecrawl.js", async (original) => ({
  ...(await original<typeof import("../src/backends/firecrawl.js")>()),
  scrapeViaFirecrawl: scrape,
}));
vi.mock("../src/backends/fetch.js", async (original) => ({
  ...(await original<typeof import("../src/backends/fetch.js")>()),
  rescueViaWayback: wayback,
}));

const OPEN = "https://open.test/rate-limits";
const CHECKED = "https://cf.test/rate-limits";
const GONE = "https://gone.test/rate-limits";
const LOGIN = "https://members.test/rate-limits";
const ARTICLE = "Rate limiting caps how many requests a client may make in a window, with token buckets and leaky buckets. ".repeat(12);
const PAGE = `The gateway drops every request above ninety per minute. ${"Rate limiting on this gateway counts requests per client and per window. ".repeat(10)}`;
const CHECK_TEXT = "Just a moment... Verify you are human by completing the action below. cf.test needs to review the security of your connection.";

async function web(url: string) {
  if (url === OPEN) return { text: ARTICLE, title: "Rate limits", finalUrl: url, status: 200 };
  if (url.includes("cf.test"))
    return {
      text: "",
      finalUrl: url,
      status: 403,
      note: `The browser got HTTP 403 for ${url}. cloudflare challenge — open it with \`ultrasearch browser open ${url}\` and let the human solve it`,
    };
  if (url === LOGIN) return { text: "", finalUrl: url, status: 401, note: `The browser met a login wall at ${url}` };
  return { text: "", finalUrl: url, status: 404, note: `Could not fetch ${url} (status 404).` };
}

let dir: string;
let err: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "us-check-"));
  err = [];
  for (const [m, answer] of [
    [fetchPage, web],
    [scrape, async () => ({ why: "Firecrawl is not running" })],
    [wayback, async () => undefined],
  ] as const) {
    m.mockReset();
    m.mockImplementation(answer as never);
  }
  vi.spyOn(process.stderr, "write").mockImplementation((s) => {
    err.push(String(s));
    return true;
  });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  rmSync(dir, { recursive: true, force: true });
});

async function dossier(urls = [OPEN, CHECKED, GONE, LOGIN]) {
  const { options } = makeCtx("rate limiting", {
    backends: ["host"],
    webResults: urls.map((url) => ({ url, title: "Rate limiting explained", snippet: "Rate limiting caps requests per client and window." })),
    out: dir,
    browser: "fallback",
  });
  const r = await runGather(options);
  fetchPage.mockClear();
  return { r, options };
}
const at = (url: string) => readDossier(dir).sources.find((s) => s.url === url) as Source;
const report = (body: string) => writeFileSync(join(dir, "REPORT.md"), `# R\n\n${body}\n\n## Open questions\n\nNone. [M]\n`);

describe("humanCheckIn", () => {
  it("names a human check, and nothing else that stops a reader", () => {
    expect(humanCheckIn({ note: `cloudflare challenge — open it with …` })).toBeTruthy();
    expect(humanCheckIn({ text: CHECK_TEXT })).toBeTruthy();
    expect(humanCheckIn({ note: "Could not fetch https://x.test/ (status 404)." })).toBeUndefined();
    expect(humanCheckIn({ note: "The browser met a login wall at https://x.test/" })).toBeUndefined();
    // An article ABOUT the check is an article.
    expect(humanCheckIn({ text: `Cloudflare asks visitors to verify you are human. ${ARTICLE.repeat(3)}` })).toBeUndefined();
  });
});

describe("the pages the host should read", () => {
  it("are listed apart from dead links and sign-in pages, each with one command that takes the text back", async () => {
    const { r, options } = await dossier();
    const out = gatherReport(r, options).lines.join("\n");
    const id = at(CHECKED).id;
    expect(out).toMatch(/check:\s+1 page\(s\) answered with a human check/);
    expect(out).toContain(`ultrasearch ingest --run '${dir}' --url '${CHECKED}' --text '${join(dir, `host-read-${id}.txt`)}' --as digest`);
    const block = out.slice(out.indexOf("check:"));
    expect(block).not.toContain(GONE);
    expect(block).not.toContain(`--url '${LOGIN}'`);
    // Listed once: not again in the copy-search worklist.
    expect(out.match(new RegExp(`${id} ·`, "g"))).toHaveLength(1);
  });

  it("puts the most useful first, and leaves out what the answer does not need", () => {
    const s = (n: number, over: Partial<Source> = {}) =>
      ({ id: `S${n}`, url: `https://cf.test/${n}`, title: `Page ${n}`, fullText: false, score: n / 10, ...over }) as Source;
    const sources = [s(1), s(2), s(3), s(4), s(5, { offTopic: true })];
    const notes = sources.map((x) => `cloudflare challenge — open it with \`ultrasearch browser open ${x.url}\``);
    const picked = pagesToReadYourself(dir, sources, { notes });
    expect(picked.map((p) => p.id)).toEqual(["S4", "S3", "S2"]);
    expect(picked).toHaveLength(HOST_READ_CAP);
  });

  // Recorded: a question about vitamin D offered two blocked Cochrane reviews on
  // vitamins A and C, found by an API, before the trial the agent had picked.
  it("puts a page the agent picked before a better-ranked one a backend found", () => {
    const s = (id: string, backend: string, score: number) => ({ id, url: `https://cf.test/${id}`, title: id, fullText: false, score, backend }) as Source;
    const sources = [s("S1", "crossref", 0.9), s("S16", "host", 0.4), s("S17", "host", 0.5)];
    const notes = sources.map((x) => `cloudflare challenge — open it with \`ultrasearch browser open ${x.url}\``);
    expect(pagesToReadYourself(dir, sources, { notes }).map((p) => p.id)).toEqual(["S17", "S16", "S1"]);
  });

  it("a page `fetch` was refused for a check is listed once, not again by the next command", async () => {
    await dossier([OPEN]);
    await main(["fetch", "--out", dir, "--url", CHECKED, "--browser", "fallback"]).catch(() => {});
    expect(err.join("")).toContain(`--url '${CHECKED}' --text`);
    err.length = 0;
    fetchPage.mockImplementation(async (url: string) => (url === GONE ? { text: ARTICLE, title: "T", finalUrl: url, status: 200 } : web(url)));
    await main(["ingest", "--run", dir, "--urls", GONE]);
    expect(err.join("")).not.toContain("answered with a human check");
  });
});

describe("ingest --text", () => {
  const give = async (text: string, ...flags: string[]) => {
    const f = join(dir, "page.txt");
    writeFileSync(f, text);
    await main(["ingest", "--run", dir, "--url", CHECKED, "--text", f, ...flags]).catch(() => {});
  };

  it("repairs the source in place without reading the page again, and records a verbatim read", async () => {
    await dossier();
    const { id } = at(CHECKED);
    await give(PAGE, "--as", "verbatim");
    expect(fetchPage).not.toHaveBeenCalled();
    const s = at(CHECKED);
    expect(s.id).toBe(id);
    expect(s.fullText).not.toBe(false);
    expect(s.meta).toMatchObject({ textVia: "agent", readAs: "verbatim" });
    expect(s.meta?.relayed).toBeUndefined();
  });

  it("takes the text for a digest when nothing says otherwise", async () => {
    await dossier();
    await give(PAGE);
    expect(at(CHECKED).meta).toMatchObject({ textVia: "agent", readAs: "digest", relayed: true });
  });

  it("lets the page's own words replace a digest of it, never the reverse", async () => {
    await dossier();
    await give(PAGE);
    await give(`${PAGE} Verbatim ending.`, "--as", "verbatim");
    expect(at(CHECKED).meta).toMatchObject({ readAs: "verbatim" });
    expect(at(CHECKED).meta?.relayed).toBeUndefined();
    await give("A digest of the same page. ".repeat(20));
    expect(at(CHECKED).meta).toMatchObject({ readAs: "verbatim" });
  });

  it("refuses a text that is the check itself, and does not offer the page again", async () => {
    await dossier();
    await give(
      `${CHECK_TEXT} The page could not be read beyond this security verification screen, so its content is unknown. ${"No article text was available. ".repeat(6)}`,
    );
    expect(at(CHECKED).fullText).toBe(false);
    expect(err.join("")).toMatch(/human check/);
    expect(err.join("")).not.toContain("--as digest");
  });

  it("is not a way around a sign-in page or a dead link", async () => {
    await dossier();
    const f = join(dir, "page.txt");
    writeFileSync(f, PAGE);
    for (const url of [LOGIN, GONE]) await main(["ingest", "--run", dir, "--url", url, "--text", f]).catch(() => {});
    expect(at(LOGIN).fullText).toBe(false);
    expect(at(GONE).fullText).toBe(false);
  });

  it("strips the markup of raw HTML, and what the page hides in it", async () => {
    await dossier();
    await give(
      `<!DOCTYPE html><html><head><title>T</title></head><body><article><p>${PAGE}</p></article><script>steal()</script></body></html>`,
      "--as",
      "verbatim",
    );
    const text = readFileSync(join(dir, at(CHECKED).extract), "utf8");
    expect(text).toContain("ninety per minute");
    expect(text).not.toContain("steal()");
    expect(text).not.toContain("<p>");
  });

  it("the web-results lane says it per hit, and defaults to a digest", () => {
    const hits = parseWebResults(
      JSON.stringify([
        { url: "https://a.test/", pageText: PAGE, readAs: "verbatim" },
        { url: "https://b.test/", pageText: PAGE },
        { url: "https://c.test/", pageText: PAGE, readAs: "exact" },
      ]),
    ).hits;
    expect(hits.map((h) => h.readAs)).toEqual(["verbatim", "digest", "digest"]);
  });
});

describe("a digest supports a claim, not a quotation", () => {
  const QUOTED = `The gateway "drops every request above ninety per minute" [S#].`;
  const prepare = async (as: string) => {
    await dossier();
    const f = join(dir, "page.txt");
    writeFileSync(f, PAGE);
    await main(["ingest", "--run", dir, "--url", CHECKED, "--text", f, "--as", as]);
    return at(CHECKED).id;
  };

  it("check refuses quotation marks resting on a digest only", async () => {
    const id = await prepare("digest");
    report(QUOTED.replace("S#", id));
    const r = runCheck(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(new RegExp(`digest.*${id}|${id}.*digest`));
  });

  it("the summary is held to it too", async () => {
    const id = await prepare("digest");
    report(`The gateway drops every request above ninety per minute [${id}].`);
    writeFileSync(join(dir, "SUMMARY.md"), `${QUOTED.replace("S#", id)}\n`);
    expect(runCheck(dir).ok).toBe(false);
  });

  it("passes the same claim without the quotation marks, and the quotation once a page carries it", async () => {
    const id = await prepare("digest");
    report(`The gateway drops every request above ninety per minute [${id}].`);
    expect(runCheck(dir).errors).toEqual([]);
    await main(["ingest", "--run", dir, "--url", CHECKED, "--text", join(dir, "page.txt"), "--as", "verbatim"]);
    report(QUOTED.replace("S#", id));
    expect(runCheck(dir).errors).toEqual([]);
  });

  it("the report names the sources read that way", async () => {
    const id = await prepare("digest");
    report(`The gateway drops requests above ninety per minute [${id}].`);
    const md = buildReportMarkdown(dir)
      .split("\n")
      .find((l) => l.startsWith(`- **[${id}]**`));
    expect(md).toContain("digest");
    expect(renderHtml(dir)).toContain("read as a digest");
    expect(readFileSync(join(dir, "DOSSIER.md"), "utf8")).toMatch(/digest/);
  });
});
