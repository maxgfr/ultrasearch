// Recorded from a real clinical run on vitamin D and colds: 46 sources, 17
// cited, three papers held twice under two addresses, and sixteen records of
// the medical indexes that only shared a word or two with the question.
import { describe, expect, it } from "vitest";
import { barelyMatching, mergeSameRecord } from "../src/gather.js";
import { sameTitledPaper } from "../src/identity.js";
import type { BackendKind, RawSource } from "../src/types.js";

const Q = "Does vitamin D supplementation prevent colds, influenza and other acute respiratory infections?";
const src = (title: string, text: string, backend: BackendKind = "pubmed", over: Partial<RawSource> = {}): RawSource => ({
  url: `https://x.test/${encodeURIComponent(title)}`,
  title,
  backend,
  score: 1,
  snippet: "",
  text,
  ...over,
});
const BMJ = "Vitamin D supplementation to prevent acute respiratory tract infections: systematic review and meta-analysis of individual participant data";

describe("one paper under two addresses", () => {
  it("is one source when only the title says so", () => {
    const record = src(BMJ, "abstract", "pubmed", { url: "https://doi.org/10.1136/bmj.i6583", meta: { doi: "10.1136/bmj.i6583", year: 2017 } });
    const page = src(`${BMJ} | The BMJ`, "the whole article, much longer than its abstract", "host", { url: "https://www.bmj.com/content/356/bmj.i6583" });
    const { kept, merged } = mergeSameRecord([record, page]);
    expect(merged).toBe(1);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ url: page.url, meta: { doi: "10.1136/bmj.i6583", year: 2017, alsoAt: [record.url] } });
  });

  it("stays two when anything says they differ", () => {
    const a = { title: BMJ, keys: ["doi:10.1/a"], year: 2017 };
    expect(sameTitledPaper(a, { title: BMJ, keys: ["pmcid:PMC1"] })).toBe(true);
    expect(sameTitledPaper(a, { title: `${BMJ} (2017)`, keys: ["pmcid:PMC1"] })).toBe(true);
    expect(sameTitledPaper(a, { title: `${BMJ} (2021)`, keys: ["pmcid:PMC1"] })).toBe(false);
    expect(sameTitledPaper(a, { title: BMJ, keys: ["doi:10.1/preprint"] })).toBe(false);
    expect(sameTitledPaper(a, { title: BMJ, keys: [], year: 2021 })).toBe(false);
    expect(sameTitledPaper(a, { title: `Correction: ${BMJ}`, keys: [] })).toBe(false);
    expect(sameTitledPaper(a, { title: `${BMJ.slice(0, 80)}…`, keys: [] })).toBe(false);
    expect(sameTitledPaper({ title: "Vitamin D and infections", keys: ["doi:10.1/a"] }, { title: "Vitamin D and infections", keys: [] })).toBe(false);
    expect(sameTitledPaper({ title: BMJ, keys: [] }, { title: BMJ, keys: [] })).toBe(false);
  });

  it("drops the name of a site from a title, never what tells two papers apart", () => {
    const T = "Effect of vitamin D supplementation on acute respiratory infections in older adults";
    const same = (a: string, b: string) => sameTitledPaper({ title: T + a, keys: ["doi:10.1/a"] }, { title: T + b, keys: [] });
    for (const site of [" - PubMed", " - PMC", " | The BMJ", " | medRxiv", " | BMJ Open | The BMJ"]) expect(same("", site), site).toBe(true);
    for (const [a, b] of [
      [" - a randomised controlled trial", " - a systematic review and meta-analysis"],
      ["", " - study protocol"],
      ["", " – Study protocol | Trials"],
      [" – Part 1", " – Part 2"],
      ["", " - Correction"],
    ] as const)
      expect(same(a, b), `${a} / ${b}`).toBe(false);
  });
});

describe("records that barely match a clinical question", () => {
  const good = [
    src(BMJ, "Vitamin D supplementation and acute respiratory infections."),
    // Cited by a real report: few of the words in its title, nearly all in its text.
    src("Effect of high-dose wintertime vitamin D", "Supplementation to prevent acute respiratory infections, colds and influenza in children.", "openalex"),
    src(
      "Study of Vitamin D for the Prevention of Acute Respiratory Infections in Children",
      "Vitamin D supplementation, acute respiratory infections.",
      "clinicaltrials",
    ),
  ];
  const noise = [
    src("Can Vitamin D Supplementation Improve Hepatitis C Cure Rates", "Vitamin D supplementation in chronic hepatitis C; acute reactions.", "clinicaltrials"),
    src("Dietary supplements and prevention of preeclampsia", "Vitamin D and calcium prevent preeclampsia."),
    src("Effectiveness of Ammonium Chloride in Reducing Viral Load", "Acute respiratory infections; influenza.", "clinicaltrials"),
  ];
  const page = src("NHS", "Everyone should consider a daily supplement.", "host");

  it("are left out, and what a report cited is kept", () => {
    expect(
      barelyMatching([...good, ...noise, page], Q, 0)
        .map((s) => s.title)
        .sort(),
    ).toEqual(noise.map((s) => s.title).sort());
  });

  it("stay when leaving them out would thin the dossier, and when the question is too short to judge by", () => {
    expect(barelyMatching([...good, ...noise, page], Q, 6)).toHaveLength(1);
    expect(barelyMatching([...good, ...noise, page], "vitamin D colds", 0)).toEqual([]);
  });

  it("stay when the question is in another language than the indexes", () => {
    const fr = "La supplémentation en vitamine D permet-elle la prévention des rhumes, de la grippe et des infections respiratoires aiguës ?";
    expect(barelyMatching([...good, ...noise, page], fr, 0)).toEqual([]);
  });
});
