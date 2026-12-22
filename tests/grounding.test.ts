// `check` said "report is grounded" over an invented quotation, a real one
// credited to the wrong page, a date moved by a month and an address nobody
// printed. Each case below passed before src/grounding.ts existed.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatCheckReport, runCheck } from "../src/check.js";
import { absentFigures, absentQuotes, evidenceOf, recordTitle } from "../src/grounding.js";
import { buildWorklist } from "../src/verify.js";
import { writeFixtureDossier } from "./dossierfix.js";

const ANNOUNCEMENT = `# S1. Decreasing Certificate Lifetimes

- **URL:** https://src.test/S1

---

Over the next two years we will move to 45-day certificates.
- February 10, 2027: our default profile will switch to issuing certificates with a 64-day lifetime.
- February 16, 2028: we will further reduce it to 45-day certificates with a 7 hour
  authorization reuse period.
The change is explained at https://letsencrypt.test/docs/profiles for every client. `.repeat(2);
const BALLOT = `# S2. Ballot SC-081v3

- **URL:** https://src.test/S2

---

The maximum validity period falls to 200 days as of 15 March 2026, to 100 days as of 15 March 2027 and to 47 days as of 15 March 2029.
"Subscribers must be prepared to replace certificates more often than ever before", the ballot says, and it lists every affected party in turn.
`.repeat(2);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "us-grounding-"));
  writeFixtureDossier(dir, 2);
  writeFileSync(join(dir, "sources/S1.md"), ANNOUNCEMENT);
  writeFileSync(join(dir, "sources/S2.md"), BALLOT);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const check = (body: string, opts = {}) => {
  writeFileSync(join(dir, "REPORT.md"), `# Report\n\n${body}\n\n## Open questions\n\n- None yet.\n`);
  return runCheck(dir, opts);
};
const figures = (r: ReturnType<typeof runCheck>) => (r.numeralIssues ?? []).map((n) => n.numeral);

describe("quotations", () => {
  it("fails an invented one", () => {
    const r = check(`The authority writes that "every website will be required to pay for renewal" from now on [S1].`);
    expect(r.ok).toBe(false);
    expect(r.quoteIssues).toMatchObject([{ quote: "every website will be required to pay for renewal", sourceIds: ["S1"] }]);
    expect(r.quoteIssues![0]!.foundIn).toBeUndefined();
  });

  it("fails a real one credited to the wrong source, and names the right one", () => {
    const quote = "Subscribers must be prepared to replace certificates more often than ever before";
    const r = check(`The announcement says "${quote}" to its readers [S1].`);
    expect(r.ok).toBe(false);
    expect(r.quoteIssues![0]!.foundIn).toEqual(["S2"]);
    expect(formatCheckReport(r, dir)).toContain("S2");
    expect(check(`The ballot says "${quote}" to its readers [S2].`)).toMatchObject({ ok: true });
  });

  it("finds one across a line break, other quote marks, a cut or an inserted word", () => {
    const e = [evidenceOf(ANNOUNCEMENT)];
    expect(absentQuotes(`« we will further reduce it to 45-day certificates with a 7 hour authorization reuse period » [S1]`, e)).toEqual([]);
    expect(absentQuotes(`“Over the next two years we […] move to 45-day certificates” [S1]`, e)).toEqual([]);
    expect(absentQuotes(`"we will further reduce [the lifetime] to 45-day certificates" [S1]`, e)).toEqual([]);
    expect(absentQuotes(`"we will further reduce it to 30-day certificates" [S1]`, e)).toHaveLength(1);
  });

  it("leaves alone a term in quote marks, an inch mark, code, and the translation after a quotation it found", () => {
    const e = [evidenceOf(ANNOUNCEMENT)];
    expect(absentQuotes(`The so-called "classic" profile and the "tls server" one [S1].`, e)).toEqual([]);
    expect(absentQuotes(`A 27" screen shows the whole certificate chain of the site at once [S1].`, e)).toEqual([]);
    expect(absentQuotes('Run `certbot --msg "one two three four five six"` [S1].', e)).toEqual([]);
    expect(
      absentQuotes(`"Over the next two years we will move to 45-day certificates" (« Nous passerons à des certificats de 45 jours en deux ans ») [S1].`, e),
    ).toEqual([]);
  });

  it("only warns in a verification report, which quotes the document it checks", () => {
    writeFixtureDossier(dir, 2, { template: "verification" });
    writeFileSync(join(dir, "sources/S1.md"), ANNOUNCEMENT);
    const r = check(`The document claims "certificates will soon last only ten days" but the announcement gives other dates [S1].`);
    expect(r.ok).toBe(true);
    expect(r.quoteIssues).toHaveLength(1);
    expect(r.warnings.join(" ")).toMatch(/quotation/);
  });
});

