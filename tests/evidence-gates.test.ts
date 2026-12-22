// The defects an independent review found on 2026-12-22, each driven the way an
// agent runs it: a wrong or unsupported claim must never pass, a failed run must
// not cost the evidence an earlier one read, and nothing secret is printed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isPlainGap } from "../src/answer.js";
import { ddgliteBackend } from "../src/backends/ddglite.js";
import { duckduckgoBackend } from "../src/backends/duckduckgo.js";
import { mojeekBackend } from "../src/backends/mojeek.js";
import { searxngBackend } from "../src/backends/searxng.js";
import { standardsBackend } from "../src/backends/standards.js";
import { runCheck } from "../src/check.js";
import { COMMANDS, main } from "../src/cli.js";
import { readDossier, renderDossierMarkdown } from "../src/dossier.js";
import { callTool } from "../src/mcp/handlers.js";
import { runMerge } from "../src/merge.js";
import { runRefcheck } from "../src/refcheck/index.js";
import type { Backend, Manifest, Source } from "../src/types.js";
import { applyVerdicts, runVerify } from "../src/verify.js";
import { makeCtx } from "./ctx.js";
import { writeFixtureDossier } from "./dossierfix.js";
import { installFetchMock, type Router } from "./fetchmock.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "us-gates-"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

