#!/usr/bin/env node
// Evaluation harness for ultrasearch.
//
//   node evals/run.mjs --suite offline   # deterministic, offline; FAILS CI on regression
//   node evals/run.mjs --suite network [--state <file>]   # hits the real upstreams; fails on drift, or on a silence that lasts
//
// Offline cases use the built-in `fixture` backend (no network) plus two
// structural checks: the committed example dossier must pass `check`, and it
// must `render` to a self-contained page. Network cases just print recall.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { fold, judge } from "./canary.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = join(ROOT, "scripts", "ultrasearch.mjs");

const suite = (() => {
  const i = process.argv.indexOf("--suite");
  return i !== -1 ? process.argv[i + 1] : "offline";
})();
// Where the network suite keeps how many runs in a row each upstream was silent.
const stateFile = (() => {
  const i = process.argv.indexOf("--state");
  return i !== -1 ? process.argv[i + 1] : undefined;
})();

function run(args) {
  return spawnSync("node", [BUNDLE, ...args], { encoding: "utf8" });
}

function loadCases(kind) {
  const dir = join(ROOT, "evals", "cases", kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      const data = JSON.parse(readFileSync(join(dir, f), "utf8"));
      return Array.isArray(data) ? data : [data];
    });
}

let failures = 0;
const pass = (m) => console.log(`  ✓ ${m}`);
const fail = (m) => {
  console.log(`  ✗ ${m}`);
  failures++;
};

// A case may pin the country it searches in (the deals mode's deal community
// is chosen by it).
const localeArgs = (c) => [...(c.lang ? ["--lang", c.lang] : []), ...(c.region ? ["--region", c.region] : [])];

