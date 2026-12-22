import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runWithInput } from "../src/backends/exec.js";
import { detectHarness, firstJsonObject, harnessMaxReads, readOpencodeEvents, readVia, resolveHarnesses, searchVia, worthAHarness } from "../src/harness.js";
import { runGather } from "../src/gather.js";
import { addSources } from "../src/enrich.js";
import { aggregateCodes } from "../src/codes.js";
import { parseWebResults } from "../src/backends/websearch.js";
import { installFetchMock, routes } from "./fetchmock.js";
import type { CodeMention, GatherOptions, Source } from "../src/types.js";

// Other agent CLIs as an opt-in search lane and wall reader (issue #79). Every
// harness call goes through the subprocess seam, stubbed here: the suite stays
// offline (CONTRIBUTING.md, rule 3) and no model is ever asked anything.
vi.mock("../src/backends/exec.js", () => ({
  runWithInput: vi.fn(async () => ({ ok: false, stdout: "", error: "not installed" })),
  PDF_INSPECTOR_SPEC: "@firecrawl/pdf-inspector@1",
  ANYDOC_SPEC: "@firecrawl/anydoc@0.1",
}));
const runMock = vi.mocked(runWithInput);

const PAGE = "Codes promo JW PEI : utilisez le code RC12 pour 12 % de remise sur tout le site jwpei.fr. ".repeat(8);

type Answer = { search?: object; read?: object; fetched?: { url: string; output: string } };
const calls: { cmd: string; args: string[]; input: string; env?: NodeJS.ProcessEnv }[] = [];

/** Stub every harness: `--version` answers, and each task gets the answer given for that CLI. */
function harnessesAnswer(installed: string[], answers: Record<string, Answer>) {
  runMock.mockImplementation(async (cmd, args, input, _t, opts) => {
    calls.push({ cmd, args, input: input.toString("utf8"), ...(opts?.env ? { env: opts.env } : {}) });
    if (!installed.includes(cmd)) return { ok: false, stdout: "", error: "not installed" };
    if (args[0] === "--version") return { ok: true, stdout: `${cmd} 1.0.0\n` };
    const prompt = cmd === "opencode" ? args.at(-1)! : input.toString("utf8");
    const a = answers[cmd] ?? {};
    const body = prompt.includes("page-reading helper") ? a.read : a.search;
    if (!body) return { ok: false, stdout: "", error: "exit 1" };
    if (cmd === "claude") return { ok: true, stdout: JSON.stringify({ type: "result", is_error: false, result: "", structured_output: body }) };
    if (cmd === "codex") {
      writeFileSync(args[args.indexOf("-o") + 1]!, JSON.stringify(body));
      return { ok: true, stdout: "" };
    }
    const events = [
      ...(a.fetched
        ? [
            {
              type: "tool_use",
              part: { type: "tool", tool: "webfetch", state: { status: "completed", input: { url: a.fetched.url }, output: a.fetched.output } },
            },
          ]
        : []),
      { type: "text", part: { type: "text", text: JSON.stringify(body) } },
    ];
    return { ok: true, stdout: events.map((e) => JSON.stringify(e)).join("\n") };
  });
}

