import { runWithInput, ANYDOC_SPEC, PDF_INSPECTOR_SPEC } from "./backends/exec.js";
import { firecrawlBase, firecrawlIsExplicit, probeFirecrawl } from "./backends/firecrawl.js";
import { probeSearxng } from "./backends/searxng.js";
import {
  envName,
  firecrawlAutostartState,
  firecrawlEngine,
  firecrawlLocalAutoStarted,
  firecrawlLocalPid,
  firecrawlLocalUpdateState,
  firecrawlRole,
  searxngBase,
  searxngIsExplicit,
  type FirecrawlLocalUpdateState,
  type StackDeps,
} from "./engine.js";
import { enabledExtractors, ocrTools, ocrBudgetLeft } from "./backends/pdf.js";
import { enabledDocExtractors } from "./backends/doc.js";
import { describeBrowserRung, resolveBrowserRung } from "./browser.js";
import type { BrowserMode, ManifestServices } from "./types.js";
import { ALL_HARNESSES, detectHarness, harnessVersion } from "./harness.js";

// What the optional helpers are doing right now, and how to start them.
//
// Everything ultrasearch can lean on — the SearXNG container, Firecrawl (the
// Docker stack or the `firecrawl-local` binary), the pdf-inspector and pdftotext
// extractors — is optional and skipped in silence when absent. That silence is right per URL (a note on every page would drown
// the dossier) and wrong once per run: a container could sit up for weeks
// without ever being queried and nothing would say so. `doctor` is the answer.

export interface ServiceStatus {
  /** `describeWebSearchLane` adds a "websearch" row, so this is wider than `ServiceName`. */
  name: string;
  ok: boolean;
  /** One line: where it is / why it isn't, and what to do about it. */
  detail: string;
  /**
   * Firecrawl row only, and only when it answers: which server did —
   * `firecrawl-local <version>` (the binary) or `self-hosted` (the Docker stack).
   * Added beside `detail` so `doctor --json` readers keep their shape.
   */
  engine?: string;
  /**
   * Firecrawl row only, unless Firecrawl is off: whether a page that wants
   * Firecrawl would start Firecrawl Local here on first use (`enabled`, and
   * `why` not when it is off), and whether `firecrawl-local` is on PATH.
   * Read-only: `doctor` reports it and never starts anything.
   */
  autostart?: { enabled: boolean; why?: string; binary: boolean };
  /**
   * Firecrawl row only: true when the server that answers is the Firecrawl
   * Local ultrasearch started on first use (rather than by `firecrawl up`).
   */
  autoStarted?: boolean;
  /**
   * Firecrawl row only, and only when there is a Firecrawl Local to speak of
   * (`firecrawl-local` on PATH, or one answering): the version running, the one
   * installed and the one this engine was validated with, whether the engine
   * keeps it current, and — when it is behind — the command and log of the
   * update. `summary` is the line `doctor` prints. Local reads only: the PATH,
   * one `firecrawl-local --version`, the update files; never the network.
   */
  local?: FirecrawlLocalVersions;
}

/** What `doctor` says of the Firecrawl Local versions; see `ServiceStatus.local`. */
export interface FirecrawlLocalVersions {
  summary: string;
  running?: string;
  installed?: string;
  validated: string;
  state: FirecrawlLocalUpdateState["state"];
  restartPending: boolean;
  autoUpdate: FirecrawlLocalUpdateState["autoUpdate"];
  manual?: string;
  /** Only while it is behind: how to install the validated release by hand. */
  command?: string;
  /** Only while it is behind: the background update's log. */
  log?: string;
}

/** Host lookups `probeServices` makes, injectable so the Firecrawl row is testable without the binary. */
export interface ProbeDeps {
  /** Whether `cmd` is on PATH. */
  has?: (cmd: string) => boolean;
  /** The command line `pid` runs, or undefined when no process has it. */
  commandOf?: (pid: number) => string | undefined;
  /** The absolute path `cmd` resolves to on PATH, or undefined. For the installed `firecrawl-local`. */
  which?: (cmd: string) => string | undefined;
  /** Run a command and capture its output. For `firecrawl-local --version`. */
  run?: StackDeps["run"];
  /** A file's mtime in ms, or undefined. What invalidates the memoised installed version. */
  mtimeOf?: (path: string) => number | undefined;
}