/** `ultrasearch …argv` in-process: what it prints, and the code it exits with. */
async function cli(...argv: string[]): Promise<{ out: string; err: string; code: number }> {
  const said = { out: "", err: "" };
  const spies = [
    vi.spyOn(process.stdout, "write").mockImplementation(((c: unknown) => {
      said.out += String(c);
      return true;
    }) as never),
    vi.spyOn(process.stderr, "write").mockImplementation(((c: unknown) => {
      said.err += String(c);
      return true;
    }) as never),
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit:${code ?? 0}`);
    }) as never),
  ];
  const before = process.exitCode;
  process.exitCode = undefined;
  let code: number | undefined;
  try {
    await main(argv);
  } catch (e) {
    const m = /^exit:(\d+)$/.exec((e as Error).message);
    code = m ? Number(m[1]) : 1; // main().catch turns any other error into exit 1
    if (!m) said.err += (e as Error).message;
  }
  code ??= (process.exitCode as number | undefined) ?? 0;
  process.exitCode = before;
  for (const s of spies) s.mockRestore();
  return { ...said, code };
}

const page = (title: string, sentence: string): string => `<title>${title}</title><main><h1>${title}</h1><p>${`${sentence} `.repeat(12)}</p></main>`;
const JACKET = page("Blue jacket", "The blue jacket is made of wool and costs 120 euros in this shop.");
const down: Router = () => ({ status: 503, body: "unavailable" });
const hitsFile = (name: string, hits: object[]): string => {
  const f = join(dir, name);
  writeFileSync(f, JSON.stringify(hits));
  return f;
};
const gather = (out: string, hits: string, ...more: string[]) =>
  cli("gather", "--q", "blue jacket", "--backends", "host", "--web-results", hits, "--no-cache", "--browser", "off", "--out", out, ...more);
/** Every file under a directory with its content: equal before and after means nothing was touched. */
function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(root, { recursive: true }) as string[])
    if (statSync(join(root, name)).isFile()) out[name] = readFileSync(join(root, name), "utf8");
  return out;
}

describe("a failed retrieval leaves the previous dossier as it was", () => {
  const run = () => join(dir, "run");
  const first = async () => {
    installFetchMock(() => ({ body: JACKET }));
    expect((await gather(run(), hitsFile("a.json", [{ url: "https://shop.test/a", title: "Blue jacket" }]))).code).toBe(0);
    return snapshot(run());
  };

  for (const [what, hit] of [
    ["found nothing", { url: "https://shop.test/b", title: "Blue jacket" }],
    ["has only a search snippet", { url: "https://shop.test/b", title: "Blue jacket", snippet: "A blue jacket, made of linen, at a low price in our shop." }],
  ] as const) {
    it(`keeps it when the new run ${what}`, async () => {
      const before = await first();
      installFetchMock(down);
      const r = await gather(run(), hitsFile("b.json", [hit]));
      expect(r.code).toBe(1);
      expect(snapshot(run())).toEqual(before);
      expect(r.err).toMatch(/left as it was: 1 source\(s\) on "blue jacket"/);
      // What an agent runs next takes a new id instead of writing over S1.
      installFetchMock(() => ({ body: page("Hemp", "Hemp is a fibre grown in France and woven into coats.") }));
      await cli("ingest", "--run", run(), "--urls", "https://hemp.test/", "--no-cache", "--browser", "off");
      expect(readDossier(run()).sources.map((s) => [s.id, s.url])).toEqual([
        ["S1", "https://shop.test/a"],
        ["S2", "https://hemp.test/"],
      ]);
      expect(readFileSync(join(run(), "sources/S1.md"), "utf8")).toContain("made of wool");
    });
  }

  it("says so in JSON too", async () => {
    await first();
    installFetchMock(down);
    const r = await gather(run(), hitsFile("b.json", [{ url: "https://shop.test/b" }]), "--json");
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out).kept).toEqual({ sources: 1, question: "blue jacket" });
  });

  it("still replaces it when the new run reads a page", async () => {
    await first();
    await gather(run(), hitsFile("b.json", [{ url: "https://shop.test/b" }]));
    expect(readDossier(run()).sources.map((s) => s.url)).toEqual(["https://shop.test/b"]);
  });

  it("merge: sub-dossiers without a page do not empty the master", async () => {
    const master = join(dir, "master");
    writeFixtureDossier(master, 2);
    const empty = join(dir, "q1");
    writeFixtureDossier(empty, 0);
    const before = snapshot(master);
    expect(runMerge({ runs: [empty], master }).sources).toEqual([]);
    expect(snapshot(master)).toEqual(before);
    expect((await cli("merge", "--runs", empty, "--master", master)).code).toBe(1);
  });

  it("lookup: sources whose manifest is gone are not replaced by an empty dossier", async () => {
    writeFixtureDossier(dir, 2);
    rmSync(join(dir, "manifest.json"));
    installFetchMock(() => ({ body: JACKET }));
    expect((await cli("lookup", "--run", dir, "--q", "blue jacket", "--urls", "https://shop.test/a", "--no-cache", "--browser", "off")).code).toBe(1);
    expect(JSON.parse(readFileSync(join(dir, "sources.json"), "utf8"))).toHaveLength(2);
  });

  it("refcheck: an outage neither replaces the last check nor calls the references unresolved", async () => {
    const refs = join(dir, "refs.txt");
    writeFileSync(refs, "1. Dean J, Ghemawat S. MapReduce: simplified data processing on large clusters. Commun ACM. 2008;51(1):107-13.\n");
    const out = join(dir, "check");
    installFetchMock(down);
    const r = await cli("refcheck", "--refs", refs, "--out", out);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/INCOMPLETE: .*PubMed.*may exist/);
    expect(readFileSync(join(out, "REFCHECK.md"), "utf8")).toMatch(/\*\*Incomplete:\*\*/);
    const before = snapshot(out);
    await expect(runRefcheck({ refs, out })).rejects.toThrow(/left as it was/);
    expect(snapshot(out)).toEqual(before);
  });
});

describe("a credential in a link stays with the read", () => {
  // Written in two parts: neither half is a token to a secret scanner.
  const SECRET = ["SYNTHETIC", "MARKER"].join("_");
  const LINK = `https://example.test/a?lang=fr&access_token=${SECRET}&page=2#prices`;
  const CLEAN = "https://example.test/a?lang=fr&page=2#prices";
  // The page prints the address it was opened with, as many do.
  const site: Router = (url) => (url.includes("example.test") ? { body: JACKET.replace("<main>", `<main><p>Share this page: ${LINK}</p>`) } : undefined);

  it("reaches no output and no file, and the link still opens the page", async () => {
    const run = join(dir, "run");
    const cache = process.env.ULTRASEARCH_CACHE_DIR!;
    const spy = installFetchMock(site);
    const hits = hitsFile("hits.json", [{ url: LINK, title: "Blue jacket" }]);
    const said: string[] = [];
    const note = async (...argv: string[]) => {
      const r = await cli(...argv);
      said.push(r.out, r.err);
      return r;
    };
    expect((await note("lookup", "--run", run, "--q", "blue jacket", "--web-results", hits, "--browser", "off")).code).toBe(0);
    expect(spy.mock.calls.map(([u]) => String(u))).toContain(LINK); // read with it
    expect(readDossier(run).sources.map((s) => s.url)).toEqual([CLEAN]); // cited without
    writeFileSync(join(dir, "report.md"), "");
    writeFileSync(join(run, "REPORT.md"), `# Jacket\n\nThe [blue jacket](${LINK}) is made of wool. [S1]\n`);
    await note("render", "--run", run);
    await note("check", "--run", run);
    await note("fetch", "--out", run, "--url", LINK, "--browser", "off");
    await note("ingest", "--run", run, "--urls", `${LINK},https://dead.test/x?api_key=${SECRET}`, "--browser", "off", "--json");
    await note("relink", "--run", run, "--id", "S1", "--url", `https://example.test/b?token=${SECRET}`);
    await note("verify", "--run", run);
    await note("gather", "--q", "blue jacket", "--backends", "host", "--web-results", hits, "--browser", "off", "--out", join(dir, "g"), "--json");
    said.push((await callTool("ultrasearch_fetch", { run, url: LINK })).text);
    await note("gather", "--q", "blue jacket", "--backends", "host", "--web-results", hits, "--browser", "off", "--stdout");
    expect(said.join("\n")).not.toContain(SECRET);
    for (const root of [run, join(dir, "g"), cache])
      for (const [name, text] of Object.entries(snapshot(root))) if (name !== "REPORT.md") expect(text, `${root}/${name}`).not.toContain(SECRET);
    expect(readFileSync(join(run, "index.html"), "utf8")).toContain("https://example.test/a?lang=fr&amp;page=2#prices");
  });

  it("finds the source again when the same link is given again", async () => {
    installFetchMock(site);
    await cli("lookup", "--run", dir, "--q", "blue jacket", "--urls", LINK, "--browser", "off");
    const again = await cli("fetch", "--out", dir, "--url", LINK, "--browser", "off");
    expect(again.err).toContain("already in dossier as S1");
    expect(runCheck(dir, { answer: `The [blue jacket](${LINK}) is made of wool.` }).errors).toEqual([]);
  });

  it("cleans a dossier an earlier version wrote", async () => {
    const [s] = writeFixtureDossier(dir, 1);
    writeFileSync(join(dir, "sources.json"), JSON.stringify([{ ...s, url: LINK, canonicalUrl: LINK, title: LINK }]));
    writeFileSync(join(dir, "REPORT.md"), "# R\n\nThe extract has some text for this source. [S1]\n");
    await cli("render", "--run", dir);
    expect(readFileSync(join(dir, "index.html"), "utf8")).not.toContain(SECRET);
    expect(readFileSync(join(dir, "index.md"), "utf8")).toContain(CLEAN);
  });
});

