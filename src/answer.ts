// The answer a user reads, checked as it is: no report, no [S#] in the text.
//
// A link to a page the dossier holds IS the citation. It is turned into that
// source's [S#] for the gate, which then runs unchanged on the same words.
import { stripInlineCode } from "./claims.js";
import type { Source } from "./types.js";
import { canonicalizeUrl, urlIdentity } from "./util.js";

/** Every address a source answers to → its id. */
function addresses(sources: Source[]): Map<string, string> {
  const ids = new Map<string, string>();
  for (const s of sources)
    for (const u of [s.url, s.canonicalUrl, s.meta?.textVia, ...((s.meta?.alsoAt as string[] | undefined) ?? [])])
      if (typeof u === "string" && u) for (const k of [canonicalizeUrl(u), urlIdentity(u)]) if (!ids.has(k)) ids.set(k, s.id);
  return ids;
}

// `[M]` in words a reader understands: said in brackets, right after what it covers.
const IN_WORDS =
  /\((unverified|not verified|my (?:own )?(?:calculation|estimate|knowledge)|non vérifiée?s?|mon (?:calcul|estimation)|mes (?:calculs|connaissances))(?![\p{L}\p{N}])/giu;

/** `text` with each link to a held page followed by its [S#]. The label stays: what it says is checked too. */
export function linksAsCitations(text: string, sources: Source[]): string {
  const ids = addresses(sources);
  const idOf = (url: string): string | undefined => ids.get(canonicalizeUrl(url)) ?? ids.get(urlIdentity(url));
  return text
    .replace(IN_WORDS, "[M] ($1")
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?(https?:\/\/(?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+"[^"]*")?\s*\)/g, (raw, label: string, url: string) => {
      const id = idOf(url);
      return id ? `${label} [${id}]` : raw;
    })
    .replace(/(?<!\]\()<?(https?:\/\/(?:[^\s<>()[\]"'`|]|\([^\s<>()[\]"'`|]*\))+)>?/g, (raw, url: string) => {
      const end = /[.,;:!?*_]+$/.exec(url)?.[0] ?? "";
      const id = idOf(end ? url.slice(0, -end.length) : url);
      return id ? `[${id}]${raw.endsWith(">") ? "" : end}` : raw;
    });
}

const GAP = [
  /^(?:i|we) (?:(?:did|could|was|were) ?(?:not|n['’]t)|couldn['’]t|didn['’]t|wasn['’]t|only (?:read|opened|searched)) (?:\w+ )?(?:find|found|open|opened|read|check|checked|verify|verified|confirm|confirmed|search|searched|able to)\b/i,
  /^(?:je n['’](?:ai|y ai)|nous n['’]avons) pas (?:pu|trouvé|lu|ouvert|vérifié|confirmé|réussi)/i,
];
// What would let a fact ride along with "I did not find…".
const RIDER = /["“”«»;:]|\d|\b(?:because|since|as|so|but|which|who|although|though|while|and|that|car|parce|puisque|mais|donc|qui|que|dont|alors|et)\b/i;

// "I did not find evidence of harm": what the sources show, told as a search
// that failed. It is a claim about the subject, and needs its source. So is "any
// evidence supporting it", "any study linking them": whatever follows the word
// "evidence", unless it names a document ("the evidence review").
const A_DOCUMENT = "(?! (?:review|report|page|table|summary|synthesis|brief|map|profile|file|pdf|document|section)s?\\b)";
const ABOUT_EVIDENCE = [
  new RegExp(`\\b(?:find|found)\\b.*?\\b(?:evidence|proof)\\b${A_DOCUMENT}`, "i"),
  /\b(?:find|found)\b.*?\b(?:signs?|indications?|support(?= for\b)|(?:links?|relationships?)(?= between| with)|associations?|correlations?|differences?|(?:side[- ]|adverse )?effects?|benefits?|harms?|risks?|dangers?|toxicity|efficacy|effectiveness|(?:increase|reduction|improvement)s?(?= (?:in|of)\b))(?=[.!]?$| (?:of|for|in|between|with|to|from|on|against|or|among|associated|linked|related|caused|due|attributable|reported|observed|after|during|following)\b)/i,
  /\b(?:find|found)\b.*?\b(?:anything|sources?|stud(?:y|ies)|trials?|research|papers?|articles?|reports?|publications?|reviews?|data|literature|results?)\b.*?\b(?:supporting|backing|linking|associating|connecting|proving|disproving|demonstrating|suggesting|refuting|contradicting)\b/i,
  /\b(?:find|found)\b.*?\b(?:stud(?:y|ies)|trials?|research|papers?|data|literature|meta-analys[ei]s)\b.*?\b(?:showing|confirming|indicating|establishing|reporting)\b/i,
  /\btrouv(?:é|er)(?!\p{L}).*?(?<!\p{L})(?:preuves?|signes?|indices?|liens?(?= entre| avec)|associations?|corrélations?|différences?|effets?|bénéfices?|risques?|dangers?|toxicité|efficacité)(?!\p{L})/iu,
  /\btrouv(?:é|er)(?!\p{L}).*?(?<!\p{L})(?:rien|sources?|études?|essais?|recherches?|travaux|articles?|publications?|données|éléments?|littérature)(?!\p{L}).*?(?<!\p{L})(?:soutenant|appuyant|étayant|démontrant|montrant|prouvant|reliant|associant|suggérant|confirmant|réfutant|contredisant|en faveur|à l['’]appui)(?!\p{L})/iu,
];

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NOMBRES = ["un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze"];
// "in the 5 pages I read": the search, and not the subject, is what is spoken of.
const WHERE_I_LOOKED = [
  new RegExp(
    `,? ?\\b(?:in|among|on|across) (?:any of |all )?(?:the|these|those) (?:(\\d{1,3}|${NUMBERS.join("|")}) )?(?:pages?|sources?|documents?|articles?|papers?|studies) (?:that )?(?:i|we) (?:have )?(?:read|opened|checked)\\b,? ?`,
    "i",
  ),
  new RegExp(
    `,? ?(?<!\\p{L})(?:dans|parmi) (?:aucune? des |toutes? )?(?:les|ces) (?:(\\d{1,3}|${NOMBRES.join("|")}) )?(?:pages?|sources?|documents?|articles?|études?) (?:que j['’]ai |que nous avons )?(?:lue?s?|ouverte?s?|consultée?s?)(?!\\p{L}),? ?`,
    "iu",
  ),
];

/** What a run read, and whether every engine it asked answered in full. */
export interface Reading {
  pages: number;
  complete: boolean;
}

/** Fewer pages than this say nothing by their silence. */
export const ABSENCE_PAGES = 3;

/** The end of a list of names: "Farnell, Mouser and DigiKey". Names only, so nothing is said of them. */
const LAST_NAME = /\s(?:and|or|et|ou)\s+(?!I\b)(?:\p{Lu}[\p{L}\p{N}-]*|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)(?=[.!]?$)/u;

/**
 * "I could not open the reichelt page.": what the agent did not manage, in one
 * short clause. It says nothing of the subject, so it needs no source. A figure,
 * a quotation, a second clause or what the evidence shows does, and is not let
 * through.
 */
export function isPlainGap(sentence: string): boolean {
  const s = plain(sentence);
  return isShortGap(s) && !ABOUT_EVIDENCE.some((e) => e.test(s));
}

const plain = (sentence: string): string => stripInlineCode(sentence).replace(/[*_]/g, "").trim();

function isShortGap(sentence: string): boolean {
  const s = sentence.replace(LAST_NAME, "");
  return GAP.some((g) => g.test(s)) && !RIDER.test(s.replace(/^.{12}/, "")) && s.split(/\s+/).length <= 20;
}

/**
 * "I did not find any evidence supporting this treatment.": the state of the
 * evidence, on nobody's authority. Read by everyone as "there is none".
 */
export function isAbsenceClaim(sentence: string): boolean {
  const s = plain(sentence);
  return GAP.some((g) => g.test(s)) && ABOUT_EVIDENCE.some((e) => e.test(s));
}

/**
 * The same said of one's own reading, "… in the 5 pages I read": a fact about
 * the run, which the run can bear out. It has to: that many pages read in full,
 * enough of them for a silence to mean something, and no engine that refused.
 */
export function isReportedAbsence(sentence: string, reading: Reading): boolean {
  const s = plain(sentence);
  const where = WHERE_I_LOOKED.map((w) => w.exec(s)).find(Boolean);
  if (!where || !reading.complete || reading.pages < ABSENCE_PAGES) return false;
  const said = where[1]?.toLowerCase();
  const word = said === undefined ? -1 : Math.max(NUMBERS.indexOf(said), NOMBRES.indexOf(said));
  const claimed = said === undefined ? 0 : word >= 0 ? word + 1 : Number(said);
  const rest = s.slice(0, where.index) + (where.index ? " " : "") + s.slice(where.index + where[0].length);
  return claimed <= reading.pages && isShortGap(rest.replace(/\s+([.!])$/, "$1").trim());
}

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+\S/;
const BOLD_LINE = /^\s*\*\*([^*]+)\*\*\s*:?\s*$/;
const TOKENS = /\[(?:S\d+|M)\]/g;

/**
 * An answer in a chat has no `#` headings: a bold line on its own is one. Not
 * when it reads as a statement: a figure, a quotation, a full stop, more words
 * than a title has, or a yes or no and what follows it.
 */
function isLabel(line: string): boolean {
  const label = BOLD_LINE.exec(line)?.[1]?.replace(TOKENS, "").trim();
  return !!label && !/[\d"“”«».!?]|^(?:yes|no|oui|non)\s*[,:–—-]/i.test(label) && label.split(/\s+/).length <= 12;
}

/**
 * The answer as the gate reads it: links as citations, bold labels as headings,
 * and the page linked on the line that introduces a list ("The [Bank](…):", a
 * label) as the source of each item that names none. The item's figures are
 * then looked for on that page.
 */
export function answerForCheck(text: string, sources: Source[]): string {
  let above: string[] = [];
  return linksAsCitations(text.replace(/\r\n?/g, "\n"), sources)
    .split("\n")
    .map((line) => {
      if (!line.trim()) return line;
      if (LIST_ITEM.test(line)) return above.length && !line.match(TOKENS) ? `${line} ${above.join("")}` : line;
      const introduces = isLabel(line) || /^\s*#/.test(line) || /:\s*(?:\*\*)?\s*(?:\[S\d+\]\s*)*$/.test(line);
      // A line that goes on from an item changes nothing; any other ends the list's cover.
      if (!/^\s{2,}\S/.test(line)) above = introduces ? (line.match(/\[S\d+\]/g) ?? []) : [];
      return isLabel(line) ? `### ${line.trim()}` : line;
    })
    .join("\n");
}
