import type { Backend, BackendResult, RawSource } from "../types.js";
import { type HarnessName, searchVia } from "../harness.js";

// The multi-harness search lane (`--harnesses`, src/harness.ts): every other
// agent CLI the run resolved to runs ALL the run's query variants in one call,
// in parallel with each other. Its hits are discovery only — each page is then
// fetched, cleaned and wall-checked like any other candidate, and gets no
// trust for having been found by a model.
export const harnessBackend: Backend = async (ctx): Promise<BackendResult> => {
  const use = (ctx.options.harnessUse ?? []) as HarnessName[];
  if (!use.length) return { backend: "harness", items: [], notes: ["Harness lane: no harness to run (pass --harnesses auto or a list)."] };
  const queries = [...new Set(ctx.variants.length ? ctx.variants : [ctx.question])];
  const results = await Promise.all(use.map((h) => searchVia(h, queries)));
  const items: RawSource[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    r.hits.forEach((hit, i) => {
      if (seen.has(hit.url)) return;
      seen.add(hit.url);
      items.push({
        url: hit.url,
        title: hit.title || hit.url,
        backend: "harness",
        score: r.hits.length - i,
        snippet: hit.snippet ?? "",
        meta: { via: `harness:${r.harness}` },
      });
    });
  }
  return { backend: "harness", items, notes: results.flatMap((r) => r.notes) };
};