/**
 * Installed vs running vs validated, once there is a Firecrawl Local to speak
 * of — one on PATH, or one answering — else undefined. `running` is the
 * version the caller read from the /health it already asked: nothing here
 * touches the network.
 */
function firecrawlLocalVersions(running: string | undefined, ours: boolean, deps: ProbeDeps): FirecrawlLocalVersions | undefined {
  const versionDeps: StackDeps = {};
  if (deps.which) versionDeps.which = deps.which;
  if (deps.run) versionDeps.run = deps.run;
  if (deps.mtimeOf) versionDeps.mtimeOf = deps.mtimeOf;
  if (deps.commandOf) versionDeps.commandOf = deps.commandOf;
  const s = firecrawlLocalUpdateState({ running, ours }, versionDeps);
  if (!s.binary && !s.running) return undefined;
  return {
    summary: s.summary,
    ...(s.running ? { running: s.running } : {}),
    ...(s.installed ? { installed: s.installed } : {}),
    validated: s.validated,
    state: s.state,
    restartPending: s.restartPending,
    autoUpdate: s.autoUpdate,
    ...(s.manual ? { manual: s.manual } : {}),
    ...(s.state === "current" || s.state === "ahead" ? {} : { command: s.command, log: s.log }),
  };
}

/** The rows `probeServices` can produce, in the order `doctor` prints them. */
export type ServiceName = "searxng" | "firecrawl" | "browser" | "pdf-inspector" | "pdftotext" | "ocr" | "pdf ladder" | "anydoc" | "doc ladder" | "harnesses";

const VERSION_PROBE_TIMEOUT_MS = 20_000;

async function toolVersion(cmd: string, args: string[]): Promise<string | undefined> {
  const r = await runWithInput(cmd, args, Buffer.alloc(0), VERSION_PROBE_TIMEOUT_MS);
  if (!r.ok) return undefined;
  return r.stdout.trim().split("\n")[0]?.trim() || "installed";
}

/**
 * Probe every optional service and extractor, in parallel. Never throws; a
 * probe that cannot answer is reported as unavailable, which is exactly how a
 * run treats it.
 *
 * `only` narrows the work to the rows the caller will actually print — `doctor`
 * wants all of them, `searxng status` wants one — and the rest are not probed at
 * all, which is the difference between one HTTP round-trip and two npx spawns.
 * It never reorders: whatever order it is given, the answer keeps the table's.
 */