describe("figures and dates", () => {
  it("compares a date as a date", () => {
    expect(figures(check(`The default lifetime becomes 45 days on March 16, 2028 for everyone [S1].`))).toEqual(["March 16, 2028"]);
    for (const d of ["February 16, 2028", "16 February 2028", "2028-02-16", "16 février 2028", "16. Februar 2028", "16 de febrero de 2028"])
      expect(figures(check(`The default lifetime becomes 45 days on ${d} for everyone [S1].`)), d).toEqual([]);
  });

  it("reads past the eighth figure of a claim", () => {
    const r = check(`The limits are 200, 100, 47, 15, 2026, 2027, 2029, 45, 64, 2028 and finally 398 days in this very table [S1][S2].`);
    expect(figures(r)).toEqual(["398"]);
  });

  it("never signs off as grounded over a figure no source has", () => {
    const r = check(`The default certificate lifetime becomes 33 days for everyone who renews [S1].`);
    expect(r.ok).toBe(true);
    const out = formatCheckReport(r, dir);
    expect(out).not.toMatch(/✓ report is grounded/);
    expect(out).toMatch(/none of them/);
    expect(check(`The default certificate lifetime becomes 33 days for everyone who renews [S1].`, { strictNumerals: true }).ok).toBe(false);
  });

  it("gives the skeptic the same reading", () => {
    check(`The default lifetime becomes 45 days on March 16, 2028 for everyone [S1].`);
    expect(buildWorklist(dir).worklist.pairs[0]!.numeralsAbsent).toEqual(["March 16, 2028"]);
  });

  it("does not judge a date against a page whose dates it cannot read", () => {
    expect(absentFigures("It starts on March 16, 2028 [S1].", [evidenceOf("2028年3月16日 16 2028")])).toEqual([]);
  });
});

describe("addresses and trailing sentences", () => {
  it("warns about an address no source has or prints, in text and in a link", () => {
    const r = check(
      `Read https://letsencrypt.test/45-day-calculator and [the tool](https://evil.test/setup) before the change happens [S1]. The profiles are at https://letsencrypt.test/docs/profiles [S1], announced on https://src.test/S1 [S1].`,
    );
    const w = r.warnings.find((x) => /address/.test(x))!;
    expect(w).toContain("https://letsencrypt.test/45-day-calculator");
    expect(w).toContain("https://evil.test/setup");
    expect(w).toMatch(/^2 address/);
  });

  it("leaves the prefilled search links of a flight report alone", () => {
    writeFixtureDossier(dir, 2, { mode: "flights" });
    const r = check(`The [prefilled search](https://www.google.com/travel/flights?q=x) shows the same flight for the party [S1].`);
    expect(r.warnings.join(" ")).not.toMatch(/address/);
  });

  it("points at the sentences that follow the last citation of a paragraph", () => {
    const r = check(`Certificates move to 45 days in the coming years [S1]. The industry unanimously welcomed this change with great enthusiasm.`);
    expect(r.warnings.join(" ")).toContain("The industry unanimously welcomed this change");
    expect(check(`Certificates move to 45 days [S1]. The industry seems to have welcomed the change [M].`).warnings.join(" ")).not.toMatch(
      /after the last citation/,
    );
  });
});