describe("a flag of another command is refused before anything happens", () => {
  it("relink --dry-run, drop --list and their like: exit 2, nothing changed", async () => {
    writeFixtureDossier(dir, 2);
    const spy = installFetchMock(() => ({ body: JACKET }));
    const before = snapshot(dir);
    for (const argv of [
      ["relink", "--run", dir, "--id", "S1", "--url", "https://example.test/other", "--dry-run"],
      ["drop", "--run", dir, "--id", "S1", "--list"],
      ["human", "--run", dir, "--dry-run"],
      ["fetch", "--out", dir, "--url", "https://example.test/x", "--dry-run"],
      ["ingest", "--run", dir, "--urls", "https://example.test/x", "--list"],
      ["merge", "--runs", dir, "--master", dir, "--dry-run"],
      ["merge", "--runs", dir, "--out", dir],
      ["verify", "--run", dir, "--dry-run"],
      ["render", "--run", dir, "--list"],
      ["gather", "--q", "x", "--backends", "fixture", "--out", dir, "--dry-run"],
      ["lookup", "--run", dir, "--q", "x", "--urls", "https://example.test/x", "--dry-run"],
      ["orchestrate", "--run", dir, "--dry-run"],
      ["plan", "--q", "x", "--run-root", dir, "--list"],
      ["brainstorm", "--q", "x", "--backends", "fixture", "--out", dir, "--dry-run"],
      ["check", "--run", dir, "--dry-run"],
    ]) {
      const r = await cli(...argv);
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.err, argv.join(" ")).toMatch(/does not apply to .*Nothing was done/);
    }
    expect(snapshot(dir)).toEqual(before);
    expect(spy).not.toHaveBeenCalled();
    expect((await cli("relink", "--run", dir, "--dry-run")).err).toContain("--list");
    expect((await cli("drop", "--run", dir, "--id", "S1", "--list")).err).toContain("--dry-run");
  });

  it("keeps the previews that exist", async () => {
    writeFixtureDossier(dir, 2);
    const before = snapshot(dir);
    expect((await cli("drop", "--run", dir, "--id", "S1", "--dry-run")).out).toContain("would drop 1");
    expect((await cli("relink", "--run", dir, "--list")).code).toBe(0);
    expect((await cli("human", "--run", dir, "--list")).code).toBe(0);
    expect(snapshot(dir)).toEqual(before);
  });

  it("takes every command line the documentation shows", async () => {
    const { ACCEPTED_FLAGS } = await import("../src/command-help.js");
    const refs = readdirSync("skills/ultrasearch/references").map((f) => `skills/ultrasearch/references/${f}`);
    const texts = ["skills/ultrasearch/SKILL.md", "README.md", "src/orchestrate.ts", "src/orchestrate-templates.ts", ...refs].map((f) =>
      readFileSync(f, "utf8").replace(/^.*flag that belongs to another command.*$/gim, ""),
    );
    const names = [...COMMANDS].join("|");
    let seen = 0;
    for (const text of texts)
      for (const [line, command] of text
        .replace(/\\\n/g, " ")
        .matchAll(new RegExp(`(?:ultrasearch(?:\\.mjs)?|<US>|\\$\\{engine\\}|\\$\\{shq\\(engineAbs\\)\\}|^|\`)\\s*\\b(${names}) [^\`\\n]*`, "gm")))
        for (const [, flag] of line!.split(/&&|;| #|\s\|\s/)[0]!.matchAll(/(?<=\s)--([a-z][a-z-]+)/g)) {
          seen++;
          expect(ACCEPTED_FLAGS[command!], line).toContain(flag);
        }
    expect(seen).toBeGreaterThan(60);
  });
});