export async function probeServices(
  opts: { firecrawl?: string; searxng?: string; browser?: BrowserMode } = {},
  only?: readonly ServiceName[],
  deps: ProbeDeps = {},
): Promise<ServiceStatus[]> {
  // Both ladders are read once and shared: two rows each depend on them, and
  // asking twice could straddle a change to the environment mid-probe.
  const rungs = enabledExtractors();
  const docRungs = enabledDocExtractors();

  // The two `npx -y` probes install into npm's shared `_npx` cache directory,
  // where two concurrent installs can wedge on the same lock. So they run in
  // series with EACH OTHER — and in parallel with everything else.
  let npxChain: Promise<unknown> = Promise.resolve();
  const afterNpx = <T>(f: () => Promise<T>): Promise<T> => {
    const p = npxChain.then(f);
    // The chain only sequences. A probe that blew up must not take the next one
    // down with it; its rejection is still delivered through `p` to the caller.
    npxChain = p.catch(() => {});
    return p;
  };

  // The fixed order `doctor` prints. `only` picks from this table without ever
  // reordering it, because `formatServices` pads the name column to the widest
  // name in the array it is handed.
  const probes: { name: ServiceName; run: () => Promise<ServiceStatus> }[] = [
    {
      name: "searxng",
      run: async () => {
        const sxBase = searxngBase({ searxng: opts.searxng });
        if (!sxBase) return { name: "searxng", ok: false, detail: "disabled (--searxng off)" };
        const up = await probeSearxng(sxBase, searxngIsExplicit({ searxng: opts.searxng }));
        return {
          name: "searxng",
          ok: up,
          detail: up ? `answering at ${sxBase}` : `not running at ${sxBase} — \`ultrasearch searxng up\``,
        };
      },
    },
    {
      name: "firecrawl",
      run: async () => {
        const fcBase = firecrawlBase(opts);
        if (!fcBase) return { name: "firecrawl", ok: false, detail: "disabled (--firecrawl off)" };
        const explicit = firecrawlIsExplicit(opts);
        const up = await probeFirecrawl(fcBase, explicit);
        // Whether a page that wants Firecrawl would start Firecrawl Local here.
        // Only on the default base: a named one is never started, only probed.
        const state = firecrawlAutostartState(deps.has ? { has: deps.has } : undefined);
        const autostart = explicit ? { enabled: false, why: `a base was named (--firecrawl / ${envName("FIRECRAWL")})`, binary: state.binary } : state;
        // Said in the detail on the default base only; a named base makes it moot.
        const autostartWords = explicit
          ? ""
          : !autostart.enabled
            ? ` · auto-start off — ${autostart.why}`
            : autostart.binary
              ? " · auto-start on — firecrawl-local starts on first use when nothing answers, cloud off"
              : " · auto-start on, but firecrawl-local is not on PATH";
        if (!up) {
          // Nothing answers, but a binary on PATH still has a version to report.
          const local = firecrawlLocalVersions(undefined, false, deps);
          return {
            name: "firecrawl",
            ok: false,
            // Distinguish "nothing there" from "something there, but not Firecrawl" —
            // a squatted port is a confusing failure to debug without being told.
            detail: `not running at ${fcBase}${explicit ? "" : " (or the port is held by another app)"} — \`ultrasearch firecrawl up\`${autostartWords}`,
            autostart,
            ...(local ? { local } : {}),
          };
        }
        // Which server answered matters: Firecrawl Local only rescues pages the
        // built-in reader could not read (a self-hosted stack reads every page
        // first), and has no search of its own (the engine skips its `/search`
        // rather than let it reach Firecrawl Cloud).
        const which = await firecrawlEngine(fcBase);
        const engine = which.kind === "firecrawl-local" ? `firecrawl-local${which.version ? ` ${which.version}` : ""}` : "self-hosted";
        // The Local on the default port that ultrasearch started (on first use or
        // with `firecrawl up`), and whether a page started it on first use — both
        // known from the pid file the engine shares with `firecrawl up`.
        const pidDeps = deps.commandOf ? { commandOf: deps.commandOf } : undefined;
        const onDefaultPort = which.kind === "firecrawl-local" && /^https?:\/\/(localhost|127\.0\.0\.1):3002$/.test(fcBase);
        const ours = onDefaultPort && firecrawlLocalPid(pidDeps) !== undefined;
        const autoStarted = onDefaultPort && firecrawlLocalAutoStarted(pidDeps);
        const local = firecrawlLocalVersions(which.kind === "firecrawl-local" ? which.version : undefined, ours, deps);
        return {
          name: "firecrawl",
          ok: true,
          detail: `answering at ${fcBase} (${engine}${which.kind === "firecrawl-local" ? ", rescue only, no /search" : ""}${autoStarted ? ", started by ultrasearch on first use" : ""})${autostartWords}`,
          engine,
          autostart,
          ...(autoStarted ? { autoStarted } : {}),
          ...(local ? { local } : {}),
        };
      },
    },
    {
      // The keyless rung next to the container that does the same job: a real
      // browser that reads JS shells and consent walls. Not probed by launching
      // it — detection and the mode are what decide whether a run will use it.
      name: "browser",
      run: async () => describeBrowserRung(resolveBrowserRung({ flag: opts.browser })),
    },
    {
      name: "pdf-inspector",
      run: async () => {
        if (!rungs.includes("pdf-inspector")) return { name: "pdf-inspector", ok: false, detail: "skipped (ULTRASEARCH_NO_NPX / ULTRASEARCH_PDF_ENGINE)" };
        const v = await afterNpx(() => toolVersion("npx", ["-y", "--prefer-offline", PDF_INSPECTOR_SPEC, "--version"]));
        return {
          name: "pdf-inspector",
          ok: !!v,
          detail: v ? `${v} (via npx)` : "unavailable — needs npm, and a prebuilt binary for this platform",
        };
      },
    },
    {
      name: "pdftotext",
      run: async () => {
        const pt = await toolVersion("pdftotext", ["-v"]);
        return { name: "pdftotext", ok: !!pt, detail: pt ?? "not installed (poppler-utils)" };
      },
    },
    {
      // OCR is the only rung that can read a scan, and it needs TWO binaries.
      // Which one is missing is the whole answer here — "OCR unavailable" would
      // send you looking in the wrong place, and copyable-pdf's own remedy for a
      // missing tesseract is an interactive `brew install` this never triggers.
      name: "ocr",
      run: async () => {
        if (!rungs.includes("ocr")) return { name: "ocr", ok: false, detail: "skipped (ULTRASEARCH_PDF_ENGINE)" };
        const { copyablePdf, tesseract } = await ocrTools();
        return {
          name: "ocr",
          ok: copyablePdf && tesseract,
          detail:
            copyablePdf && tesseract
              ? `copyable-pdf + tesseract, ${ocrBudgetLeft()} document(s) per run (ULTRASEARCH_OCR_MAX)`
              : !copyablePdf && !tesseract
                ? "not installed — `brew install maxgfr/tap/copyable-pdf tesseract` (scanned PDFs stay unreadable)"
                : copyablePdf
                  ? "copyable-pdf is installed but tesseract is not — `brew install tesseract`"
                  : "tesseract is installed but copyable-pdf is not — `brew install maxgfr/tap/copyable-pdf`",
        };
      },
    },
    { name: "pdf ladder", run: async () => ({ name: "pdf ladder", ok: true, detail: rungs.join(" → ") }) },
    {
      // The office-document converter. It needs Node 20+, one version above this
      // package's own floor, so "unavailable" here is a normal outcome on a Node
      // 18 host rather than a misconfiguration — say so instead of implying a fix.
      name: "anydoc",
      run: async () => {
        if (!docRungs.includes("anydoc")) return { name: "anydoc", ok: false, detail: "skipped (ULTRASEARCH_NO_NPX / ULTRASEARCH_DOC_ENGINE)" };
        const v = await afterNpx(() => toolVersion("npx", ["-y", "--prefer-offline", ANYDOC_SPEC, "--version"]));
        return {
          name: "anydoc",
          ok: !!v,
          detail: v ? `${v} (via npx)` : "unavailable — needs npm, Node 20+, and a prebuilt binary for this platform",
        };
      },
    },
    {
      name: "doc ladder",
      run: async () => ({
        name: "doc ladder",
        ok: docRungs.length > 0,
        // An empty ladder is not a broken one, but it does mean every .docx/.pptx a
        // run meets will be refused — worth saying plainly rather than printing "".
        detail: docRungs.length ? docRungs.join(" → ") : "disabled — office documents will be refused, not read",
      }),
    },
    {
      // The agent CLIs `--harnesses` can ask (src/harness.ts): which harness this
      // runs in, and which other ones are installed. Never a model call.
      name: "harnesses",
      run: async () => {
        const current = detectHarness();
        const versions = await Promise.all(ALL_HARNESSES.map((h) => harnessVersion(h)));
        const installed = ALL_HARNESSES.filter((_, i) => !!versions[i]);
        const others = installed.filter((h) => h !== current);
        return {
          name: "harnesses",
          ok: others.length > 0,
          detail:
            `current: ${current ?? "none detected"} · installed: ${installed.length ? installed.join(", ") : "none"}` +
            (others.length ? ` — \`--harnesses auto\` would use ${others.join(", ")}` : " — no other harness for --harnesses"),
        };
      },
    },
  ];

  const wanted = only ? probes.filter((p) => only.includes(p.name)) : probes;
  // `Promise.all` keeps the table's order whatever order the probes finish in.
  return Promise.all(wanted.map((p) => p.run()));
}