// Recorded from a real run on vitamin D and colds: The Lancet prints its decimals
// with a middle dot, and `check` called 42 correct figures unattributed.
describe("the middle-dot decimal of medical journals", () => {
  const LANCET = evidenceOf(
    "The intervention did not reduce ARI risk overall (OR 0·94 [95% CI 0·88–1·00], p=0·057; 40 studies). Of 23 364 participants, 14 332 [61·3%] had one or more ARIs.",
  );

  it("is the decimal point a report writes", () => {
    expect(absentFigures("The pooled odds ratio was 0.94 (0.88 to 1.00, p = 0.057), and 61.3% caught at least one [S1].", [LANCET])).toEqual([]);
  });

  it("reads the same in a claim that keeps the journal's own notation", () => {
    expect(absentFigures("The pooled odds ratio was 0·94, against 0·92 before [S1].", [LANCET])).toEqual(["0.92"]);
    // A French shop's "599€95" was called absent beside "599,95 €".
    expect(absentFigures("La carte coûte 599,95 € et l'autre 609,95 € [S1].", [evidenceOf("16 Go\nRupture\n599€95")])).toEqual(["609.95"]);
  });

  it("does not take the number of months after a price for its cents", () => {
    for (const page of ["Pack 599€24 mois de garantie", "599€24mois", "Laufzeit: 599€24 Monate", "599€24 h chrono"]) {
      expect(absentFigures("The pack costs 599.24 € [S1].", [evidenceOf(page)]), page).toEqual(["599.24"]);
      expect(absentFigures("The pack costs 599 €, with 24 of them [S1].", [evidenceOf(page)]), page).toEqual([]);
    }
    for (const page of ["599€95 TTC", "599€95 l'unité", "599€95\nMois sans intérêt", "19€99/mois", "19€99 par mois"]) {
      const price = page.startsWith("19") ? "19.99" : "599.95";
      expect(absentFigures(`It costs ${price} € [S1].`, [evidenceOf(page)]), page).toEqual([]);
    }
  });

  it("still finds the figure the paper does not carry", () => {
    expect(absentFigures("The pooled odds ratio was 0.88, or 0.82 in children, with 57 trials [S1].", [LANCET])).toEqual(["0.82", "57"]);
  });

  it("leaves a product of three factors alone", () => {
    expect(absentFigures("The measure is 3.5 here [S1].", [evidenceOf("The block is 3·5·7 units wide.")])).toEqual(["3.5"]);
  });
});

describe("how a paper states its figures and its date", () => {
  it("reads a decimal printed without its zero", () => {
    const e = evidenceOf("The effect was nonsignificant (OR, 0.96 [95% CI, .86-1.06]; P=.41). See §.5a and v2.86.");
    expect(absentFigures("The odds ratio was 0.96 (0.86 to 1.06, p = 0.41) [S1].", [e])).toEqual([]);
    expect(absentFigures("The odds ratio was 0.87 [S1].", [e])).toEqual(["0.87"]);
  });

  it("knows the year of the source from its title or its record", () => {
    const text = "A total of 40 trials were included.";
    expect(recordTitle({ title: "Vitamin D and infections", meta: { year: 2025 } })).toBe("Vitamin D and infections (2025)");
    expect(recordTitle({ title: "Vitamin D in 2025", meta: { year: 2025 } })).toBe("Vitamin D in 2025");
    const e = evidenceOf(text, recordTitle({ title: "Vitamin D and infections", meta: { year: 2025 } }));
    expect(absentFigures("The 2025 analysis pooled 40 trials [S1].", [e])).toEqual([]);
    expect(absentFigures("The 2024 analysis pooled 40 trials [S1].", [e])).toEqual(["2024"]);
  });
});