describe("a verdict vouches only for the words it was given on", () => {
  const report = (text: string) => writeFileSync(join(dir, "REPORT.md"), `# Jacket\n\n${text} [S1]\n\n## Open questions\n\nNone.\n`);
  const verified = () => {
    writeFixtureDossier(dir, 1);
    writeFileSync(join(dir, "sources/S1.md"), "# S1 — Jacket\n- url: https://src.test/S1\n- backend: host\nThe blue jacket is made of wool.\n");
    report("The blue jacket is made of wool.");
    runVerify(dir);
    const todo = JSON.parse(readFileSync(join(dir, "VERIFY.todo.json"), "utf8"));
    writeFileSync(join(dir, "verdicts.json"), JSON.stringify({ pairs: todo.pairs.map((p: object) => ({ ...p, verdict: "supported", note: "says wool" })) }));
    applyVerdicts(dir, join(dir, "verdicts.json"));
  };

  it("--answer with the semantic gate is refused, with the two commands to run", async () => {
    verified();
    const answer = join(dir, "answer.txt");
    writeFileSync(answer, "The blue jacket is only made of plastic [S1].");
    for (const flags of [["--semantic"], ["--require-verify"], ["--semantic", "--require-verify"]]) {
      const r = await cli("check", "--run", dir, "--answer", answer, ...flags);
      expect(r.code).toBe(2);
      expect(r.err).toMatch(/check --run .* --semantic --require-verify.*check --run .* --answer/);
      expect(r.out).toBe("");
    }
    expect(runCheck(dir, { answer: "The blue jacket is only made of plastic [S1].", semantic: true, requireVerify: true }).ok).toBe(false);
    // Each on its own still works.
    expect((await cli("check", "--run", dir, "--semantic", "--require-verify")).code).toBe(0);
    writeFileSync(answer, "The blue jacket is made of wool [S1].");
    expect((await cli("check", "--run", dir, "--answer", answer)).code).toBe(0);
  });

  it("--semantic alone fails once the report says something else", () => {
    verified();
    expect(runCheck(dir, { semantic: true }).ok).toBe(true);
    report("The blue jacket is only made of plastic.");
    const r = runCheck(dir, { semantic: true });
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/no longer match the text they judged/);
  });

  it("--semantic alone fails when the claim it judged is no longer in the report", () => {
    verified();
    writeFileSync(join(dir, "REPORT.md"), "# Jacket\n\nThe jacket has a price nobody checked anywhere yet. [M]\n");
    expect(runCheck(dir, { semantic: true }).errors.join("\n")).toMatch(/no longer match the text they judged/);
  });
});