/**
 * Whether the Firecrawl a run reads with is Firecrawl Local standing by as the
 * rescue rung: answering on the base, or — nothing there yet on the default
 * base — installed and allowed to start itself on first need. Starts nothing:
 * the memoised probe and `/health` only (`firecrawlRole`), plus a PATH lookup.
 */
export async function firecrawlLocalStandingBy(opts: { firecrawl?: string } = {}, deps: Pick<ProbeDeps, "has"> = {}): Promise<boolean> {
  if ((await firecrawlRole(opts)) !== "rescue") return false;
  const base = firecrawlBase(opts);
  if (base && (await probeFirecrawl(base, firecrawlIsExplicit(opts)))) return true;
  const autostart = firecrawlAutostartState(deps.has ? { has: deps.has } : undefined);
  return autostart.enabled && autostart.binary;
}

/**
 * One line summarising what the optional helpers did during a run, for the
 * dossier notes. Says "not used" explicitly rather than staying quiet — a helper
 * that contributed nothing is exactly the case worth surfacing.
 */
export function describeServices(s: ManifestServices): string {
  const parts: string[] = [];
  parts.push(
    s.searxng.requested ? `searxng ${s.searxng.sources ? `✓ ${s.searxng.sources} result(s)` : "✗ no results"}` : "searxng not in this mode's backends",
  );
  // Firecrawl Local reads only what the built-in reader could not, so a run
  // where every page read fine leaves it idle by design — not "unused".
  parts.push(
    s.firecrawl.local
      ? s.firecrawl.pages
        ? `firecrawl-local ✓ rescued ${s.firecrawl.pages} page(s)`
        : "firecrawl-local standing by (rescued no page)"
      : s.firecrawl.pages
        ? `firecrawl ✓ ${s.firecrawl.pages} page(s)`
        : "firecrawl ✗ not used",
  );
  // Only when the rung was on: with it off nothing could have been rendered, and
  // `doctor` is where "why is it off" is answered.
  if (s.browser) parts.push(s.browser.pages ? `browser ✓ ${s.browser.pages} page(s)` : "browser ✗ not used");
  const pdf = Object.entries(s.pdf);
  if (pdf.length) parts.push(`pdf ${pdf.map(([k, n]) => `${k} ✓ ${n}`).join(", ")}`);
  const doc = Object.entries(s.doc ?? {});
  if (doc.length) parts.push(`doc ${doc.map(([k, n]) => `${k} ✓ ${n}`).join(", ")}`);
  return parts.join(" · ") + ". Run `ultrasearch doctor` to see what is available.";
}

