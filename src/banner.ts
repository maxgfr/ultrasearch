import { htmlToText } from "./backends/fetch.js";

// A shop's announcement bar — the deals extra's one look past the main-content
// extraction.
//
// The engine's reader keeps the main content and drops the page chrome, and a
// strip whose class says "marquee", "announcement" or "promo" is chrome by
// every rule it has. For a deals run that strip IS the content: jwpei.fr ran
// "Cyber Monday | … Jusqu'à -50 % avec les codes 26BF12 / 26BF15*" in a
// `<section class="marquee">`, server-rendered, and the dossier's extract of
// the page had none of it (issue #77). Pure and deterministic: string in,
// string out.

// What marks a strip as the shop's announcement bar: its tag ("<marquee>",
// "<announcement-bar>", "<bullet-marquee>") or its class / id.
const BAR_WORD = /announcement|marquee|promo[-_]?(?:bar|banner|strip)|ticker|top[-_]?bar|notification[-_]?bar|site[-_]?banner/i;
const OPEN_TAG = /<([a-zA-Z][a-zA-Z0-9-]*)\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const RAW_TEXT = /<(script|style|template|noscript|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const CLASS_OR_ID = /\b(?:class|id)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

const MAX_ELEMENT = 20_000; // characters of HTML one strip may span
const MAX_STRIPS = 3;
const MAX_LINE = 300;
const MAX_TEXT = 600;

function isBar(tag: string, attrs: string): boolean {
  if (BAR_WORD.test(tag)) return true;
  for (const m of attrs.matchAll(CLASS_OR_ID)) if (BAR_WORD.test(m[1] ?? m[2] ?? m[3] ?? "")) return true;
  return false;
}

// Where the element opened at `from` closes: same-name tags counted, so a
// `<div>` strip holding `<div>`s ends at its own `</div>`. Capped — an unclosed
// tag ends at the cap rather than swallowing the page.
function elementEnd(html: string, tag: string, from: number): number {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = from;
  let depth = 0;
  for (let m = re.exec(html); m && m.index < from + MAX_ELEMENT; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return Math.min(html.length, from + MAX_ELEMENT);
}

// A marquee prints its message once per scroll copy, inline, so the copies land
// on ONE line: "A | B A | B A | B". That line, cut back to a single copy — when
// it is nothing but copies of one message.
function oneCopy(line: string): string {
  const head = line.slice(0, Math.min(24, line.length));
  const second = head.length >= 8 ? line.indexOf(head, 1) : -1;
  if (second <= 0) return line;
  const unit = line.slice(0, second).trim();
  return line.split(unit).every((rest) => !rest.trim()) ? unit : line;
}

/**
 * The text of a page's announcement bar(s), one line per distinct message —
 * a marquee repeats its message for the scroll, and the copies are dropped.
 * Empty when the page has none.
 */
export function siteBannerText(page: string): string {
  if (!page) return "";
  // A script can BUILD a bar: jwpei.fr ships "<div id='booster-notification-bar'>"
  // inside a JavaScript string, and reading it put `"+(t=n).join(" ")+"` in the
  // banner. Nothing inside a raw-text element is markup.
  const html = page.replace(RAW_TEXT, "");
  const lines: string[] = [];
  let strips = 0;
  let skipTo = 0;
  for (const m of html.matchAll(OPEN_TAG)) {
    if (m.index! < skipTo) continue; // inside a strip already read
    const [, tag, attrs] = m;
    if (!isBar(tag!, attrs ?? "")) continue;
    const end = elementEnd(html, tag!, m.index!);
    skipTo = end;
    // `fullPage`: the strip is chrome by the reader's own rules, which would
    // drop the very element asked for.
    for (const raw of htmlToText(html.slice(m.index!, end), { fullPage: true }).split("\n")) {
      const line = oneCopy(raw.replace(/\s+/g, " ").trim());
      if (line.length >= 3 && line.length <= MAX_LINE && !lines.includes(line)) lines.push(line);
    }
    if (++strips >= MAX_STRIPS) break;
  }
  let text = "";
  for (const line of lines) {
    if (text.length + line.length > MAX_TEXT) break;
    text += (text ? "\n" : "") + line;
  }
  return text;
}