beforeEach(() => {
  calls.length = 0;
  for (const k of [
    "CLAUDECODE",
    "CLAUDE_CODE_ENTRYPOINT",
    "OPENCODE",
    "OPENCODE_SESSION_ID",
    "CODEX_THREAD_ID",
    "CODEX_SANDBOX",
    "CODEX_NON_INTERACTIVE",
    "ULTRASEARCH_HARNESS",
  ])
    vi.stubEnv(k, "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  runMock.mockReset();
});

describe("detectHarness", () => {
  it("reads each harness's own marker, the most specific first", () => {
    expect(detectHarness({})).toBeUndefined();
    expect(detectHarness({ CLAUDECODE: "1" })).toBe("claude");
    expect(detectHarness({ CODEX_THREAD_ID: "t1" })).toBe("codex");
    expect(detectHarness({ OPENCODE: "1" })).toBe("opencode");
    // Nested: OpenCode launched from Claude Code inherits CLAUDECODE.
    expect(detectHarness({ CLAUDECODE: "1", OPENCODE: "1", AI_AGENT: "claude-code" })).toBe("opencode");
    // AI_AGENT alone is never trusted.
    expect(detectHarness({ AI_AGENT: "claude-code" })).toBeUndefined();
  });
  it("lets ULTRASEARCH_HARNESS name it", () => {
    expect(detectHarness({ ULTRASEARCH_HARNESS: "codex", CLAUDECODE: "1" })).toBe("codex");
    expect(detectHarness({ ULTRASEARCH_HARNESS: "none", CLAUDECODE: "1" })).toBeUndefined();
  });
});

describe("resolveHarnesses", () => {
  it("none asks nothing — not even the CLIs' versions", async () => {
    harnessesAnswer(["claude", "codex", "opencode"], {});
    expect((await resolveHarnesses(undefined, {})).use).toEqual([]);
    expect((await resolveHarnesses("none", {})).use).toEqual([]);
    expect(runMock).not.toHaveBeenCalled();
  });
  it("auto: every installed harness but the current one", async () => {
    harnessesAnswer(["claude", "codex", "opencode"], {});
    const r = await resolveHarnesses("auto", { CLAUDECODE: "1" });
    expect(r).toMatchObject({ current: "claude", use: ["codex", "opencode"] });
  });
  it("a list keeps the installed ones and says which were skipped", async () => {
    harnessesAnswer(["codex"], {});
    const r = await resolveHarnesses("codex,opencode,gemini", {});
    expect(r.use).toEqual(["codex"]);
    expect(r.notes.join(" ")).toMatch(/unknown harness\(es\) gemini/);
    expect(r.notes.join(" ")).toMatch(/not installed, skipped: opencode/);
  });
});

describe("invocations are read-only and shell-less", () => {
  it("passes each CLI the flags that keep it that way", async () => {
    harnessesAnswer(["claude", "codex", "opencode"], {
      claude: { search: { hits: [] } },
      codex: { search: { hits: [] } },
      opencode: { search: { hits: [] } },
    });
    await Promise.all((["claude", "codex", "opencode"] as const).map((h) => searchVia(h, ["q"])));
    const of = (cmd: string) => calls.find((c) => c.cmd === cmd)!;
    expect(of("claude").args).toEqual(expect.arrayContaining(["-p", "--tools", "WebSearch,WebFetch", "--permission-mode", "dontAsk", "--strict-mcp-config"]));
    expect(of("claude").args).not.toContain("q"); // the prompt rides on stdin
    expect(of("claude").input).toContain("- q");
    const codex = of("codex").args;
    expect(codex.slice(0, 4)).toEqual(["--search", "--disable", "shell_tool", "exec"]);
    expect(codex).toEqual(expect.arrayContaining(["-s", "read-only", "--ephemeral", "--output-schema"]));
    const oc = of("opencode");
    expect(oc.args.slice(0, 4)).toEqual(["run", "--format", "json", "--archived"]);
    const perms = JSON.parse(oc.env!.OPENCODE_CONFIG_CONTENT!).permission;
    expect(perms).toMatchObject({ "*": "deny", bash: "deny", edit: "deny", write: "deny", execute: "deny", webfetch: "allow", websearch: "allow" });
  });

  // Live (issue #79): OpenCode's free model ran out mid-run — exit 0, one error
  // event, no text. That is a failure to say, not "an answer with no JSON".
  it("reports an OpenCode run that never reached its model", async () => {
    const stdout = JSON.stringify({ type: "error", error: { type: "provider.free-limit", message: "Free usage limit reached." } });
    runMock.mockResolvedValue({ ok: true, stdout });
    expect((await searchVia("opencode", ["q"])).notes[0]).toMatch(/opencode: Free usage limit reached/);
    expect(await readVia("opencode", "https://w.test/p")).toMatchObject({ status: "failed" });
    // …and when it exits 1, the reason still comes through.
    runMock.mockResolvedValue({ ok: false, stdout, error: "exit 1" });
    expect((await searchVia("opencode", ["q"])).notes[0]).toMatch(/opencode: exit 1 — Free usage limit reached/);
  });
});

describe("searchVia / readVia", () => {
  it("parses each harness's hits through the web-results parser", async () => {
    harnessesAnswer(["claude", "codex", "opencode"], {
      claude: { search: { hits: [{ url: "https://a.test/1", title: "A", snippet: "s" }] } },
      codex: {
        search: {
          hits: [
            { url: "https://b.test/1", title: "B", snippet: "s" },
            { url: "not a url", title: "x", snippet: "" },
          ],
        },
      },
      opencode: { search: { hits: [{ url: "https://c.test/1", title: "C", snippet: "s" }] } },
    });
    expect((await searchVia("claude", ["q"])).hits.map((h) => h.url)).toEqual(["https://a.test/1"]);
    expect((await searchVia("codex", ["q"])).hits.map((h) => h.url)).toEqual(["https://b.test/1"]);
    expect((await searchVia("opencode", ["q"])).hits.map((h) => h.url)).toEqual(["https://c.test/1"]);
  });

  it("says so when a harness fails or answers no JSON — never throws", async () => {
    runMock.mockResolvedValue({ ok: false, stdout: "", error: "timed out after 180s" });
    expect((await searchVia("codex", ["q"])).notes[0]).toMatch(/codex: timed out/);
    runMock.mockResolvedValue({ ok: true, stdout: JSON.stringify({ type: "text", part: { type: "text", text: "sorry, no" } }) });
    expect((await searchVia("opencode", ["q"])).notes[0]).toMatch(/no JSON/);
  });

  it("prefers OpenCode's raw fetch output over the model's retelling (not relayed)", async () => {
    harnessesAnswer(["opencode"], {
      opencode: { read: { status: "read", title: "T", text: "a paraphrase" }, fetched: { url: "https://w.test/p", output: PAGE } },
    });
    const r = await readVia("opencode", "https://w.test/p");
    expect(r).toMatchObject({ status: "read", relayed: false });
    expect(r.text).toContain("RC12");
  });

  it("marks a model's retelling as relayed, and a refusal as blocked", async () => {
    harnessesAnswer(["claude", "codex"], {
      claude: { read: { status: "read", title: "T", text: PAGE } },
      codex: { read: { status: "blocked", title: "", text: "" } },
    });
    expect(await readVia("claude", "https://w.test/p")).toMatchObject({ status: "read", relayed: true });
    expect(await readVia("codex", "https://w.test/p")).toMatchObject({ status: "blocked" });
  });

  it("finds the JSON in a fenced or prefixed answer, and the events in OpenCode's stream", () => {
    expect(firstJsonObject('Here:\n```json\n{"hits":[]}\n```')).toEqual({ hits: [] });
    expect(firstJsonObject("nothing")).toBeUndefined();
    const ev = readOpencodeEvents(['{"type":"text","part":{"type":"text","text":"{\\"a\\":1}"}}', "not json", ""].join("\n"));
    expect(ev.answer).toBe('{"a":1}');
  });
});

function gatherOpts(over: Partial<GatherOptions>): GatherOptions {
  return {
    question: "code promo jwpei.fr",
    mode: "deals",
    depth: "summary",
    perSource: 6,
    lang: "fr",
    region: "fr",
    webEngine: "auto",
    excludeDomains: [],
    json: false,
    browser: "off",
    cache: false,
    ...over,
  };
}

describe("gather --harnesses", () => {
  it("adds the other harnesses' hits as a lane, and reads a walled page through them, marked", async () => {
    vi.stubEnv("CLAUDECODE", "1");
    harnessesAnswer(["claude", "codex", "opencode"], {
      codex: {
        search: { hits: [{ url: "https://walled.test/jw-pei", title: "JW PEI codes", snippet: "codes jw pei" }] },
        read: { status: "blocked", title: "", text: "" },
      },
      opencode: { search: { hits: [] }, read: { status: "read", title: "JW PEI codes", text: PAGE } },
    });
    installFetchMock(
      routes([
        ["walled.test", { status: 403, body: "<html><body>Just a moment… Checking your browser</body></html>" }],
        ["open.test", { body: `<title>JW PEI</title><article><p>${PAGE}</p></article>` }],
      ]),
    );
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    const r = await runGather(gatherOpts({ harnesses: "auto", webResults: [{ url: "https://open.test/jw-pei" }], out: dir }));
    // auto = the installed ones but the current harness (claude).
    expect(calls.filter((c) => c.args[0] !== "--version").map((c) => c.cmd)).not.toContain("claude");
    const walled = r.sources.find((s) => s.url === "https://walled.test/jw-pei")!;
    expect(walled).toBeDefined();
    expect(walled.backend).toBe("harness");
    expect(walled.meta).toMatchObject({ textVia: "harness:opencode", relayed: true });
    expect(readFileSync(join(dir, "DOSSIER.md"), "utf8")).toMatch(/🤖 read via harness:opencode \(model-relayed/);
    expect(r.manifest.notes.join("\n")).toMatch(/--harnesses: searched and read walled pages with codex, opencode \(the current harness, claude/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("asks no other harness by default", async () => {
    harnessesAnswer(["claude", "codex", "opencode"], {});
    installFetchMock(routes([["open.test", { body: `<title>JW PEI</title><article><p>${PAGE}</p></article>` }]]));
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    await runGather(gatherOpts({ webResults: [{ url: "https://open.test/jw-pei" }], out: dir }));
    expect(runMock).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
  });

  it("uses the page text the agent's own reader supplied when the page is walled", async () => {
    installFetchMock(routes([["walled.test", { status: 403, body: "<html><body>Access denied</body></html>" }]]));
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    const hits = parseWebResults(JSON.stringify([{ url: "https://walled.test/jw-pei", title: "JW PEI", pageText: PAGE }])).hits;
    const r = await runGather(gatherOpts({ webResults: hits, out: dir }));
    const s = r.sources.find((x) => x.url === "https://walled.test/jw-pei")!;
    expect(s.meta).toMatchObject({ textVia: "agent", relayed: true });
    expect(s.meta).not.toHaveProperty("agentText"); // never persisted
    expect(readFileSync(join(dir, s.extract), "utf8")).toContain("RC12");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("a supplied page text the run did not need", () => {
  it("leaves no copy of the page in sources.json", async () => {
    installFetchMock(routes([["open.test", { body: `<title>JW PEI</title><article><p>${PAGE}</p></article>` }]]));
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    const hits = parseWebResults(JSON.stringify([{ url: "https://open.test/jw-pei", title: "JW PEI", pageText: PAGE }])).hits;
    await runGather(gatherOpts({ webResults: hits, out: dir }));
    expect(readFileSync(join(dir, "sources.json"), "utf8")).not.toContain("agentText");
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("ingest --harnesses / supplied text", () => {
  it("adds a walled page from the agent's own read instead of refusing it", async () => {
    installFetchMock(
      routes([
        ["open.test", { body: `<title>JW PEI</title><article><p>${PAGE}</p></article>` }],
        ["walled.test", { status: 403, body: "<html><body>Access denied</body></html>" }],
      ]),
    );
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    await runGather(gatherOpts({ webResults: [{ url: "https://open.test/jw-pei" }], out: dir }));
    const res = await addSources(dir, [{ url: "https://walled.test/jw-pei", title: "JW PEI", text: PAGE }], { cache: false, browser: "off" });
    expect(res.results[0]).toMatchObject({ added: true });
    const src = (JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[]).find((s) => s.url === "https://walled.test/jw-pei")!;
    expect(src.meta).toMatchObject({ textVia: "agent", relayed: true });
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads a walled page through a harness when asked", async () => {
    harnessesAnswer(["codex"], { codex: { read: { status: "read", title: "JW PEI", text: PAGE } } });
    installFetchMock(
      routes([
        ["open.test", { body: `<title>JW PEI</title><article><p>${PAGE}</p></article>` }],
        ["walled.test", { status: 403, body: "<html><body>Access denied</body></html>" }],
      ]),
    );
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    await runGather(gatherOpts({ webResults: [{ url: "https://open.test/jw-pei" }], out: dir }));
    const res = await addSources(dir, ["https://walled.test/jw-pei"], { cache: false, browser: "off", harnessUse: ["codex"] });
    expect(res.results[0]).toMatchObject({ added: true });
    const src = (JSON.parse(readFileSync(join(dir, "sources.json"), "utf8")) as Source[]).find((s) => s.url === "https://walled.test/jw-pei")!;
    expect(src.meta).toMatchObject({ textVia: "harness:codex", relayed: true });
    rmSync(dir, { recursive: true, force: true });
  });
});

// Live (issue #81): the budget went to a domain that no longer resolved while
// three Cloudflare-walled pages were never tried.
describe("the wall rung spends a harness only on a wall", () => {
  it("worthAHarness: walls and refusals yes, absent pages no", () => {
    for (const s of [401, 403, 429, 503]) expect(worthAHarness(s, false)).toBe(true);
    for (const s of [0, 404, 410, 451, 500]) expect(worthAHarness(s, false)).toBe(false);
    expect(worthAHarness(200, true)).toBe(true); // a 200 that is a challenge page
  });

  it("harnessMaxReads: 8 by default, ULTRASEARCH_HARNESS_MAX_READS otherwise, never garbage", () => {
    expect(harnessMaxReads({})).toBe(8);
    expect(harnessMaxReads({ ULTRASEARCH_HARNESS_MAX_READS: "20" })).toBe(20);
    expect(harnessMaxReads({ ULTRASEARCH_HARNESS_MAX_READS: "0" })).toBe(0);
    expect(harnessMaxReads({ ULTRASEARCH_HARNESS_MAX_READS: "lots" })).toBe(8);
  });

  it("gather never hands a dead page to a harness, and honours a zero budget", async () => {
    harnessesAnswer(["codex"], { codex: { search: { hits: [] }, read: { status: "read", title: "T", text: PAGE } } });
    installFetchMock(
      routes([
        ["gone.test", { status: 404, body: "<html><body>Not found</body></html>" }],
        ["walled.test", { status: 403, body: "<html><body>Just a moment… Checking your browser</body></html>" }],
      ]),
    );
    const readsOf = () => calls.filter((c) => c.cmd === "codex" && c.input.includes("page-reading helper")).map((c) => c.input.match(/https:\/\/\S+/)?.[0]);
    const dir = mkdtempSync(join(tmpdir(), "us-harness-"));
    await runGather(gatherOpts({ harnesses: "codex", webResults: [{ url: "https://gone.test/jw-pei" }, { url: "https://walled.test/jw-pei" }], out: dir }));
    expect(readsOf()).toEqual(["https://walled.test/jw-pei"]);
    rmSync(dir, { recursive: true, force: true });

    calls.length = 0;
    vi.stubEnv("ULTRASEARCH_HARNESS_MAX_READS", "0");
    const dir2 = mkdtempSync(join(tmpdir(), "us-harness-"));
    await runGather(gatherOpts({ harnesses: "codex", webResults: [{ url: "https://walled.test/jw-pei" }], out: dir2 }));
    expect(readsOf()).toEqual([]);
    rmSync(dir2, { recursive: true, force: true });
  });
});

describe("trust cap", () => {
  it("keeps a code only relayed text shows at low, whatever its score", () => {
    const m = (code: string): CodeMention => ({ code, via: "text", strength: "strong", discount: "12%" });
    const src = (id: string, domain: string, relayed: boolean): Source =>
      ({
        id,
        url: `https://${domain}/x`,
        domain,
        title: id,
        backend: "host",
        meta: { codes: [m("RC12")], ...(relayed ? { relayed: true } : {}) },
      }) as unknown as Source;
    const manifest = { builtAt: "2026-11-30T12:00:00.000Z" };
    const relayedOnly = aggregateCodes([src("S1", "a.test", true), src("S2", "b.test", true), src("S3", "c.test", true)], manifest);
    expect(relayedOnly.candidates[0]).toMatchObject({ code: "RC12", confidence: "low" });
    const confirmed = aggregateCodes([src("S1", "a.test", true), src("S2", "b.test", false), src("S3", "c.test", false)], manifest);
    expect(confirmed.candidates[0]!.confidence).not.toBe("low");
  });
});