describe("evidence that is gone fails the gate", () => {
  const invented = 'The page says "a price invented for this test only" and asks €98765 [S1].';
  const lose: [string, (f: string) => void][] = [
    ["missing", (f) => rmSync(f)],
    ["empty", (f) => writeFileSync(f, "")],
    ["down to its header", (f) => writeFileSync(f, "# S1 — Source S1\n- url: https://src.test/S1\n- backend: host\n")],
  ];
  for (const [how, spoil] of lose) {
    it(`an extract that is ${how}: report, summary and answer`, () => {
      writeFixtureDossier(dir, 2);
      spoil(join(dir, "sources/S1.md"));
      for (const opts of [{}, { strictNumerals: true, failOnWall: true }]) {
        const r = runCheck(dir, { answer: invented, ...opts });
        expect(r.ok).toBe(false);
        expect(r.missingCited).toEqual(["S1"]);
        expect(r.errors.join("\n")).toContain(`ultrasearch fetch --out '${dir}' --url 'https://src.test/S1'`);
      }
      writeFileSync(join(dir, "REPORT.md"), `# R\n\n${invented}\n`);
      expect(runCheck(dir).missingCited).toEqual(["S1"]);
      writeFileSync(join(dir, "REPORT.md"), "# R\n\nSome extract text is held for the second source. [S2]\n");
      expect(runCheck(dir).ok).toBe(true); // a source nobody cites costs nothing
      writeFileSync(join(dir, "SUMMARY.md"), `${invented}\n`);
      expect(runCheck(dir).missingCited).toEqual(["S1"]);
    });
  }

  it("the command it names repairs the source, under its id", async () => {
    writeFixtureDossier(dir, 1);
    rmSync(join(dir, "sources/S1.md"));
    installFetchMock(() => ({ body: JACKET }));
    expect((await cli("fetch", "--out", dir, "--url", "https://src.test/S1", "--no-cache", "--browser", "off")).code).toBe(0);
    expect(readFileSync(join(dir, "sources/S1.md"), "utf8")).toContain("made of wool");
    expect(readDossier(dir).sources).toHaveLength(1);
    expect(runCheck(dir, { answer: "The blue jacket is made of wool and costs 120 euros [S1]." }).ok).toBe(true);
  });

  it("and so does the one for a local file", async () => {
    const file = join(dir, "notes on wool.txt");
    writeFileSync(file, "The blue jacket is made of wool, according to these notes taken in the shop.");
    const run = join(dir, "run");
    writeFixtureDossier(run, 0);
    await cli("ingest", "--run", run, "--files", file);
    rmSync(join(run, "sources/S1.md"));
    const answer = "The blue jacket is made of wool, say the notes [S1].";
    expect(runCheck(run, { answer }).errors.join("\n")).toContain(`ultrasearch ingest --run '${run}' --files '${file}'`);
    expect((await cli("ingest", "--run", run, "--files", file)).code).toBe(0);
    expect(runCheck(run, { answer }).ok).toBe(true);
  });

  it("verify gives no worklist, and records no verdict, without the page", () => {
    writeFixtureDossier(dir, 1);
    writeFileSync(join(dir, "REPORT.md"), "# R\n\nThe source holds some extract text for S1. [S1]\n");
    runVerify(dir);
    const pairs = JSON.parse(readFileSync(join(dir, "VERIFY.todo.json"), "utf8")).pairs.map((p: object) => ({ ...p, verdict: "supported" }));
    writeFileSync(join(dir, "verdicts.json"), JSON.stringify(pairs));
    rmSync(join(dir, "sources/S1.md"));
    rmSync(join(dir, "VERIFY.todo.json"));
    expect(() => runVerify(dir)).toThrow(/S1 .*missing or empty/);
    expect(existsSync(join(dir, "VERIFY.todo.json"))).toBe(false);
    expect(() => applyVerdicts(dir, join(dir, "verdicts.json"))).toThrow(/nothing was written/);
    expect(existsSync(join(dir, "VERIFY.json"))).toBe(false);
  });

  it("merge does not turn the leftover snippet into a page that was read", () => {
    const [q1, master] = [join(dir, "q1"), join(dir, "master")];
    writeFixtureDossier(q1, 2);
    rmSync(join(q1, "sources/S1.md"));
    const merged = runMerge({ runs: [q1], master }).sources;
    expect(merged.find((s) => s.url.endsWith("S1"))?.fullText).toBe(false);
    expect(merged.find((s) => s.url.endsWith("S2"))?.fullText).toBeUndefined();
  });
});

