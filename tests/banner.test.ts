import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { siteBannerText } from "../src/banner.js";
import { runGather } from "../src/gather.js";
import { installFetchMock, routes } from "./fetchmock.js";
import type { GatherOptions } from "../src/types.js";

// jwpei.fr's own home page, trimmed to its announcement bar (a marquee that
// repeats its one message for the scroll) and a main block (issue #77).
const JWPEI = readFileSync(join(__dirname, "fixtures", "deals", "jwpei-marquee.html"), "utf8");
const MESSAGE = "Cyber Monday | Livraison standard offerte pendant 24 h + Jusqu’à -50 % avec les codes 26BF12 / 26BF15*";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("siteBannerText", () => {
  it("reads a shop's marquee once, however many copies the scroll carries", () => {
    expect(siteBannerText(JWPEI)).toBe(MESSAGE);
  });

  it("finds a bar by its tag or by its class / id", () => {
    expect(siteBannerText("<announcement-bar><p>Free shipping over 50 EUR</p></announcement-bar><main>x</main>")).toBe("Free shipping over 50 EUR");
    expect(siteBannerText('<div id="shopify-section-announcement"><div><span>Use code WINTER10</span></div></div>')).toBe("Use code WINTER10");
    expect(siteBannerText("<div class='promo-bar'>-20% with SAVE20</div>")).toBe("-20% with SAVE20");
  });

  it("never reads a bar a script only writes as a string (live: jwpei.fr's booster notification bar)", () => {
    const script = `<script>var o="<div id='booster-notification-bar'><div id='booster-close-notification'>X</div>"+(t=n).join(" ")+"</div>";</script>`;
    expect(siteBannerText(`${script}<main><p>Bags</p></main>`)).toBe("");
    expect(siteBannerText(`${JWPEI}${script}`)).toBe(MESSAGE);
  });

  it("is empty for a page with no bar, and for no page", () => {
    expect(siteBannerText("<header><nav>Shop</nav></header><main><p>Bags</p></main>")).toBe("");
    expect(siteBannerText("")).toBe("");
  });

  it("caps an unclosed strip instead of swallowing the page", () => {
    const text = siteBannerText(`<div class="marquee"><p>Sale now on</p>${"<p>filler line of the page</p>".repeat(2000)}`);
    expect(text.startsWith("Sale now on")).toBe(true);
    expect(text.length).toBeLessThanOrEqual(600);
  });
});

describe("gather (deals): the shop's announcement bar reaches the dossier", () => {
  function opts(over: Partial<GatherOptions>): GatherOptions {
    return {
      question: "code promo jwpei.fr",
      mode: "deals",
      depth: "summary",
      perSource: 6,
      lang: "fr",
      region: "fr",
      webEngine: "auto",
      excludeDomains: [],
      json: false,
      backends: ["host"],
      ...over,
    };
  }

  it("puts the merchant's own banner in its extract, where the codes extractor reads it", async () => {
    installFetchMock(routes([["www.jwpei.fr", { body: JWPEI }]]));
    const dir = mkdtempSync(join(tmpdir(), "us-banner-"));
    const r = await runGather(opts({ webResults: [{ url: "https://www.jwpei.fr/" }], out: dir }));
    const home = r.sources.find((s) => s.url === "https://www.jwpei.fr/")!;
    const text = readFileSync(join(dir, "sources", `${home.id}.md`), "utf8");
    expect(text).toContain(`Site banner:\n${MESSAGE}`);
    expect((home.meta?.codes ?? []).map((c) => c.code).sort()).toEqual(["26BF12", "26BF15"]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("leaves an aggregator's own bar out, and every page alone outside deals", async () => {
    const aggregator = `<html><body><div class="announcement-bar">Get the app: code APP10</div><main><p>${"Codes promo JW PEI : avec le code HELLO10, 10 % de réduction sur jwpei.fr. ".repeat(6)}</p></main></body></html>`;
    installFetchMock(
      routes([
        ["coupons.test", { body: aggregator }],
        ["www.jwpei.fr", { body: JWPEI }],
      ]),
    );
    const dir = mkdtempSync(join(tmpdir(), "us-banner-"));
    const r = await runGather(opts({ webResults: [{ url: "https://coupons.test/jw-pei" }], out: dir }));
    expect(readFileSync(join(dir, "sources", `${r.sources[0]!.id}.md`), "utf8")).not.toContain("Site banner");
    rmSync(dir, { recursive: true, force: true });

    const dir2 = mkdtempSync(join(tmpdir(), "us-banner-"));
    const r2 = await runGather(opts({ mode: "topic", webResults: [{ url: "https://www.jwpei.fr/" }], out: dir2 }));
    expect(readFileSync(join(dir2, "sources", `${r2.sources[0]!.id}.md`), "utf8")).not.toContain("Site banner");
    rmSync(dir2, { recursive: true, force: true });
  });
});