// Recorded from the same question asked again: "50 to 84 | 200,000 IU" was read as 84200000.
describe("a table row read as one claim", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "us-table-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const TABLE = [
    "| Trial | People | Dose | Result |",
    "|---|---|---|---|",
    "| ViDA, New Zealand [S1] | 5,110 adults aged 50 to 84 | 200,000 IU, then 100,000 IU monthly | 74.1% had an infection on vitamin D, 73.7% on placebo |",
  ].join("\n");
  const warningsFor = (extract: string): string => {
    writeFixtureDossier(dir, 1);
    writeFileSync(join(dir, "sources", "S1.md"), extract);
    writeFileSync(join(dir, "REPORT.md"), `# R\n\n${TABLE}\n`);
    return formatCheckReport(runCheck(dir), dir);
  };

  it("keeps the figures of two neighbouring cells apart, and lets the first cell name the source of the row", () => {
    const out = warningsFor("5110 adults, 50 to 84 years old, took 200 000 IU then 100 000 IU monthly. ARI: 74.1% versus 73.7%.");
    expect(out).not.toMatch(/numeral/);
    expect(out).not.toMatch(/after the last citation/);
  });

  it("still names a figure of the row that the source does not carry", () => {
    const out = warningsFor("5110 adults, 50 to 84 years old, took 200 000 IU then 100 000 IU monthly. ARI: 74.1% versus 70.2%.");
    expect(out).toContain('numeral "73.7"');
  });

  it("still points at a cell that follows a source cited further along the row", () => {
    writeFixtureDossier(dir, 1);
    writeFileSync(
      join(dir, "REPORT.md"),
      "# R\n\n| Trial | Finding | Reception |\n|---|---|---|\n| ViDA | No effect at all [S1] | The whole profession welcomed the finding with great enthusiasm |\n",
    );
    expect(formatCheckReport(runCheck(dir), dir)).toMatch(/The whole profession welcomed/);
  });

  it("reads thousands set apart by a thin space", () => {
    const e = evidenceOf("IPD were obtained for 10\u2009933 (96.6%) participants, aged 65\u20099 more.");
    expect(absentFigures("Data covered 10,933 people [S1].", [e])).toEqual([]);
    expect(absentFigures("Data covered 659 people [S1].", [e])).toEqual(["659"]);
  });
});

// Recorded refusals that cost a round trip each and protected nothing.
describe("a sentence that only links the text around it", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "us-linking-"));
    writeFixtureDossier(dir, 1); // read on 13 June 2026
    writeFileSync(join(dir, "sources", "S1.md"), "The policy rate is held at its level of the autumn meeting.");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const unsourced = (sentence: string): string[] => {
    writeFileSync(join(dir, "REPORT.md"), `# R\n\nThe policy rate is held at its level [S1].\n\n${sentence}\n`);
    return runCheck(dir).unmarkedUnsourced.map((u) => u.text);
  };

  it("needs no source", () => {
    expect(unsourced("Three points follow from that table.")).toEqual([]);
    expect(unsourced("Les réponses aux deux questions suivent, ligne par ligne.")).toEqual([]);
    expect(unsourced("Voici les trois raisons, dans l'ordre du tableau ci-dessous.")).toEqual([]);
    expect(unsourced("These pages were read on 13 June 2026.")).toEqual([]);
  });

  it("is refused as soon as it says anything of the subject", () => {
    for (const s of [
      "Two of the three raised rates and one held.",
      "The pooled result changed as large trials came in.",
      "None of the sources in the table gives a reason.",
      "All the sources of the table are listed and read.",
      "These pages were read on 14 June 2026.",
      "The three points of the table follow a price of 420 euros.",
      "This medicine is a source of liver damage in the first section.",
    ])
      expect(unsourced(s), s).toHaveLength(1);
  });
});
