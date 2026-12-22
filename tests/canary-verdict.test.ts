// What an empty network canary means. The cases are what the weekly run really
// recorded between November and 2026-12-21, green every time.
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM shared with evals/run.mjs, no declaration file.
import { fold, judge, PATIENCE } from "../evals/canary.mjs";

const silent = (id: string, extra = {}) => ({ id, verdict: "silent", why: "HTTP 503", ...extra });

describe("judge", () => {
  it("tells an upstream that answered from one that did not", () => {
    expect(judge(7, undefined).verdict).toBe("ok");
    expect(judge(0, { unanswered: [{ backend: "mojeek", why: "Mojeek unreachable (status 403)." }] })).toMatchObject({
      verdict: "silent",
      why: expect.stringContaining("403"),
    });
    expect(judge(0, { notes: ["Hacker News returned no results."] }).verdict).toBe("drift");
    expect(
      judge(0, { unanswered: [{ backend: "openalex", why: "OpenAlex search failed: it answered with something other than its JSON (HTTP 200)." }] }).verdict,
    ).toBe("drift");
    expect(judge(0, { unanswered: [{ backend: "reddit", why: "Reddit search unreachable (status 404)." }] }).verdict).toBe("drift");
    expect(judge(0, undefined).verdict).toBe("drift");
  });
});

describe("fold", () => {
  it("is red at once on drift, whoever drifted", () => {
    expect(fold(undefined, [{ id: "a", verdict: "drift", why: "no result read", mayBlock: true }])).toMatchObject({
      red: true,
      findings: ["a: no result read"],
    });
  });

  it("is red once a silence has lasted, and starts again after an answer", () => {
    let state: unknown;
    for (let i = 1; i < PATIENCE; i++) expect((state = fold(state, [silent("a")])).red).toBe(false);
    expect((state = fold(state, [silent("a")])).red).toBe(true);
    expect((state = fold(state, [{ id: "a", verdict: "ok" }]))).toMatchObject({ red: false, missed: { a: 0 } });
    expect(fold(state, [silent("a")]).red).toBe(false);
  });

  it("never goes red over an upstream that blocks CI addresses by policy", () => {
    let state: unknown;
    for (let i = 0; i < PATIENCE + 3; i++) state = fold(state, [silent("mojeek", { mayBlock: true })]);
    expect(state).toMatchObject({ red: false, missed: { mojeek: PATIENCE + 3 } });
  });
});