/** Render `probeServices` output as the lines `doctor` prints. */
export function formatServices(rows: ServiceStatus[]): string {
  const w = Math.max(...rows.map((r) => r.name.length));
  // The Firecrawl Local versions go on a line of their own, under the detail.
  const under = " ".repeat(w + 6);
  return rows
    .flatMap((r) => [`  ${r.ok ? "✓" : "✗"} ${r.name.padEnd(w)}  ${r.detail}`, ...(r.local ? [`${under}versions ${r.local.summary}`] : [])])
    .join("\n");
}

/**
 * The web-search lane, as `doctor` reports it.
 *
 * It cannot be probed: the tool lives in the caller's harness, not in this
 * process. What CAN be checked is whether a given run actually used one — and
 * that is the failure worth catching, because it is invisible everywhere else.
 * A dossier built without a lane looks exactly like one built with a bad lane.
 */
export function describeWebSearchLane(manifest?: { webSearch?: { supplied: number; rejected: number; kept: number }; searchProfile?: string }): ServiceStatus {
  if (!manifest) {
    return {
      name: "websearch",
      ok: true,
      detail: "the PRIMARY engine — supplied by you, not probeable here. Run `queries`, then `gather --web-results <f.json>`.",
    };
  }
  const ws = manifest.webSearch;
  if (!ws?.supplied) {
    return {
      name: "websearch",
      ok: false,
      detail: "this run had NO lane — discovery fell back to the best-effort keyless engines. Top it up: `ingest --run <dir> --web-results <f.json>`.",
    };
  }
  return {
    name: "websearch",
    ok: true,
    detail: `${ws.supplied} hit(s) supplied → ${ws.kept} kept${ws.rejected ? ` (${ws.rejected} rejected)` : ""}${manifest.searchProfile ? `, --search ${manifest.searchProfile}` : ""}`,
  };
}

// --- container lifecycle ---------------------------------------------------
//
// Driven by the engine, which embeds the compose file. `ultrasearch searxng up`
// therefore works from any install — `npx skills add`, a curled bundle, a
// Homebrew cellar — and not only from a checkout with docker-compose.yml beside
// the source, which is where the previous version gave up with a "not found".
//
// `status` deliberately does NOT go through it: `docker compose ps` answers
// whether a container is running, and what a run cares about is whether the
// endpoint ANSWERS. probeServices above is the honest question.
export { stackControl } from "./engine.js";
