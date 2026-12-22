// Recorded from a real run on French VAT thresholds: a standard run keeps six
// passages of a long official page, and asking for another aspect of that page
// answered "already in dossier". The agent fetched it under address variants
// ("?lang=fr", "bofip/849-PGP.html") and one page became two sources, four times.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addSource } from "../src/enrich.js";
import { readDossier, readSourceText } from "../src/dossier.js";
import { addPassages, isPartialExtract, selectSourcePassages } from "../src/passages.js";
import { writeFixtureDossier } from "./dossierfix.js";
import { installFetchMock, routes } from "./fetchmock.js";

const FILLER = Array.from(
  { length: 60 },
  (_, i) => `<p>Paragraph ${i} recalls the general organisation of the tax service and its local offices for the public.</p>`,
).join("");
const PAGE = `<title>Thresholds</title>
<p>The exemption threshold is 37,500 euros of turnover for services in 2026.</p>${FILLER}
<p>A corrective invoice must be sent to each client billed after the crossing date, with the tax added.</p>${FILLER}
<p>The threshold applies to turnover of the previous year.</p>${FILLER}`;
const URL_ = "https://tax.test/thresholds";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "us-more-"));
  writeFixtureDossier(dir, 1, { depth: "standard", question: "exemption threshold turnover" });
  installFetchMock(routes([["tax.test", { body: PAGE }]]));
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});
const held = () => readDossier(dir).sources.find((s) => s.url === URL_)!;

describe("fetch --q on a page held in part", () => {
  it("adds the passages on the other aspect under the same id", async () => {
    const first = await addSource(dir, URL_, { question: "exemption threshold turnover", cache: false });
    const before = readSourceText(dir, held());
    expect(before).toContain("37,500 euros");
    expect(before).not.toContain("corrective invoice");

    const again = await addSource(dir, URL_, { question: "corrective invoice client billed", cache: false });
    expect(again).toMatchObject({ id: first.id, added: false });
    expect(again.extended).toBeGreaterThan(0);
    const after = readSourceText(dir, held());
    expect(after).toContain("37,500 euros");
    expect(after).toContain("A corrective invoice must be sent to each client billed");
    expect(readDossier(dir).sources).toHaveLength(2);
  });

  it("says so when the page has nothing more on that question, and changes nothing", async () => {
    await addSource(dir, URL_, { question: "exemption threshold turnover", cache: false });
    const before = readFileSync(join(dir, held().extract), "utf8");
    const again = await addSource(dir, URL_, { question: "zeppelin mooring", cache: false });
    expect(again).toMatchObject({ id: held().id, added: false });
    expect(again.note).toMatch(/no other passage/);
    expect(readFileSync(join(dir, held().extract), "utf8")).toBe(before);
  });

  it("does not read again without a question of its own", async () => {
    await addSource(dir, URL_, { question: "exemption threshold turnover", cache: false });
    expect((await addSource(dir, URL_, { cache: false })).note).toMatch(/^already in dossier/);
  });
});

describe("addPassages", () => {
  const text = Array.from(
    { length: 60 },
    (_, i) => `Line ${i} of the page speaks about ${i % 2 ? "apples and their many growers" : "pears and their many growers"} in some detail, at length.`,
  ).join("\n");

  it("never prints a held stretch twice, and takes the neighbour of a held passage", () => {
    const longer = `${text}\n${text.replaceAll("apples", "plums").replaceAll("pears", "figs")}`;
    const extract = selectSourcePassages(longer, "apples", "summary");
    expect(isPartialExtract(extract)).toBe(true);
    const more = addPassages(extract, longer, "pears", "summary")!;
    expect(more.added).toBeGreaterThan(0);
    const ranges = [...more.extract.matchAll(/characters (\d+)-(\d+) of/g)].map((m) => [Number(m[1]), Number(m[2])] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < ranges.length; i++) expect(ranges[i]![0]).toBeGreaterThan(ranges[i - 1]![1]);
    expect(more.extract.match(/Other source text omitted/g)).toHaveLength(1);
  });
});
