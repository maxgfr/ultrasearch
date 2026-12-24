import { readAsOf } from "./human-check.js";
import { existsSync, readFileSync } from "node:fs";
import { writeArtifact } from "./no-write.js";
import { join } from "node:path";
import type { Manifest, Source, VerdictKind, VerifyResult } from "./types.js";
import { readDossier } from "./dossier.js";
import { citedSourceIds, codeMask } from "./claims.js";
import { slugify, RUN_SLUG } from "./util.js";
import { redactDeep, redactText } from "./redact.js";
import { bindToWorklist, unjudgedClaims } from "./verify.js";

// Verdict severity (worst wins) for the per-source citation badge.
const VERDICT_SEVERITY: Record<VerdictKind, number> = { supported: 0, partial: 1, unsupported: 2, refuted: 3 };

// Tiers rendered into the HTML, in order, plus the learn-mode glossary.
const TIERS: { id: string; label: string; file: string }[] = [
  { id: "summary", label: "Summary", file: "SUMMARY.md" },
  { id: "report", label: "Report", file: "REPORT.md" },
  { id: "glossary", label: "Glossary", file: "glossary.md" },
];

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Inline markdown → HTML on already-escaped text. Order matters: code spans
// first (so their content isn't re-formatted), then links, citations, hint
// markers, then emphasis. `[S#]` becomes an anchor into the Sources appendix
// (tinted by its semantic-verification verdict when one is known); `[M]`
// becomes an "unverified" badge.
function renderInline(escaped: string, verdicts?: Map<string, VerdictKind>): string {
  // Code spans and links are stashed as opaque \uE000N\uE000 tokens BEFORE any
  // other rule runs, then restored last. Without this the sequential replaces
  // corrupt each other: a `[S#]` inside a code span got linkified (contradicting
  // check, which treats code spans as literal), and an emphasis rule (`_…_`)
  // rewrote a URL like /path/_internal_docs inside an already-emitted href.
  const stash: string[] = [];
  const keep = (out: string): string => {
    stash.push(out);
    return `\uE000${stash.length - 1}\uE000`;
  };
  let s = escaped;
  s = s.replace(/`([^`]+)`/g, (_m, c) => keep(`<code>${c}</code>`));
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_m, t, u) => keep(`<a href="${u}" rel="noopener" target="_blank">${t}</a>`));
  s = s.replace(/\[(S\d+)\]/g, (_m, id) => {
    const v = verdicts?.get(id);
    const cls = v ? `cite v-${v}` : "cite";
    const title = v ? `source ${id} — ${v}` : `source ${id}`;
    return `<a class="${cls}" href="#src-${id}" title="${title}">[${id}]</a>`;
  });
  s = s.replace(/\[M\]/g, `<sup class="mhint" title="model hint — not from a fetched source">[M]</sup>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^\w])_([^_\n]+)_/g, "$1<em>$2</em>");
  s = s.replace(/\uE000(\d+)\uE000/g, (_m, n) => stash[Number(n)] ?? "");
  return s;
}

// A code fence line: the run of backticks or tildes, then its info string.
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;

export interface Heading {
  level: number;
  text: string;
  id: string;
}