function offline() {
  console.log("ultrasearch evals — offline (deterministic)\n");

  for (const c of loadCases("offline")) {
    const out = mkdtempSync(join(tmpdir(), "us-eval-"));
    try {
      const r = run(["gather", "--q", c.question, "--mode", c.mode, "--backends", (c.backends || ["fixture"]).join(","), ...localeArgs(c), "--out", out]);
      if (r.status !== 0) {
        fail(`[${c.id}] gather exited ${r.status}: ${r.stderr?.trim()?.split("\n").pop()}`);
        continue;
      }
      const sources = JSON.parse(readFileSync(join(out, "sources.json"), "utf8"));
      if (sources.length < (c.minSources ?? 1)) fail(`[${c.id}] expected ≥${c.minSources ?? 1} sources, got ${sources.length}`);
      else if (c.mustInclude && !sources.some((s) => s.title.includes(c.mustInclude))) fail(`[${c.id}] no source title includes "${c.mustInclude}"`);
      else if (c.expectFile && !existsSync(join(out, c.expectFile))) fail(`[${c.id}] expected file ${c.expectFile} not written`);
      else pass(`[${c.id}] ${sources.length} sources`);
    } catch (e) {
      fail(`[${c.id}] ${e.message}`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }

  // Structural: the committed example dossier must stay grounded and renderable.
  const example = join(ROOT, "assets", "example-dossier");
  if (existsSync(example)) {
    const chk = run(["check", "--run", example]);
    chk.status === 0 ? pass("[example] check passes (grounded)") : fail(`[example] check failed: ${chk.stdout?.trim()?.split("\n").slice(-2).join(" ")}`);
  }

  // Semantic gate RED/GREEN: prove the deep-tier verification actually catches a
  // wrong claim end-to-end through the shipped bundle (not just via unit tests).
  semanticGateProbe();

  // Numeral gate: a cited claim asserting a figure its source never states must
  // WARN by default and FAIL under --strict-numerals, end-to-end.
  numeralGateProbe();

  // Bibliography check, offline: the parser, the citing-text analysis and the
  // REFCHECK.md report, end-to-end through the bundle with no lookup.
  refcheckProbe();

  // Retrieval self-awareness: a gather must NAME the question terms its sources
  // barely cover, and must say out loud when --backends voided other flags.
  retrievalSignalsProbe();

  console.log("");
  if (failures) {
    console.error(`offline evals: ${failures} failure(s)`);
    process.exit(1);
  }
  console.log("offline evals: all green");
}

// Build a verdicts.json from a written VERIFY.todo.json, mapping every pair to
// the same verdict. Returns the file path.
function writeVerdicts(dir, verdict) {
  const todo = JSON.parse(readFileSync(join(dir, "VERIFY.todo.json"), "utf8"));
  const pairs = todo.pairs.map((p) => ({ ...p, verdict, note: "eval probe" }));
  const f = join(dir, "verdicts.json");
  writeFileSync(f, JSON.stringify({ pairs }));
  return f;
}

// RED/GREEN probe of the deep-tier semantic gate, end-to-end through the bundle:
// a refuted claim must FAIL `verify --apply` and `check --semantic`; a supported
// claim must PASS both; and `--require-verify` must fail without a VERIFY.json.
function semanticGateProbe() {
  const dir = mkdtempSync(join(tmpdir(), "us-eval-sem-"));
  try {
    const g = run(["gather", "--q", "rate limiting", "--mode", "topic", "--backends", "fixture", "--out", dir]);
    if (g.status !== 0) return fail(`[semantic-gate] gather failed: ${g.stderr?.trim()?.split("\n").pop()}`);
    writeFileSync(join(dir, "REPORT.md"), "# R\n## Claim\nThe fetched source states a specific verifiable fact about the subject here [S1].\n");

    // require-verify must fire when nothing has been adjudicated yet.
    const rv = run(["check", "--semantic", "--require-verify", "--run", dir]);
    if (rv.status === 0) return fail("[semantic-gate] --require-verify passed with no VERIFY.json");

    // Build the worklist, then the RED case: the cited source refutes the claim.
    if (run(["verify", "--run", dir]).status !== 0) return fail("[semantic-gate] verify (worklist) failed");
    const redApply = run(["verify", "--apply", writeVerdicts(dir, "refuted"), "--run", dir]);
    const redCheck = run(["check", "--semantic", "--run", dir]);
    if (redApply.status === 0 || redCheck.status === 0) return fail("[semantic-gate] RED: a refuted claim slipped through the gate");

    // GREEN: the cited source supports the claim → both must pass.
    run(["verify", "--run", dir]);
    const greenApply = run(["verify", "--apply", writeVerdicts(dir, "supported"), "--run", dir]);
    const greenCheck = run(["check", "--semantic", "--require-verify", "--run", dir]);
    if (greenApply.status !== 0 || greenCheck.status !== 0) return fail("[semantic-gate] GREEN: a supported+adjudicated claim was rejected");

    pass("[semantic-gate] RED refuted→fail, GREEN supported→pass, require-verify enforced");
  } catch (e) {
    fail(`[semantic-gate] ${e.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// RED/GREEN probe of the numeral-grounding heuristic through the bundle: a claim
// that asserts a figure absent from its cited fixture extract must warn (default
// check still exits 0) yet FAIL under --strict-numerals; and a figure the source
// DOES state must stay clean.
function numeralGateProbe() {
  const dir = mkdtempSync(join(tmpdir(), "us-eval-num-"));
  try {
    const g = run(["gather", "--q", "rate limiting", "--mode", "topic", "--backends", "fixture", "--out", dir]);
    if (g.status !== 0) return fail(`[numeral-gate] gather failed: ${g.stderr?.trim()?.split("\n").pop()}`);
    // The fixture extracts describe rate limiting qualitatively but carry no such
    // figure, so "10,000 requests per second" is a correct-but-unattributed number.
    writeFileSync(join(dir, "REPORT.md"), "# R\n## Claim\nThe account default is 10,000 requests per second steady-state per the source [S1].\n");
    const warn = run(["check", "--run", dir]);
    const strict = run(["check", "--strict-numerals", "--run", dir]);
    if (warn.status !== 0) return fail("[numeral-gate] default check should WARN (exit 0), not fail");
    if (!/numeral/i.test(warn.stdout || "")) return fail("[numeral-gate] default check did not surface the numeral warning");
    if (strict.status === 0) return fail("[numeral-gate] --strict-numerals let an unattributed figure pass");
    pass("[numeral-gate] warns by default, --strict-numerals fails an unattributed figure");
  } catch (e) {
    fail(`[numeral-gate] ${e.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function refcheckProbe() {
  const dir = mkdtempSync(join(tmpdir(), "us-eval-ref-"));
  try {
    const doc = join(dir, "thesis.md");
    writeFileSync(
      doc,
      [
        "Rupture concerned 1 % of 2,8 million procedures [2]. Without capsular support another technique is needed [1,2]. An unlisted call [4].",
        "",
        "## References",
        "",
        "1. Gurney NT, Al-Mohtaseb Z. Intraocular lens implantation in the absence of capsular support. Saudi J Ophthalmol. 2022;36(2):157-62.",
        "2. Segers MHM, Behndig A, et al. Risk factors for posterior capsule rupture. J Cataract Refract Surg. 2022;48(1):51-55.",
        "3. Doe J. Never cited. Some J. 2019;5:10-20.",
      ].join("\n"),
    );
    const r = run(["refcheck", "--refs", doc, "--out", join(dir, "out"), "--offline", "--json"]);
    if (r.status !== 0) return fail(`[refcheck] exited ${r.status}: ${r.stderr?.trim()?.split("\n").pop()}`);
    const res = JSON.parse(r.stdout);
    if (res.summary.references !== 3) return fail(`[refcheck] expected 3 references, got ${res.summary.references}`);
    if (JSON.stringify(res.citing.uncited) !== "[3]" || JSON.stringify(res.citing.unknown) !== "[4]") return fail("[refcheck] orphans / unknown calls not found");
    if (JSON.stringify(res.citing.outOfOrder) !== JSON.stringify([{ n: 1, after: 2 }])) return fail("[refcheck] Vancouver order violation not found");
    if (!/## Reference-by-reference table/.test(readFileSync(join(dir, "out", "REFCHECK.md"), "utf8"))) return fail("[refcheck] REFCHECK.md lacks its table");
    pass("[refcheck] parses the list, finds orphans, unknown calls and order violations offline");
  } catch (e) {
    fail(`[refcheck] ${e.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The two retrieval signals an agent acts on, end-to-end through the bundle:
// (1) under-covered question terms are named on the manifest, in DOSSIER.md and
// in the gather output, so "enrich the thin areas" is a worklist, not a wish;
// (2) --backends voiding --seed-domains/--rounds is reported instead of silent.
function retrievalSignalsProbe() {
  const dir = mkdtempSync(join(tmpdir(), "us-eval-sig-"));
  try {
    // The fixtures are about rate limiting; "kubernetes" appears in none of them.
    const g = run(["gather", "--q", "rate limiting on kubernetes", "--backends", "fixture", "--seed-domains", "docs.example.com", "--rounds", "2", "--out", dir]);
    if (g.status !== 0) return fail(`[signals] gather failed: ${g.stderr?.trim()?.split("\n").pop()}`);

    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    const under = manifest.coverage?.under ?? [];
    if (!under.some((t) => /kubernete/.test(t))) return fail(`[signals] under-covered terms did not name the missing angle: ${JSON.stringify(under)}`);
    if (!/Under-covered/.test(readFileSync(join(dir, "DOSSIER.md"), "utf8"))) return fail("[signals] DOSSIER.md carries no under-covered banner");
    // The human-readable gather report goes to STDERR (stdout is reserved for --json).
    if (!/IGNORED:/.test(g.stderr || "")) return fail("[signals] --backends voided --seed-domains/--rounds without saying so");
    if (!/weak:/.test(g.stderr || "")) return fail("[signals] the gather report did not name the weak terms");
    if (!/--backends pinned retrieval/.test(manifest.notes.join(" "))) return fail("[signals] the manifest does not record the pinned-retrieval note");

    pass("[signals] under-covered terms named, --backends footgun reported");
  } catch (e) {
    fail(`[signals] ${e.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A raw HTML entity must never survive into a title/snippet — backends decode
// before emitting. This is an invariant (not web drift), so a leak is a real bug.
const RAW_ENTITY = /&(amp|lt|gt|quot|apos|nbsp|#0?39|#x27|#\d+);/i;

// One case, once: how many sources, and what the run recorded about silence.
function runCase(c) {
  const out = mkdtempSync(join(tmpdir(), "us-eval-net-"));
  try {
    const r = run(["gather", "--q", c.question, "--mode", c.mode, "--backends", (c.backends || []).join(","), ...localeArgs(c), "--no-cache", "--out", out]);
    const file = (name) => (existsSync(join(out, name)) ? JSON.parse(readFileSync(join(out, name), "utf8")) : undefined);
    const count = file("sources.json")?.length ?? 0;
    const verdict = judge(count, file("manifest.json"));
    if (verdict.verdict === "drift" && r.stderr && !existsSync(join(out, "manifest.json"))) verdict.why += ` — ${r.stderr.trim().split("\n").pop()}`;
    return { count, ...verdict };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

// The Google Flights card reader parses a page nobody promised to keep, and no
// backend case reaches it.
function flightCase() {
  const date = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const r = run(["flights", "--q", `CDG JFK ${date}`, "--lang", "en", "--region", "FR", "--browser", "off"]);
  if (r.status !== 0) return { count: 0, verdict: "drift", why: r.stderr.trim().split("\n").pop() };
  const google = JSON.parse(r.stdout).pages[0].observations.find((o) => o.source === "Google Flights");
  if (google.cards?.length) return { count: google.cards.length, verdict: "ok" };
  return { count: 0, verdict: /^No readable/.test(google.unavailable) ? "drift" : "silent", why: google.unavailable };
}

function network() {
  console.log("ultrasearch evals — network\n");
  const recall = [];
  const hygieneRows = [];
  let deep = null;

  // 1. Each upstream returns something, or says why not. A case that answered
  //    with nothing is asked again before it is called drift.
  console.log("upstreams:");
  const cases = [...loadCases("network").map((c) => ({ ...c, probe: () => runCase(c) })), { id: "google-flights", backends: ["flights"], mayBlock: true, probe: flightCase }];
  for (const c of cases) {
    let r;
    try {
      r = c.probe();
      if (r.verdict === "drift") r = c.probe();
    } catch (e) {
      r = { count: 0, verdict: "drift", why: e.message };
    }
    console.log(`  ${r.verdict === "ok" ? "✓" : r.verdict === "silent" ? "○" : "✗"} [${c.id}] ${r.verdict === "ok" ? `${r.count} result(s)` : `${r.verdict}: ${r.why}`}`);
    recall.push({ id: c.id, backends: c.backends.join(","), mayBlock: !!c.mayBlock, ...r });
  }

  // 2. Entity hygiene: no raw HTML entity may leak into a title/snippet (catches
  //    the kind of decode bug that hid in the Wikipedia/Crossref/Europe PMC
  //    backends — their APIs return &amp; and escaped JATS markup).
  console.log("\nentity hygiene (no raw HTML entities in titles/snippets):");
  const hygiene = [
    { id: "wikipedia", q: "rate limiting 429 error handling" },
    { id: "crossref", q: "R&D innovation policy" },
    { id: "europepmc", q: "p53 apoptosis cancer" },
  ];
  for (const h of hygiene) {
    const out = mkdtempSync(join(tmpdir(), "us-eval-ent-"));
    try {
      const r = run(["gather", "--q", h.q, "--mode", "topic", "--backends", h.id, "--out", out]);
      if (r.status !== 0) { console.log(`  ○ [${h.id}] gather failed (skipped)`); hygieneRows.push({ id: h.id, count: 0, leaks: null, note: "gather failed" }); continue; }
      const sources = JSON.parse(readFileSync(join(out, "sources.json"), "utf8"));
      const leaks = sources.filter((s) => RAW_ENTITY.test(s.title || "") || RAW_ENTITY.test(s.snippet || ""));
      if (!sources.length) { console.log(`  ○ [${h.id}] returned nothing (skipped)`); hygieneRows.push({ id: h.id, count: 0, leaks: null, note: "empty" }); }
      else if (leaks.length) { fail(`[${h.id}] raw entities leaked in ${leaks.length}/${sources.length}: ${leaks.map((s) => s.id).join(", ")}`); hygieneRows.push({ id: h.id, count: sources.length, leaks: leaks.length, note: leaks.map((s) => s.id).join(",") }); }
      else { pass(`[${h.id}] ${sources.length} source(s), all decoded`); hygieneRows.push({ id: h.id, count: sources.length, leaks: 0, note: "" }); }
    } catch (e) {
      console.log(`  · [${h.id}] entity hygiene: ${e.message}`);
      hygieneRows.push({ id: h.id, count: 0, leaks: null, note: e.message });
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }

  // 3. Deep-tier end-to-end smoke against the real web: plan → fan out 2
  //    sub-questions → merge → grounded report → check → render.
  console.log("\ndeep-tier end-to-end (real web):");
  deep = deepSmoke();

  const state = fold(stateFile && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : undefined, recall);
  if (stateFile) writeFileSync(stateFile, JSON.stringify(state, null, 2));
  writeNetworkReport({ recall, hygiene: hygieneRows, deep, findings: state.findings });
  console.log("\nnetwork evals: wrote eval-network-report.md");
  for (const f of state.findings) console.error(`  ✗ ${f}`);
  // `failures` are this repo's own invariants: a raw entity, a broken pipeline.
  if (state.red || failures) {
    console.error(`network evals: ${state.findings.length + failures} finding(s)`);
    process.exit(1);
  }
}

// Write a human-readable markdown report + a machine summary next to the run, so
// the weekly workflow can surface drift ($GITHUB_STEP_SUMMARY + an artifact)
// instead of it scrolling past in the log.
function writeNetworkReport({ recall, hygiene, deep, findings }) {
  const dead = recall.filter((r) => r.verdict !== "ok").map((r) => r.id);
  const md = [];
  md.push("# ultrasearch — network eval report");
  md.push("");
  md.push("_`drift`: the upstream answered and nothing was read from it — red at once. `silent`: it refused, throttled or did not answer — red after three runs in a row, never for an upstream that blocks CI addresses by policy._");
  md.push("");
  md.push(findings.length ? findings.map((f) => `- ✗ ${f}`).join("\n") : "No finding.");
  md.push("");
  md.push("## Backend recall");
  md.push("");
  md.push("| case | backends | results | verdict |");
  md.push("| --- | --- | --- | --- |");
  for (const r of recall) md.push(`| ${r.id} | ${r.backends} | ${r.count} | ${r.verdict}${r.why ? `: ${r.why.replaceAll("|", "\\|")}` : ""}${r.mayBlock && r.verdict === "silent" ? " (blocks CI addresses: not verified)" : ""} |`);
  md.push("");
  md.push("## Entity hygiene");
  md.push("");
  md.push("| backend | sources | raw-entity leaks |");
  md.push("| --- | --- | --- |");
  for (const h of hygiene) md.push(`| ${h.id} | ${h.count} | ${h.leaks === null ? "— (" + h.note + ")" : h.leaks === 0 ? "✓ none" : "✗ " + h.leaks + " (" + h.note + ")"} |`);
  md.push("");
  md.push("## Deep-tier end-to-end");
  md.push("");
  md.push(deep ? `${deep.ok ? "✓" : "✗"} ${deep.stages.join(" · ")}` : "○ skipped (network thin)");
  md.push("");
  const summary = {
    deadBackends: dead,
    recall: recall.map((r) => ({ id: r.id, count: r.count, verdict: r.verdict })),
    hygiene: hygiene.map((h) => ({ id: h.id, leaks: h.leaks })),
    deep: deep ? { ok: deep.ok } : null,
  };
  try {
    writeFileSync(join(ROOT, "eval-network-report.md"), md.join("\n") + "\n");
    writeFileSync(join(ROOT, "eval-network-summary.json"), JSON.stringify(summary, null, 2));
  } catch (e) {
    console.log(`  · could not write network report: ${e.message}`);
  }
}

function deepSmoke() {
  const root = mkdtempSync(join(tmpdir(), "us-eval-deep-"));
  const skip = (m) => (console.log(`  ○ ${m}`), { ok: false, stages: [m] });
  try {
    const q = "how do token bucket and leaky bucket rate limiting differ";
    const planR = run(["plan", "--q", q, "--mode", "topic", "--run-root", join(root, "deep")]);
    if (planR.status !== 0) return fail("plan failed — it uses no network"), { ok: false, stages: ["plan failed"] };
    const subs = JSON.parse(planR.stdout).subQuestions.slice(0, 2);
    for (const s of subs) {
      run(["gather", "--q", s.question, "--queries", (s.queries || []).join("|"), "--mode", "topic", "--depth", "deep", "--out", s.out]);
    }
    const master = join(root, "deep", "master");
    const mr = run(["merge", "--runs", subs.map((s) => s.out).join(","), "--master", master, "--q", q, "--mode", "topic"]);
    if (mr.status !== 0) return skip("merge failed (skipped)");
    const sources = JSON.parse(readFileSync(join(master, "sources.json"), "utf8"));
    if (!sources.length) return skip("no sources after merge (network thin; skipped)");
    const cited = sources.slice(0, Math.min(3, sources.length));
    writeFileSync(
      join(master, "REPORT.md"),
      "# Token vs leaky bucket\n## How it works\n" +
        cited.map((s) => `Real fetched sources describe rate-limiting behaviour in detail [${s.id}].`).join("\n") + "\n",
    );
    const chk = run(["check", "--run", master]);
    run(["render", "--run", master]);
    const html = existsSync(join(master, "index.html"));
    const stages = [
      `plan ${subs.length} sub-q`,
      `merge ${sources.length} sources`,
      `check ${chk.status === 0 ? "✓" : "✗"}`,
      `render ${html ? "✓" : "✗"}`,
    ];
    const ok = chk.status === 0 && html;
    ok ? pass(`pipeline green — ${stages.join(" · ")}`) : fail(`pipeline issue — ${stages.join(" · ")}`);
    return { ok, stages };
  } catch (e) {
    console.log(`  · deep smoke: ${e.message}`);
    return { ok: false, stages: [`error: ${e.message}`] };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (!existsSync(BUNDLE)) {
  console.error(`evals: missing ${BUNDLE} — run \`pnpm run build\` first.`);
  process.exit(1);
}
suite === "network" ? network() : offline();
