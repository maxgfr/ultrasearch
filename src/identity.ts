import type { SourceMeta } from "./types.js";
import { ncbiDocument } from "./providers/ncbi.js";
import { arxivIdFromUrl, doiFromUrl } from "./engine.js";
import { doiKey } from "./util.js";

// The identifiers that make two addresses one paper: its DOI, its PMID, its
// PMCID, its arXiv id. A run on the thesis banked the same article three times —
// through Europe PMC's DOI, through its PubMed page, and through the publisher's
// page — because URLs were the only thing compared; another ingested a paper's
// arXiv /abs/ page beside its /html/ page. Keys are `doi:10.x/y` (lower-case),
// `pmid:123`, `pmcid:PMC123`, `arxiv:2609.32209` (no version: v1 and v2 are one
// paper). A DOI is spelled by `doiKey` (src/util.ts) and read out of a URL by
// the engine's `doiFromUrl` — the same two functions `gather`'s fusion uses, so
// the commands cannot disagree about whether two sources are one paper.

/**
 * The identifier keys of a source: from its URL (a DOI resolver or a /doi/
 * path, a PubMed or PMC page, an arXiv page), from the DOI or arXiv id a backend
 * recorded, and — for text
 * read from E-utilities, whose record ends in labelled `DOI:` / `PMID:` /
 * `PMCID:` lines — from the record itself. A page's own body is never mined:
 * a reference list is full of other papers' DOIs.
 */
export function identityKeys(url: string, meta?: SourceMeta, ncbiText?: string): string[] {
  const keys = new Set<string>();
  const inUrl = doiFromUrl(url);
  if (inUrl) keys.add(doiKey(inUrl));
  const doc = ncbiDocument(url);
  if (doc) keys.add(doc.kind === "pubmed" ? `pmid:${doc.id}` : `pmcid:${doc.id}`);
  const arxiv = arxivIdFromUrl(url) ?? (typeof meta?.arxivId === "string" && meta.arxivId.trim() ? meta.arxivId : undefined);
  if (arxiv) keys.add(`arxiv:${arxiv.trim().toLowerCase().replace(/v\d+$/, "")}`);
  if (typeof meta?.doi === "string" && meta.doi.trim()) keys.add(doiKey(meta.doi));
  if (ncbiText) {
    const doi = ncbiText.match(/^\s*DOI:\s*(10\.\d{4,9}\/\S+)/im);
    if (doi) keys.add(doiKey(doi[1]!));
    const pmid = ncbiText.match(/^\s*PMID:\s*(\d{4,9})\b/im);
    if (pmid) keys.add(`pmid:${pmid[1]}`);
    const pmcid = ncbiText.match(/\bPMCID:\s*(PMC\d+)\b/i);
    if (pmcid) keys.add(`pmcid:${pmcid[1]!.toUpperCase()}`);
  }
  return [...keys];
}

const MIN_TITLE_WORDS = 8;

// A web search hit often carries its year: "… aggregate data (2025)".
const TITLE_YEAR = /\s*\(((?:19|20)\d{2})\)\s*$/;
const withoutYear = (title: string | undefined): string => (title ?? "").replace(/\s+/g, " ").replace(TITLE_YEAR, "");
const yearOf = (r: TitledRecord): number | undefined => {
  const said = TITLE_YEAR.exec(r.title ?? "")?.[1];
  return typeof r.year === "number" ? r.year : said ? Number(said) : undefined;
};

// What a title's last part says of the paper itself, which no site's name does:
// "– Part 2", "- a randomised controlled trial", "- Study protocol".
const OF_THE_PAPER =
  /\d|(?<!\p{L})(?:protocol|trial|review|meta-analysis|study|analysis|cohort|survey|part|correction|corrigendum|erratum|retraction|reply|response|comment|update|protocole|essai|revue|étude|partie|réponse)(?!\p{L})/iu;
const bareTitle = (title: string): string => {
  const m = /^(.*\S)\s+[|–—-]\s+([^|–—]{2,60})$/.exec(title);
  return m && !/^\p{Ll}+\s/u.test(m[2]!) && !OF_THE_PAPER.test(m[2]!) ? bareTitle(m[1]!) : title;
};

/**
 * A paper's title as a key, or undefined when it is too short, or cut, to name
 * one paper. A publisher's page adds its name ("… | The BMJ", "… - PMC").
 */
function titleKey(title: string | undefined): string | undefined {
  const given = withoutYear(title).trim();
  if (!given || /(?:…|\.{3})$/.test(given)) return undefined;
  const words = (t: string): string[] =>
    t
      .normalize("NFKD")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  const bare = bareTitle(given);
  const w = words(words(bare).length >= MIN_TITLE_WORDS ? bare : given);
  return w.length >= MIN_TITLE_WORDS ? w.join(" ") : undefined;
}

/** A record as `sameTitledPaper` compares it. */
export interface TitledRecord {
  title?: string;
  /** Its `identityKeys`. */
  keys: readonly string[];
  year?: unknown;
}

/**
 * The same paper by its title, when the addresses share no identifier: the
 * DOI record Crossref gave and the journal page a web search found carry one
 * each, or none. One of the two must be a paper (a syndicated article has the
 * same title on ten sites), and nothing may say they differ: a preprint and
 * its published version have two DOIs and stay two sources.
 */
export function sameTitledPaper(a: TitledRecord, b: TitledRecord): boolean {
  if (!a.keys.length && !b.keys.length) return false;
  const title = titleKey(a.title);
  if (!title || title !== titleKey(b.title)) return false;
  const [ya, yb] = [yearOf(a), yearOf(b)];
  if (ya && yb && ya !== yb) return false;
  const kinds = (r: TitledRecord): Map<string, string> => new Map(r.keys.map((k) => [k.slice(0, k.indexOf(":")), k]));
  const other = kinds(b);
  return [...kinds(a)].every(([kind, key]) => !other.has(kind) || other.get(kind) === key);
}

/** True when `via` (a source's textVia) is an E-utilities read, whose text carries labelled ids. */
export function readFromEutils(via: unknown): boolean {
  return typeof via === "string" && /eutils\.ncbi\.nlm\.nih\.gov/i.test(via);
}