// Render one markdown document to HTML, collecting its headings for the TOC.
// Deterministic and dependency-free; supports headings, paragraphs, lists,
// blockquotes (with model-hint callout styling), fenced code, tables and rules.
export function mdToHtml(md: string, idPrefix: string, opts: { verdicts?: Map<string, VerdictKind> } = {}): { html: string; headings: Heading[] } {
  // A report saved with CRLF endings is the same report: a stray "\r" would
  // defeat every `$`-anchored rule below (and end up in the markup).
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const code = codeMask(lines);
  const out: string[] = [];
  const headings: Heading[] = [];
  const usedIds = new Set<string>();
  const inline = (text: string): string => renderInline(text, opts.verdicts);
  let i = 0;

  const headingId = (text: string): string => {
    const base = `${idPrefix}-${slugify(text, RUN_SLUG)}`;
    let id = base;
    let n = 2;
    while (usedIds.has(id)) id = `${base}-${n++}`;
    usedIds.add(id);
    return id;
  };

  while (i < lines.length) {
    const line = lines[i]!;

    // Fenced code block. `code` is the mask `check` and `verify` read, so a line
    // is code here exactly when the grounding gate treated it as code — a
    // looser closing rule would render as prose a claim the gate never scored.
    const fence = code[i] ? FENCE.exec(line) : null;
    if (fence) {
      const marker = fence[1]!;
      const body: string[] = [];
      i++;
      while (i < lines.length && code[i]) {
        const m = FENCE.exec(lines[i]!);
        i++;
        // Closed by the same character, at least as long, with no info string.
        if (m && m[1]![0] === marker[0] && m[1]!.length >= marker.length && m[2]!.trim() === "") break;
        body.push(lines[i - 1]!);
      }
      out.push(`<pre><code>${escapeHtml(body.join("\n"))}</code></pre>`);
      continue;
    }

    // Heading.
    // A closing run of hashes is only a closer after a space: "## Why C#" keeps its "#".
    const h = /^(#{1,6})\s+(.*?\S)(?:\s+#+)?\s*$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const text = h[2]!;
      const id = headingId(text);
      headings.push({ level, text, id });
      out.push(`<h${level} id="${id}">${inline(escapeHtml(text))}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule.
    if (/^([-*_])\1{2,}\s*$/.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    // Blockquote (group consecutive >). A model-hint region gets a callout.
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      let isHint = false;
      while (i < lines.length && /^\s*>/.test(lines[i]!)) {
        let q = lines[i]!.replace(/^\s*>\s?/, "");
        if (/\[model-hint\]/i.test(q)) {
          isHint = true;
          q = q.replace(/\[model-hint\]\s*/i, "");
        }
        quote.push(q);
        i++;
      }
      const inner = inline(escapeHtml(quote.join(" ").trim()));
      if (isHint) {
        out.push(`<blockquote class="model-hint"><span class="mhint-badge">model hint · unverified</span> ${inner}</blockquote>`);
      } else {
        out.push(`<blockquote>${inner}</blockquote>`);
      }
      continue;
    }

    // Table: a header row of `|` cells followed by a separator row.
    if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]!) && /-/.test(lines[i + 1]!)) {
      const rows: string[] = [];
      const header = splitRow(line);
      i += 2; // header + separator
      while (i < lines.length && /\|/.test(lines[i]!) && lines[i]!.trim() !== "") {
        rows.push(lines[i]!);
        i++;
      }
      const thead = `<thead><tr>${header.map((c) => `<th>${inline(escapeHtml(c))}</th>`).join("")}</tr></thead>`;
      const tbody = rows
        .map(
          (r) =>
            `<tr>${splitRow(r)
              .map((c) => `<td>${inline(escapeHtml(c))}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      out.push(`<table>${thead}<tbody>${tbody}</tbody></table>`);
      continue;
    }

    // List (group consecutive bullet / ordered items).
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i]!)) {
        const item = lines[i]!.replace(/^\s*([-*+]|\d+\.)\s+/, "");
        items.push(`<li>${inline(escapeHtml(item))}</li>`);
        i++;
      }
      out.push(`<${ordered ? "ol" : "ul"}>${items.join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }

    // Blank line.
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph (group consecutive non-structural lines).
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^(#{1,6})\s/.test(lines[i]!) &&
      !/^\s*>/.test(lines[i]!) &&
      !/^\s*([-*+]|\d+\.)\s+/.test(lines[i]!) &&
      !code[i] &&
      !/^([-*_])\1{2,}\s*$/.test(lines[i]!)
    ) {
      para.push(lines[i]!);
      i++;
    }
    // A line every block rule above declined AND the paragraph rule stops at
    // (an empty heading: "# ") is still text. Take it, so the cursor always
    // moves — a line nobody consumed used to spin this loop forever.
    if (!para.length) para.push(lines[i++]!);
    out.push(`<p>${inline(escapeHtml(para.join(" ")))}</p>`);
  }

  return { html: out.join("\n"), headings };
}

function splitRow(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

const STYLE = `
:root{--fg:#1a1a1a;--muted:#666;--bg:#fafafa;--card:#fff;--accent:#2962a8;--line:#e3e3e3;--hint:#b8860b}
*{box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;line-height:1.6;color:var(--fg);background:var(--bg);margin:0}
.wrap{max-width:1040px;margin:0 auto;padding:24px;display:grid;grid-template-columns:240px 1fr;gap:32px}
header{grid-column:1/-1;border-bottom:2px solid var(--accent);padding-bottom:12px}
header h1{margin:0 0 4px;font-size:1.6rem}
.meta{color:var(--muted);font-size:.86rem}
nav{position:sticky;top:16px;align-self:start;font-size:.9rem;max-height:90vh;overflow:auto}
nav a{display:block;color:var(--accent);text-decoration:none;padding:1px 0}
nav a:hover{text-decoration:underline}
nav .h3{padding-left:12px;font-size:.85rem;color:var(--muted)}
nav .tier{font-weight:600;margin-top:10px}
main{min-width:0}
section{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:20px 24px;margin-bottom:24px}
section h1{font-size:1.3rem;border-bottom:1px solid var(--line);padding-bottom:6px}
h1,h2,h3,h4{line-height:1.3}
a{color:var(--accent)}
code{background:#f0f0f2;padding:1px 5px;border-radius:4px;font-size:.9em}
pre{background:#1e1e22;color:#eee;padding:14px;border-radius:6px;overflow:auto}
pre code{background:none;color:inherit;padding:0}
blockquote{border-left:4px solid var(--line);margin:1em 0;padding:.2em 1em;color:#333}
blockquote.model-hint{border-left-color:var(--hint);background:#fff8e6}
.mhint-badge{display:inline-block;background:var(--hint);color:#fff;font-size:.7rem;font-weight:600;padding:1px 6px;border-radius:4px;margin-right:6px;text-transform:uppercase;letter-spacing:.03em}
.cite{font-size:.82em;text-decoration:none;vertical-align:super}
.mhint{color:var(--hint);font-weight:600}
table{border-collapse:collapse;width:100%;margin:1em 0;font-size:.92rem}
th,td{border:1px solid var(--line);padding:6px 10px;text-align:left}
th{background:#f4f4f6}
.sources li{margin-bottom:10px}
.sources .s-meta,.subq .s-meta{color:var(--muted);font-size:.82rem}
.subq li{margin-bottom:10px}
.trust{display:inline-block;font-size:.72rem;padding:0 6px;border-radius:4px;background:#eef3fa;color:var(--accent)}
.callout{background:#fff8e6;border-left:4px solid var(--hint)}
.vbadge{display:inline-block;font-size:.72rem;font-weight:600;padding:0 6px;border-radius:4px;text-transform:uppercase;letter-spacing:.02em}
.v-supported{background:#e6f4ea;color:#1a7f37}
.v-partial{background:#fff4d6;color:#9a6700}
.v-unsupported{background:#f0f0f2;color:#555}
.v-refuted{background:#fbe9e7;color:#c1121f}
a.cite.v-supported{color:#1a7f37}
a.cite.v-partial{color:#9a6700}
a.cite.v-unsupported{color:#777}
a.cite.v-refuted{color:#c1121f;font-weight:700}
.contradictions{margin-top:1rem;padding:.6rem .9rem;border-left:3px solid #c1121f;background:#fbe9e7;border-radius:6px}
.contradictions h2{margin:.2rem 0 .4rem;font-size:1rem}
.snippet-only{color:#9a6700}
li.s-uncited{opacity:.6}
.chip-uncited{color:#6a737d;background:#eef1f4;border-radius:4px;padding:0 .35rem;font-size:.82em}
@media(max-width:760px){.wrap{grid-template-columns:1fr}nav{position:static;max-height:none}}
`;

// Everything a render needs from a dossier on disk. `cited` is the set of
// source ids cited by any present tier, using the shared citation accounting
// (appendix + code excluded); it is empty when no tier cites anything yet (a
// pre-report render) — callers must not mark everything "uncited" in that case.
export interface RenderContext {
  dir: string;
  sources: Source[];
  manifest: Manifest;
  tiers: { tier: (typeof TIERS)[number]; text: string }[];
  verify?: VerifyResult;
  cited: Set<string>;
}

// Read the dossier ONCE so index.html and index.md can share it: a render used
// to cost two readDossier calls, two VERIFY.json parses and FOUR reads of every
// tier (each writer read them to render, then again to count citations). One
// context = one readDossier, one readVerify, one read + one citation scan per
// present tier, for both writers.
export function loadRenderContext(dir: string): RenderContext {
  const { sources, manifest } = readDossier(dir);
  const verify = readVerify(dir);
  const tiers: { tier: (typeof TIERS)[number]; text: string }[] = [];
  const cited = new Set<string>();
  for (const tier of TIERS) {
    const p = join(dir, tier.file);
    if (!existsSync(p)) continue;
    // The report links pages in its own words, credentials included.
    const text = redactText(readFileSync(p, "utf8"));
    tiers.push({ tier, text });
    for (const id of citedSourceIds(text)) cited.add(id);
  }
  return { dir, sources, manifest, tiers, verify, cited };
}

// Every public renderer takes a directory (the historical signature) or an
// already-loaded context (so a pair of writers pays for one load).
function toContext(dirOrCtx: string | RenderContext): RenderContext {
  return typeof dirOrCtx === "string" ? loadRenderContext(dirOrCtx) : dirOrCtx;
}

// Read the resolved semantic-verification record, if one exists.
function readVerify(dir: string): VerifyResult | undefined {
  const p = join(dir, "VERIFY.json");
  if (!existsSync(p)) return undefined;
  try {
    const stored = JSON.parse(readFileSync(p, "utf8")) as VerifyResult;
    // The report may have been edited since, or judged in part.
    const binding = bindToWorklist(dir, stored.verdicts ?? [], { strict: true });
    return redactDeep({ ...stored, unjudged: binding.derivable ? unjudgedClaims(binding) : (stored.unadjudicated ?? []) });
  } catch {
    return undefined;
  }
}

// The worst verdict observed for each source (refuted > unsupported > partial >
// supported), used to tint that source's citation anchors.
function worstBySource(verify?: VerifyResult): Map<string, VerdictKind> {
  const m = new Map<string, VerdictKind>();
  for (const v of verify?.verdicts ?? []) {
    // An unknown verdict (a hand-edited VERIFY.json) tints nothing: the value
    // becomes a class name and a title on every citation of that source.
    if (!v.verdict || !Object.hasOwn(VERDICT_SEVERITY, v.verdict)) continue;
    const cur = m.get(v.sourceId);
    if (!cur || VERDICT_SEVERITY[v.verdict] > VERDICT_SEVERITY[cur]) m.set(v.sourceId, v.verdict);
  }
  return m;
}

// Build the self-contained index.html for a dossier directory.
export function renderHtml(dirOrCtx: string | RenderContext): string {
  const ctx = toContext(dirOrCtx);
  const { sources, manifest, verify } = ctx;
  const verdicts = worstBySource(verify);

  const rendered = ctx.tiers.map(({ tier, text }) => {
    const { html, headings } = mdToHtml(text, tier.id, { verdicts });
    return { ...tier, html, headings };
  });

  // Hoist an "open questions / contradictions" heading into a top callout.
  let contradictionsId: string | undefined;
  for (const t of rendered) {
    const h = t.headings.find((x) => /open question|contradiction|questions? ouvertes?/i.test(x.text));
    if (h) {
      contradictionsId = h.id;
      break;
    }
  }
  // If the report has no authored contradictions section but `verify` found
  // source-level disagreements, point the callout at the verification panel.
  if (!contradictionsId && verify?.contradictions?.length) contradictionsId = "contradictions";

  const subs = manifest.subQuestions ?? [];

  // TOC: tier label + its h2 headings, then the deep-research sections.
  const toc: string[] = ['<nav><div class="tier"><a href="#top">↑ Top</a></div>'];
  for (const t of rendered) {
    toc.push(`<div class="tier"><a href="#tier-${t.id}">${t.label}</a></div>`);
    for (const h of t.headings.filter((x) => x.level === 2)) {
      toc.push(`<a class="h3" href="#${h.id}">${escapeHtml(h.text)}</a>`);
    }
  }
  if (verify) toc.push(`<div class="tier"><a href="#verification">Verification</a></div>`);
  if (verify?.contradictions?.length) toc.push(`<a class="h3" href="#contradictions">Contradictions (${verify.contradictions.length})</a>`);
  if (subs.length) toc.push(`<div class="tier"><a href="#subquestions">Sub-questions (${subs.length})</a></div>`);
  toc.push(`<div class="tier"><a href="#sources">Sources (${sources.length})</a></div></nav>`);

  const main: string[] = ["<main>"];
  if (contradictionsId) {
    main.push(
      `<section class="callout"><strong>⚠ Open questions / contradictions</strong> — this report flags ` +
        `unresolved or conflicting findings. <a href="#${contradictionsId}">Jump to the section ↓</a></section>`,
    );
  }
  for (const t of rendered) {
    main.push(`<section id="tier-${t.id}"><h1>${t.label}</h1>${t.html}</section>`);
  }
  if (verify) main.push(verificationSection(verify));
  if (subs.length) main.push(subQuestionsSection(manifest, sources));
  main.push(sourcesSection(sources, ctx.cited));
  main.push("</main>");

  const title = escapeHtml(manifest.question || "ultrasearch report");
  const metaLine = `${escapeHtml(manifest.mode)} · depth ${escapeHtml(manifest.depth)} · ${sources.length} sources · ${escapeHtml(manifest.builtAt)} · generated by ultrasearch`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml((manifest.lang || "en").split("-")[0]!)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} — ultrasearch</title>
<style>${STYLE}</style>
</head>
<body>
<a id="top"></a>
<div class="wrap">
<header><h1>${title}</h1><div class="meta">${metaLine}</div></header>
${toc.join("\n")}
${main.join("\n")}
</div>
</body>
</html>
`;
}

/** The headline of a verification: refused claims, else claims nobody judged as they are now, else grounded. */
function verificationStatus(r: VerifyResult): { kind: VerdictKind; label: string } {
  if (!r.ok) return { kind: "refuted", label: `${r.failures.length} claim(s) failed` };
  return r.unjudged?.length ? { kind: "partial", label: `${r.unjudged.length} claim(s) not judged` } : { kind: "supported", label: "grounded" };
}

// Per-claim verdict table + headline status (deep-research semantic check).
function verificationSection(r: VerifyResult): string {
  const summary = `supported ${r.supported} · partial ${r.partial} · refuted ${r.refuted} · unsupported ${r.unsupported}`;
  const { kind, label } = verificationStatus(r);
  const status = `<span class="vbadge v-${kind}">${label}</span>`;
  const rows = (r.verdicts ?? [])
    .map(
      (v) =>
        `<tr><td>${escapeHtml(v.claimId)}</td>` +
        `<td><a href="#src-${escapeHtml(String(v.sourceId))}">[${escapeHtml(String(v.sourceId))}]</a></td>` +
        `<td><span class="vbadge v-${escapeHtml(String(v.verdict))}">${escapeHtml(v.verdict ?? "—")}</span></td>` +
        `<td>${escapeHtml(v.claim)}</td><td>${escapeHtml(v.note || "")}</td></tr>`,
    )
    .join("");
  const table = rows
    ? `<table><thead><tr><th>Claim</th><th>Source</th><th>Verdict</th><th>Statement</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table>`
    : "";
  const srcLinks = (ids: string[]): string => ids.map((s) => `<a href="#src-${escapeHtml(s)}">[${escapeHtml(s)}]</a>`).join(" ");
  const contras = r.contradictions ?? [];
  const contra = contras.length
    ? `<div class="contradictions" id="contradictions"><h2>Contradictions (${contras.length})</h2>` +
      `<p>Claims whose cited sources disagree — read both sides before relying on them.</p><ul>` +
      contras
        .map(
          (c) =>
            `<li><strong>${escapeHtml(c.claimId)}</strong>: supported by ${srcLinks(c.supporting)} · ` +
            `refuted by ${srcLinks(c.refuting)}${c.note ? ` — ${escapeHtml(c.note)}` : ""}</li>`,
        )
        .join("") +
      `</ul></div>`
    : "";
  return `<section id="verification"><h1>Verification</h1><p>${status} — ${escapeHtml(summary)}</p>${table}${contra}</section>`;
}

// The decomposition tree: each sub-question and the sources its fan-out surfaced
// (from each source's merge provenance).
function subQuestionsSection(manifest: Manifest, sources: Source[]): string {
  const items = (manifest.subQuestions ?? [])
    .map((sq) => {
      const ids = sources
        .filter((s) => (s.meta?.provenance ?? []).some((p) => p.subQuestion === sq.question))
        .map((s) => `<a href="#src-${escapeHtml(s.id)}">[${escapeHtml(s.id)}]</a>`);
      const links = ids.length ? ids.join(" ") : `<span class="s-meta">(no sources)</span>`;
      return `<li><strong>${escapeHtml(sq.id)}</strong> ${escapeHtml(sq.question)}<br><span class="s-meta">${links}</span></li>`;
    })
    .join("");
  return `<section id="subquestions"><h1>Sub-questions</h1><ol class="subq">${items}</ol></section>`;
}

/** How a page another reader opened was read, for the reader of the report; undefined for a page fetched here. */
function readNote(s: Source): string | undefined {
  const as = readAsOf(s);
  return as === "digest" ? "read as a digest (a model's summary of the page)" : as ? "read by the assistant, in the page's own words" : undefined;
}

function sourcesSection(sources: Source[], cited: Set<string>): string {
  // Only distinguish cited/uncited once at least one citation exists — a
  // pre-report render (empty `cited`) must not dim every source.
  const mark = cited.size > 0;
  const items = sources
    .map((s) => {
      const uncited = mark && !cited.has(s.id);
      const meta = [
        escapeHtml(String(s.backend)),
        escapeHtml(String(s.domain)),
        `<span class="trust" title="trust score">trust ${escapeHtml(String(s.trust))}</span>`,
        ...(s.wall
          ? [`<span class="snippet-only" title="the page was a consent/anti-bot wall — snippet only">⛔ wall</span>`]
          : s.fullText === false
            ? [`<span class="snippet-only" title="page fetch failed — snippet only">⚠ snippet only</span>`]
            : []),
        ...(readNote(s)
          ? [`<span class="snippet-only" title="another reader opened this page: it answered this tool with a human check or a wall">${readNote(s)}</span>`]
          : []),
        ...(uncited ? [`<span class="chip-uncited" title="never cited by any report tier">uncited</span>`] : []),
      ].join(" · ");
      const cls = uncited ? ` class="s-uncited"` : "";
      const id = escapeHtml(s.id);
      // Only a web address becomes a link: sources.json is a file anyone can
      // edit or share, and a `javascript:` url is one click from running.
      const title = /^https?:\/\//i.test(s.url)
        ? `<a href="${escapeHtml(s.url)}" rel="noopener" target="_blank">${escapeHtml(s.title)}</a>`
        : escapeHtml(s.title);
      return `<li id="src-${id}"${cls}><strong>[${id}]</strong> ${title}<br><span class="s-meta">${meta}</span></li>`;
    })
    .join("\n");
  return `<section id="sources"><h1>Sources</h1><ol class="sources">${items}</ol></section>`;
}

// Write index.html for a dossier; returns the output path.
export function writeHtml(dirOrCtx: string | RenderContext, out?: string): string {
  const ctx = toContext(dirOrCtx);
  const html = renderHtml(ctx);
  const path = out ?? join(ctx.dir, "index.html");
  return writeArtifact(path, html);
}

// Plain-text safe link label for markdown (brackets would break [text](url)).
function mdLinkText(s: string): string {
  return s.replace(/[[\]]/g, "").trim() || "(untitled)";
}

// A compact verification block for the consolidated markdown report.
function verificationMarkdown(r: VerifyResult): string {
  const status = `**${verificationStatus(r).label}**`;
  const counts = `supported ${r.supported} · partial ${r.partial} · refuted ${r.refuted} · unsupported ${r.unsupported}`;
  const out = [`## Verification`, "", `${status} — ${counts}`, ""];
  const verdicts = r.verdicts ?? [];
  if (verdicts.length) {
    out.push("| Claim | Source | Verdict | Note |", "|---|---|---|---|");
    for (const v of verdicts) {
      out.push(`| ${v.claimId} | [${v.sourceId}] | ${v.verdict ?? "—"} | ${(v.note || "").replace(/\|/g, "\\|")} |`);
    }
    out.push("");
  }
  const contras = r.contradictions ?? [];
  if (contras.length) {
    out.push(`### Contradictions (${contras.length})`, "");
    for (const c of contras) {
      out.push(
        `- **${c.claimId}**: supported by ${c.supporting.map((s) => `[${s}]`).join(" ")} · ` +
          `refuted by ${c.refuting.map((s) => `[${s}]`).join(" ")}${c.note ? ` — ${c.note}` : ""}`,
      );
    }
    out.push("");
  }
  return out.join("\n");
}

// Assemble a single self-contained markdown report from a dossier: a title +
// run metadata, every authored tier (SUMMARY/REPORT/glossary) in order, the
// semantic-verification summary when present, and a Sources appendix — the
// markdown counterpart of index.html, so each run yields a portable .md too.
// Written as `index.md` (NOT report.md): case-insensitive filesystems (macOS
// APFS, Windows) treat report.md and the REPORT.md tier as the SAME file, so a
// literal report.md would clobber the report tier and corrupt re-renders.
export function buildReportMarkdown(dirOrCtx: string | RenderContext): string {
  const ctx = toContext(dirOrCtx);
  const { sources, manifest, verify } = ctx;

  const meta =
    `> ${manifest.mode} · depth ${manifest.depth} · ${sources.length} sources` +
    `${manifest.lang ? ` · lang ${manifest.lang}` : ""}${manifest.region ? `/${manifest.region}` : ""}` +
    ` · ${manifest.builtAt} · generated by ultrasearch`;

  const parts: string[] = [`# ${manifest.question || "ultrasearch report"}`, "", meta, ""];

  for (const { tier, text } of ctx.tiers) {
    const body = text.trim();
    if (!body) continue;
    parts.push("---", "", `## ${tier.label}`, "", body, "");
  }

  if (verify) {
    parts.push("---", "", verificationMarkdown(verify));
  }

  parts.push("---", "", `## Sources`, "");
  if (sources.length) {
    const cited = ctx.cited;
    const mark = cited.size > 0;
    for (const s of sources) {
      const flag = (s.wall ? " · ⛔ wall" : s.fullText === false ? " · ⚠ snippet only" : "") + (readNote(s) ? ` · ${readNote(s)}` : "");
      const uncited = mark && !cited.has(s.id) ? " · uncited" : "";
      parts.push(`- **[${s.id}]** [${mdLinkText(s.title)}](${s.url}) — ${s.backend} · ${s.domain} · trust ${s.trust}${flag}${uncited}`);
    }
  } else {
    parts.push("_No sources in this dossier yet._");
  }
  parts.push("");

  return parts.join("\n");
}

// Write the consolidated markdown report (index.md) for a dossier; returns the
// output path. See buildReportMarkdown for why it is index.md, not report.md.
export function writeReportMarkdown(dirOrCtx: string | RenderContext, out?: string): string {
  const ctx = toContext(dirOrCtx);
  const md = buildReportMarkdown(ctx);
  const path = out ?? join(ctx.dir, "index.md");
  return writeArtifact(path, md);
}
