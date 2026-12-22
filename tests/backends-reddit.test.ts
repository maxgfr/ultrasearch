import { afterEach, expect, it, vi } from "vitest";
import { redditBackend } from "../src/backends/reddit.js";
import { unanswered } from "../src/backends/registry.js";
import { makeCtx } from "./ctx.js";
import { installFetchMock } from "./fetchmock.js";

afterEach(() => vi.unstubAllGlobals());

// Live on 2026-12-22, every feed — search, subreddit, thread — was this 404.
it("asks Reddit nothing since its feeds closed, and hands the search to the agent", async () => {
  const spy = installFetchMock(() => ({ status: 404, body: "<feed><title>Not Found</title></feed>" }));
  const r = await redditBackend(makeCtx("decathlon promo code"));
  expect(spy).not.toHaveBeenCalled();
  expect(r.items).toEqual([]);
  expect(r.notes.join(" ")).toContain("site:reddit.com decathlon promo code");
  expect(unanswered([r])).toMatchObject([{ backend: "reddit" }]);
});
