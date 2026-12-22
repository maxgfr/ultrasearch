import { describe, expect, it } from "vitest";
import { redactDeep, redactText, redactUrl, urlSecrets } from "../src/redact.js";

// Values in two parts, so that no line here looks like a token to a scanner.
const V = ["9f3Kq7Lm2Xz8", "Bv4Nc6Wt1Rp5"].join("");

describe("redactUrl", () => {
  it("removes the credential and leaves every other byte", () => {
    for (const [given, kept] of [
      [`https://e.test/a?access_token=${V}`, "https://e.test/a"],
      [`https://e.test/a?x=1&api_key=${V}&y=%C3%A9#sec=2`, "https://e.test/a?x=1&y=%C3%A9#sec=2"],
      [`https://e.test/a?X-Amz-Date=1&X-Amz-Signature=${V}&X-Amz-Security-Token=${V}`, "https://e.test/a?X-Amz-Date=1"],
      [`https://b.test/f.pdf?sv=2022&sig=${V}%3D`, "https://b.test/f.pdf?sv=2022"],
      [`https://e.test/a?key=${V}`, "https://e.test/a"],
      [`https://user:${V}@e.test/a`, "https://e.test/a"],
      [`https://e.test/cb#access_token=${V}&state=1`, "https://e.test/cb#state=1"],
      [`https://e.test/#/doc?id=4&token=${V}`, "https://e.test/#/doc?id=4"],
      [`https://e.test/a;jsessionid=${V}?p=1`, "https://e.test/a?p=1"],
      [`https://e.test/go?to=https%3A%2F%2Fz.test%2F%3Fpassword%3D${V}`, "https://e.test/go?to=https%3A%2F%2Fz.test%2F"],
      ["https://e.test/news?email=jane%40doe.test&id=7", "https://e.test/news?id=7"],
    ] as const) {
      expect(redactUrl(given), given).toBe(kept);
      expect(urlSecrets(given).length, given).toBeGreaterThan(0);
    }
  });

  it("leaves an ordinary link as it is, down to its encoding", () => {
    for (const url of [
      "https://e.test/s?q=api+key%20rotation&page=2&utm_source=x",
      "https://e.test/a?key=chapter-2&code=PROMO20&hash=summary",
      "https://e.test/a?file=v1&key=reports/2026/3f2a99bbccdd3344556677889900.pdf",
      "https://dex.test/swap?token=ETH&token=0x6b175474e89094c44da98b954eedeac495271d0f",
      "https://e.test/list?pageToken=CAUQAA9f3Kq7Lm2Xz8Bv4Nc6",
      "https://docs.test/auth?access_token=YOUR_ACCESS_TOKEN&api_key={api_key}",
      "https://e.test/profile?user=jane",
      "https://e.test/?",
      "https://e.test/a#:~:text=token%3Dabc",
      "https://web.archive.org/web/2020/https://e.test/a?x=1",
      "file:///tmp/a b?.txt",
      "mailto:jane@doe.test",
      "S1",
    ]) {
      expect(redactUrl(url)).toBe(url);
      expect(urlSecrets(url)).toEqual([]);
    }
  });
});

describe("redactText and redactDeep", () => {
  it("clean the URLs of a text, and nothing around them", () => {
    expect(redactText(`See [the page](https://e.test/a?token=${V}).`)).toBe("See [the page](https://e.test/a).");
    expect(redactText(`{"url":"https://e.test/a?x=1&token=${V}","n":1}`)).toBe('{"url":"https://e.test/a?x=1","n":1}');
    expect(redactText("password=hunter2 is a bad password")).toBe("password=hunter2 is a bad password");
  });

  it("copy a value only when something in it changed", () => {
    const clean = { a: ["https://e.test/a", 1], b: null };
    expect(redactDeep(clean)).toBe(clean);
    expect(redactDeep({ n: [`https://e.test/a?token=${V}`] })).toEqual({ n: ["https://e.test/a"] });
  });
});