describe("a search cut short is said to be partial", () => {
  const CHALLENGE = `<div class="anomaly-modal__title">Unfortunately, bots use DuckDuckGo too.</div>`;
  const hit = {
    duckduckgo: `<a class="result__a" href="https://shop.test/a">Jacket</a><a class="result__snippet">text</a>`,
    ddglite: `<a class="result-link" href="https://shop.test/a">Jacket</a><td class="result-snippet">text</td>`,
    mojeek: `<a class="title" href="https://shop.test/a">Jacket</a><p class="s">text</p>`,
  };
  const paged =
    (first: string, later: { status: number; body?: string }): Router =>
    (url) =>
      /[?&](?:s|pageno)=/.test(url) ? later : { body: first };
  const engines: [keyof typeof hit, Backend][] = [
    ["duckduckgo", duckduckgoBackend],
    ["ddglite", ddgliteBackend],
    ["mojeek", mojeekBackend],
  ];
  for (const [name, backend] of engines) {
    it(`${name}: page 2 blocked, throttled or down`, async () => {
      for (const later of [{ status: 202, body: CHALLENGE }, { status: 200, body: CHALLENGE }, { status: 429 }, { status: 0 }]) {
        installFetchMock(paged(hit[name], later));
        const r = await backend(makeCtx("jacket", { pages: 2 }));
        expect(r.items).toHaveLength(1);
        expect(r.notes.join(" "), JSON.stringify(later)).toMatch(/on page 2 of 2: only the page\(s\) before it are here/);
      }
      installFetchMock(paged(hit[name], { status: 200, body: "<html>No more results.</html>" }));
      expect((await backend(makeCtx("jacket", { pages: 2 }))).notes.join(" ")).not.toMatch(/page 2/);
    });
  }

  it("searxng: page 2 down, or no JSON", async () => {
    const first = JSON.stringify({ results: [{ url: "https://shop.test/a", title: "Jacket", content: "text" }] });
    for (const later of [{ status: 503 }, { status: 200, body: "<html>login</html>" }]) {
      installFetchMock(paged(first, later));
      const r = await searxngBackend(makeCtx("jacket", { pages: 2, searxng: "http://sx.test" }));
      expect(r.items).toHaveLength(1);
      expect(r.notes.join(" ")).toMatch(/on page 2 of 2/);
    }
  });

  it("standards: one of its two sources down is said, whatever the other found", async () => {
    installFetchMock((url) =>
      url.includes("developer.mozilla.org")
        ? { status: 503 }
        : {
            contentType: "application/json",
            body: JSON.stringify({ objects: [{ rfc_number: 6585, title: "Additional status codes", abstract: "For HTTP." }] }),
          },
    );
    const r = await standardsBackend(makeCtx("http status codes"));
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.notes.join(" ")).toMatch(/MDN was unreachable/);
  });

  it("search exits 1 and names it, in text and in JSON; a full answer exits 0", async () => {
    installFetchMock(paged(hit.duckduckgo, { status: 202, body: CHALLENGE }));
    const argv = ["search", "--backend", "duckduckgo", "--q", "jacket", "--pages", "2"];
    const json = await cli(...argv, "--json");
    expect(json.code).toBe(1);
    expect(JSON.parse(json.out)).toMatchObject({ items: [{ url: "https://shop.test/a" }], partial: expect.stringMatching(/blocked this client/) });
    const text = await cli(...argv);
    expect([text.code, text.err]).toEqual([1, expect.stringMatching(/partial results/)]);
    installFetchMock(down);
    expect((await cli(...argv)).code).toBe(1);
    const mcp = JSON.parse((await callTool("ultrasearch_search", { backend: "duckduckgo", query: "jacket" })).text);
    expect(mcp.unanswered).toMatch(/DuckDuckGo/);
    installFetchMock(paged(hit.duckduckgo, { status: 200, body: "<html></html>" }));
    expect((await cli(...argv)).code).toBe(0);
  });

  it("gather carries it into the report line, manifest.json, DOSSIER.md and a merged master", async () => {
    installFetchMock((url) => (url.includes("shop.test") ? { body: JACKET } : paged(hit.duckduckgo, { status: 202, body: CHALLENGE })(url)));
    const run = join(dir, "run");
    const r = await cli("gather", "--q", "blue jacket", "--backends", "duckduckgo", "--pages", "2", "--no-cache", "--browser", "off", "--out", run);
    expect(r.code).toBe(0); // its sources are good: a normal run goes on
    expect(r.err).toMatch(/partial: .*DuckDuckGo blocked this client/);
    const { sources, manifest } = readDossier(run);
    expect(manifest.partial?.map((u) => u.backend)).toEqual(["duckduckgo"]);
    expect(renderDossierMarkdown(sources, manifest, "")).toMatch(/\*\*Partial answer from\*\* duckduckgo/);
    expect(runMerge({ runs: [run], master: join(dir, "m") }).manifest.partial).toEqual(manifest.partial);
  });
});

