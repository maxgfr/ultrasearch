import { runWithInput } from "./backends/exec.js";
import { setHarnessRunner } from "./engine.js";

// Other agent harnesses (Claude Code, Codex, OpenCode) as an opt-in search lane
// and wall reader — `--harnesses`, issue #79. The implementation lives in the
// shared webindex engine (≥ 1.38): detection, the read-only one-shot
// invocations, JSON and event-stream parsing, the walls-only rule and the
// budget. Its env knobs carry this skill's prefix through configure():
// ULTRASEARCH_HARNESS, ULTRASEARCH_HARNESS_TIMEOUT, ULTRASEARCH_HARNESS_MAX_READS.
//
// Everything here reaches the engine through THIS module, for one reason: the
// engine's harness calls are routed through src/backends/exec.ts's
// runWithInput, the subprocess seam the suite stubs. Without that the engine
// would spawn its own processes and a test could start a real agent CLI. The
// lambda reads the import binding at call time, so a vi.mock of exec.js is
// what it calls.
setHarnessRunner((cmd, args, input, timeoutMs, opts) => runWithInput(cmd, args, input, timeoutMs, opts));

export {
  ALL_HARNESSES,
  detectHarness,
  firstJsonObject,
  type HarnessHit,
  harnessMaxReads,
  type HarnessName,
  type HarnessRead,
  type HarnessSearch,
  harnessTimeoutMs,
  harnessVersion,
  harnessWorthReading,
  readOpencodeEvents,
  readVia,
  type ResolvedHarnesses,
  resolveHarnesses,
  searchVia,
  worthAHarness,
} from "./engine.js";
