import type { Backend, BackendResult, RawSource } from "../types.js";
import { cleanInline } from "./fetch.js";
import { apiFailure, apiGet } from "./backoff.js";
import { relaxedQuery, sinceDate } from "../util.js";

// PubMed via the keyless NCBI E-utilities: esearch → idlist, then esummary →
// metadata (two-call pattern, like wikipedia). esummary has no abstract, so we
// return metadata + a DOI/PubMed link without `text` and let the gatherer
// hydrate the landing page. `tool=ultrasearch` only — no email/PII, stays
// keyless. Complements Europe PMC with MeSH-indexed / clinical records.
export const pubmedBackend: Backend = async (ctx): Promise<BackendResult> => {
  const n = Math.max(3, Math.min(15, ctx.options.perSource));
  const base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
  // --since: E-utilities takes a publication-date window, and wants both ends.
  // The far end is open: an issue dated ahead of today is still recent.
  const since = sinceDate(ctx.options.since);
  const window = since ? `&datetype=pdat&mindate=${since.replace(/-/g, "/")}&maxdate=3000` : "";
  // Best match, not E-utilities' default of newest first: a question on vitamin D
  // and colds came back with this month's papers on glaucoma and sarcopenia.
  const search = (term: string) =>
    apiGet(`${base}/esearch.fcgi?db=pubmed&retmode=json&retmax=${n}&sort=relevance&tool=ultrasearch&term=${encodeURIComponent(term)}${window}`);
  const idsOf = (r: Awaited<ReturnType<typeof search>>): string[] => (r.ok && Array.isArray(r.data?.esearchresult?.idlist) ? r.data.esearchresult.idlist : []);
  let sr = await search(ctx.question);
  let ids = idsOf(sr);
  // Every word is required, so a whole question often matches no record at all.
  const relaxed = relaxedQuery(ctx.question);
  if (sr.ok && !ids.length && relaxed) {
    sr = await search(relaxed);
    ids = idsOf(sr);
  }
  if (!sr.ok || !ids.length) {
    return { backend: "pubmed", items: [], notes: [apiFailure("PubMed esearch", sr, ctx.question)] };
  }

  const esummary = `${base}/esummary.fcgi?db=pubmed&retmode=json&tool=ultrasearch&id=${ids.join(",")}`;
  const dr = await apiGet(esummary);
  const result = dr.ok ? dr.data?.result : undefined;
  if (!result) {
    return { backend: "pubmed", items: [], notes: [dr.rateLimited ? apiFailure("PubMed esummary", dr) : `PubMed esummary failed (status ${dr.status}).`] };
  }

  const items: RawSource[] = ids.slice(0, n).map((uid, i): RawSource => {
    const d = result[uid] ?? {};
    // Decode entities + strip inline markup like the sibling scholarly backends:
    // PubMed italicises species/gene names (<i>…</i>) and escapes & in titles.
    const title = cleanInline(String(d.title ?? "Untitled")).replace(/\.$/, "") || "Untitled";
    const articleIds: any[] = Array.isArray(d.articleids) ? d.articleids : [];
    const doi = articleIds.find((a) => a?.idtype === "doi")?.value as string | undefined;
    const year = d.pubdate ? Number(String(d.pubdate).slice(0, 4)) || undefined : undefined;
    const authors = Array.isArray(d.authors) ? d.authors.map((a: any) => a?.name).filter(Boolean) : [];
    const link = doi ? `https://doi.org/${doi}` : `https://pubmed.ncbi.nlm.nih.gov/${uid}/`;
    return {
      url: link,
      title,
      backend: "pubmed",
      score: ids.length - i,
      snippet: `${title} — ${d.source ?? ""} ${year ?? ""}`.trim().slice(0, 360),
      // no text → the gatherer hydrates the landing page for the abstract.
      // `absUrl` gives it somewhere to go when the DOI resolves to a paywalled
      // publisher page; from there the provider table finds the E-utilities
      // abstract if PubMed's own HTML is throttling.
      meta: { doi, authors, year, venue: d.source, ...(doi ? { absUrl: `https://pubmed.ncbi.nlm.nih.gov/${uid}/` } : {}) },
    };
  });
  return { backend: "pubmed", items, notes: [`PubMed returned ${items.length} record(s).`] };
};
