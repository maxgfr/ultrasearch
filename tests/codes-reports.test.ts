import { describe, expect, it } from "vitest";
import { aggregateCodes, extractCodes } from "../src/codes.js";
import type { CodeMention, Source } from "../src/types.js";

// Live (issue #79): a v1.47.2 jwpei.fr run filed HELLO10 as expired — a stale
// "ends Nov 5" beat a shopper report that it was applied on Nov 28.
const jw = { lang: "fr", region: "fr", now: "2026-11-30T12:00:00.000Z", merchant: "jwpei" };
const en = { lang: "en", region: "us", now: "2026-11-30T12:00:00.000Z", merchant: "jwpei" };
const src = (id: string, domain: string, codes: CodeMention[]): Source =>
  ({ id, url: `https://${domain}/x`, domain, title: id, backend: "host", meta: { codes } }) as unknown as Source;
const manifest = { builtAt: "2026-11-30T12:00:00.000Z" };

describe("dated shopper reports", () => {
  it("reads the date of a report that the code went through (FR, the month written short)", () => {
    const text =
      "Le 28 nov. 2026, gratton_j a testé le code « HELLO10 » au moment du paiement sur jwpei.fr.\nLe code a bien été appliqué - 42,75 € de réduction.";
    expect(extractCodes(text, jw)[0]).toMatchObject({ code: "HELLO10", workedOn: "2026-11-28" });
  });

  it("reads it in English", () => {
    const ok = 'On Oct 27, 2026 Anika T. tested the code "VIEW12" at checkout on jwpei.com.\nThe code was successfully applied.';
    expect(extractCodes(ok, en)[0]).toMatchObject({ code: "VIEW12", workedOn: "2026-10-27" });
  });

  it("never from a report that failed, nor from the next report's outcome", () => {
    const failed =
      "Le 24 oct. 2026, lucas-brico a testé le code « 26LFD25 » au moment du paiement sur jwpei.fr.\nLe code ne s'est pas appliqué car il a expiré.";
    expect(extractCodes(failed, jw)[0]).not.toHaveProperty("workedOn");
    const two =
      "Le 25 nov. 2026, nadia a testé le code « 26BF15 » sur JW PEI.\nLe 28 nov. 2026, marie a testé le code « 26BF12 » sur jwpei.fr.\nLe code a bien été appliqué - 34,20 € de réduction.";
    const byCode = Object.fromEntries(extractCodes(two, jw).map((m) => [m.code, m]));
    expect(byCode["26BF15"]).not.toHaveProperty("workedOn");
    expect(byCode["26BF12"]).toMatchObject({ workedOn: "2026-11-28" });
  });

  it("a report after the end date keeps the code alive; one before it does not", () => {
    const stale: CodeMention = { code: "HELLO10", via: "text", strength: "strong", expires: "2026-11-05" };
    const used: CodeMention = { code: "HELLO10", via: "text", strength: "strong", workedOn: "2026-11-28" };
    const live = aggregateCodes([src("S1", "dontpayfull.com", [stale]), src("S2", "shopilo.fr", [used])], manifest);
    expect(live.candidates.map((c) => c.code)).toEqual(["HELLO10"]);
    expect(live.candidates[0]).toMatchObject({ workedOn: "2026-11-28", expires: "2026-11-05" });
    const old: CodeMention = { ...used, workedOn: "2026-10-27" };
    const dead = aggregateCodes([src("S1", "dontpayfull.com", [stale]), src("S2", "shopilo.fr", [old])], manifest);
    expect(dead.expired.map((c) => c.code)).toEqual(["HELLO10"]);
  });

  it("a recent report outranks an 'expired' listing; a report from after the run never counts", () => {
    const listed: CodeMention = { code: "RC12", via: "text", strength: "strong", expired: true };
    const recent: CodeMention = { code: "RC12", via: "text", strength: "strong", workedOn: "2026-11-20" };
    expect(aggregateCodes([src("S1", "a.test", [listed]), src("S2", "b.test", [recent])], manifest).candidates.map((c) => c.code)).toEqual(["RC12"]);
    const future: CodeMention = { ...recent, workedOn: "2026-12-20" };
    expect(aggregateCodes([src("S1", "a.test", [listed]), src("S2", "b.test", [future])], manifest).expired.map((c) => c.code)).toEqual(["RC12"]);
  });
});

describe("fragments", () => {
  it("drops a candidate that is only the tail of a longer one (a reveal button showing '6BF12')", () => {
    const m = (code: string): CodeMention => ({ code, via: "text", strength: "strong" });
    const r = aggregateCodes([src("S1", "a.test", [m("26BF12")]), src("S2", "b.test", [m("6BF12"), m("RC12")])], manifest);
    expect(r.candidates.map((c) => c.code).sort()).toEqual(["26BF12", "RC12"]);
  });
});

describe("expired listings", () => {
  it("files every code under an 'expired' heading as expired, until the next heading (live: couponasion)", () => {
    const section =
      "### Codes actifs\nVoir le code RC12\n### Promotions Expirées de JW PEI France\n10%\nCODE\nVoir le code SUMMER10\n## Bons de Réduction pour Boutiques Similaires\nVoir le code AC12";
    const by = Object.fromEntries(extractCodes(section, jw).map((m) => [m.code, m]));
    expect(by.SUMMER10).toMatchObject({ expired: true });
    expect(by.RC12).not.toHaveProperty("expired");
    expect(by.AC12).not.toHaveProperty("expired");
  });

  it("files a code labelled 'Expiré' right under it as expired (live: pricereduc)", () => {
    const label = "### Code JW PEI : 5 € de réduction dès 69 € d’achat\nVoir le Code\nAFF5\nExpiré:\nVoir la remise";
    expect(extractCodes(label, jw)[0]).toMatchObject({ code: "AFF5", expired: true });
    // "Expire le 6 déc." is an end date, not a label.
    expect(extractCodes("Voir le code RC12\nExpire le 6 déc. 2026", jw)[0]).not.toHaveProperty("expired");
  });
});