describe('"I did not find any evidence …" in an answer', () => {
  const CITED = "The source holds some extract text for S1 [S1].";
  const about = [
    "I did not find any evidence supporting this treatment.",
    "I could not find any evidence whatsoever.",
    "I did not find any evidence this treatment works.",
    "I did not find any studies linking the vaccine to autism.",
    "I did not find a study showing a benefit.",
    "I did not find anything supporting this claim.",
    "I did not find any support for this claim.",
    "I did not find risks associated with this treatment.",
    "Je n'ai pas pu trouver de preuve d'efficacité.",
    "Je n'ai pas trouvé d'étude soutenant ce traitement.",
  ];
  const own = [
    "I could not open the evidence review.",
    "I did not find the evidence review.",
    "I did not find the price.",
    "I did not find the support phone number.",
    "I did not find a source confirming the opening hours.",
    "Je n'ai pas trouvé le prix en magasin.",
  ];
  const dossier = (n: number, over: Partial<Manifest> = {}, change: (s: Source[]) => void = () => {}) => {
    const sources = writeFixtureDossier(dir, n, over);
    change(sources);
    writeFileSync(join(dir, "sources.json"), JSON.stringify(sources));
  };
  const passes = (sentence: string) => runCheck(dir, { answer: `${CITED}\n\n${sentence}\n` }).ok;

  it("is a claim about the subject, and needs a source or a mark", () => {
    dossier(5);
    for (const s of about) {
      expect(isPlainGap(s), s).toBe(false);
      expect(passes(s), s).toBe(false);
      expect(passes(`${s.slice(0, -1)} (unverified).`), s).toBe(true);
    }
    for (const s of own) expect(passes(s), s).toBe(true);
    expect(runCheck(dir, { answer: `${CITED}\n\n${about[0]}` }).errors.join(" ")).toContain('"… in the 5 pages I read"');
  });

  it("passes as a statement about one's own reading, when the run bears it out", () => {
    const scoped = [
      "I did not find any evidence supporting this treatment in the 5 pages I read.",
      "In the five pages I read, I did not find any evidence supporting this treatment.",
      "I did not find any evidence supporting this treatment in the pages I read.",
      "Je n'ai pas trouvé de preuve d'efficacité dans les 5 pages que j'ai lues.",
    ];
    dossier(5);
    for (const s of scoped) expect(passes(s), s).toBe(true);
    expect(passes("I did not find any evidence supporting this treatment in the 6 pages I read.")).toBe(false);
    expect(passes("I did not find evidence of harm in the 5 pages I read, and it cures cancer.")).toBe(false);
    expect(passes("In the 5 pages I read, this treatment does not work for anyone.")).toBe(false);
    const why = "DuckDuckGo rate-limited (HTTP 429).";
    for (const over of [
      { unanswered: [{ backend: "duckduckgo", why }] },
      { partial: [{ backend: "duckduckgo", why }] },
      { recallFloor: { count: 5, floor: 8 } },
    ] as Partial<Manifest>[]) {
      dossier(5, over);
      expect(passes(scoped[0]!), JSON.stringify(over)).toBe(false);
    }
    dossier(2);
    expect(passes(scoped[2]!)).toBe(false);
    dossier(5, {}, (all) => {
      all[1]!.fullText = false;
      all[2]!.offTopic = true;
      all[3]!.wall = true;
    });
    expect(passes(scoped[2]!)).toBe(false);
  });
});
