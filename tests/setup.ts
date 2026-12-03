// The on-disk fetch cache is ON by default (see buildGatherOptions), so a test
// that drives the CLI could otherwise write into the real
// $TMPDIR/ultrasearch/cache and — on a second run inside the 24h TTL — be served
// a page from disk instead of the mocked network. That would make the suite
// depend on machine state, breaking the "tests stay offline and deterministic"
// golden rule. Give every test run its own throwaway cache dir instead.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const dir = mkdtempSync(join(tmpdir(), "us-test-cache-"));
process.env.ULTRASEARCH_CACHE_DIR = dir;
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

// Firecrawl defaults to http://localhost:3002 and is gated by an availability
// probe. Under a stubbed global fetch that probe would SUCCEED (the mock answers
// every URL), so every test would silently route its extraction through a fake
// Firecrawl. Disable it globally; the tests that exercise Firecrawl pass an
// explicit base (`{ firecrawl: "http://fc.test" }`), which overrides this.
process.env.ULTRASEARCH_FIRECRAWL = "off";

// A page that wants Firecrawl on the default base starts Firecrawl Local when
// `firecrawl-local` is on PATH — a real, detached server, from the developer's
// PATH. Never from a suite: the tests that unset ULTRASEARCH_FIRECRAWL to reach
// the default base must find nothing there, not a server they started. And
// `firecrawl up|down|status` picks that same binary in `auto`, so the suite pins
// the Docker stack; tests/services.test.ts sets `auto` where it means to.
process.env.ULTRASEARCH_FIRECRAWL_AUTOSTART = "0";
// Auto-start off already turns the engine's upkeep of Firecrawl Local off (a
// background `cargo install` of the validated release, and a restart of a
// server it started). Pinned on its own too, so no test that turns auto-start
// back on can ever reach cargo or restart a developer's server.
process.env.ULTRASEARCH_FIRECRAWL_AUTOUPDATE = "0";
process.env.ULTRASEARCH_FIRECRAWL_ENGINE = "docker";

// SearXNG now defaults to http://localhost:8888 behind the same kind of probe,
// so it needs the same treatment for the same reason: a stubbed fetch would make
// the probe succeed and every discovery test would route through a fake SearXNG.
// The tests that exercise it pass an explicit base (`{ searxng: "http://sx.test" }`).
process.env.ULTRASEARCH_SEARXNG = "off";

// The PDF extractor ladder shells out to npx (pdf-inspector) and pdftotext. In a
// test that would mean network access, ~90s timeouts, and results that depend on
// which tools the developer happens to have installed — the opposite of an
// offline, deterministic suite. Pin it to the built-in reader; the tests that
// exercise other rungs set ULTRASEARCH_PDF_ENGINE or pass `engines` themselves.
process.env.ULTRASEARCH_PDF_ENGINE = "native";

// The office-document ladder shells out to npx (anydoc) too, and unlike the PDF
// one it has no built-in last rung to pin it to — so `none` disables it. The
// tests that exercise a rung pass `engines` themselves. This also keeps the
// default assertion honest: an office document nothing can read must REFUSE,
// which is the regression tests/doc-extract.ts pins.
process.env.ULTRASEARCH_DOC_ENGINE = "none";

// OCR shells out to copyable-pdf + tesseract and rasterises at 300 DPI: machine-
// dependent, and seconds per page. A budget of 0 switches the rung off for the
// whole suite; tests/pdf-ocr.test.ts drives it with the subprocess layer stubbed.
process.env.ULTRASEARCH_OCR_MAX = "0";

// The browser rung renders a page in a real, separate Chrome/Brave whenever the
// built-in read is refused or walled — and it is ON by default wherever a
// browser is installed and a window can be shown, which is every developer
// laptop. A test that reached it would open a window, depend on which browser
// the machine has, and touch the network. Force it off for the whole suite;
// the tests of the rung itself inject detection and stub the engine's reads.
process.env.ULTRASEARCH_BROWSER_FETCH = "off";

// The scholarly APIs back off on a 429/503 (src/backends/backoff.ts): 1 s, then
// 2 s, between three attempts. Every failure-path test would pay those seconds
// for nothing, so the exponential base is 0 for the whole suite; the back-off
// tests themselves inject their own sleep and assert the waits it was asked for.
process.env.ULTRASEARCH_BACKOFF_MS = "0";
// Same for the per-host pacing of rate-capped APIs (NCBI: 3 requests/s): the
// pacing test sets its own gap.
process.env.ULTRASEARCH_NCBI_INTERVAL_MS = "0";

// gather, ingest and fetch hand a page a challenge stopped to the person at the
// machine before they end, and wait for them (src/human.ts) — wherever a window
// can be shown, which is every developer laptop. A test must never wait on
// anyone: 0 turns that off for the suite; tests/human.test.ts turns it back on.
process.env.ULTRASEARCH_HUMAN_TIMEOUT_MS = "0";
// Nor ask anyone anything: a handoff hands over unasked; tests/human.test.ts fakes the question.
process.env.ULTRASEARCH_HUMAN_ASK = "always";
