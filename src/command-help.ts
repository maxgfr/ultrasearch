// `ultrasearch <command> --help`: the part of HELP one command needs.
//
// HELP stays the single text; this only selects from it, so the two cannot
// disagree. The whole of it is over 20 KB, which an agent asking for one
// command's flags should not have to read.

const GATHER = [
  "q",
  "mode",
  "template",
  "depth",
  "web-results",
  "search",
  "out",
  "force",
  "lang",
  "region",
  "since",
  "queries",
  "backends",
  "web-engine",
  "pages",
  "web-breadth",
  "rounds",
  "seed-domains",
  "exclude-domains",
  "max-sources",
  "per-source",
  "url",
  "searxng",
  "firecrawl",
  "browser",
  "harnesses",
  "concurrency",
  "cache",
  "no-cache",
  "stdout",
  "json",
];
const FETCH = ["url", "out", "q", "title", "cite-url", "browser", "harnesses", "firecrawl", "no-cache", "json"];

/** The flags each command reads. A flag no command lists fails tests/command-help.test.ts. */
export const COMMAND_FLAGS: Record<string, readonly string[]> = {
  flights: ["q", "url", "offers", "flex", "nights", "adults", "cabin", "lang", "compare-lang", "region", "browser"],
  gather: GATHER,
  lookup: ["q", "urls", "url", "web-results", "run", "out", "max-sources", "lang", "browser", "firecrawl", "no-cache", "json"],
  queries: ["q", "mode", "depth", "lang", "json"],
  search: [
    "backend",
    "q",
    "url",
    "web-results",
    "mode",
    "depth",
    "lang",
    "region",
    "since",
    "per-source",
    "pages",
    "searxng",
    "firecrawl",
    "browser",
    "concurrency",
    "no-cache",
    "json",
  ],
  fetch: FETCH,
  "add-source": FETCH,
  ingest: ["run", "web-results", "urls", "files", "url", "text", "as", "title", "q", "template", "browser", "harnesses", "firecrawl", "no-cache", "json"],
  refcheck: ["refs", "citing", "out", "offline", "force", "json"],
  render: ["run", "out", "no-html", "no-md", "stdout", "json"],
  check: ["run", "answer", "semantic", "require-verify", "strict-numerals", "fail-on-wall", "min-sources", "json"],
  relink: ["run", "list", "id", "url", "title", "json"],
  drop: ["run", "id", "where", "dry-run", "json"],
  modes: ["json"],
  doctor: ["run", "searxng", "firecrawl", "browser", "json"],
  mcp: ["transport", "run", "root", "port", "bind", "allow-origin", "allow-remote", "max-response-bytes"],
  brainstorm: ["q", "mode", "backends", "url", "lang", "region", "since", "pages", "out", "searxng", "firecrawl", "browser", "no-cache", "stdout", "json"],
  plan: ["q", "mode", "depth", "subquestions", "max-subquestions", "run-root", "stdout", "json"],
  merge: ["runs", "master", "q", "mode", "force", "json"],
  verify: ["run", "apply", "shards", "shard", "max-verify", "json"],
  orchestrate: ["run", "phase", "eco", "list", "browser"],
  browser: ["url"],
  human: ["run", "list", "id", "timeout", "firecrawl", "json"],
  searxng: ["searxng"],
  firecrawl: ["firecrawl"],
};

// Read, or accepted without effect, and left out of a command's help: the long
// form of --q, --run for --out and back, and the two flags a host may append to
// any command it runs (--cache, the default; --stdout, where nothing is written
// or where the refusal says why it must be).
const QUIET: Record<string, readonly string[]> = {
  flights: ["stdout", "json"],
  lookup: ["stdout"],
  queries: ["stdout"],
  search: ["stdout"],
  modes: ["stdout"],
  doctor: ["stdout"],
  check: ["out", "stdout"],
  fetch: ["run", "stdout"],
  "add-source": ["run", "stdout"],
  ingest: ["out", "stdout"],
  refcheck: ["run", "stdout"],
  relink: ["out", "stdout"],
  drop: ["out", "stdout"],
  human: ["out", "stdout"],
  verify: ["out", "stdout"],
  merge: ["stdout"],
  orchestrate: ["stdout"],
};

/**
 * What each command takes, and all it takes: any other flag is refused before
 * the command starts. `relink --dry-run` used to relink, and `drop --list` to
 * drop, because a flag of one command parsed on every other.
 */
export const ACCEPTED_FLAGS: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(COMMAND_FLAGS).map(([command, flags]) => [
    command,
    [...flags, ...(flags.includes("q") ? ["question"] : []), ...(flags.includes("no-cache") ? ["cache"] : []), ...(QUIET[command] ?? [])],
  ]),
);

/** The flag that makes a command show what it would do. */
export const PREVIEW_FLAG: Record<string, string> = { drop: "dry-run", relink: "list", human: "list", orchestrate: "list" };

/** HELP as entries: a line indented by two, with the deeper-indented lines under it. */
function entries(help: string): { head: string; text: string }[] {
  const out: { head: string; text: string }[] = [];
  for (const line of help.split("\n")) {
    if (/^ {2}\S/.test(line)) out.push({ head: line.trim(), text: line });
    else if (/^ {3,}\S/.test(line) && out.length) out.at(-1)!.text += `\n${line}`;
  }
  return out;
}

/** The usage, the description and the options of one command; all of HELP for an unknown one. */
export function helpFor(help: string, command: string | undefined): string {
  const flags = command === undefined ? undefined : COMMAND_FLAGS[command];
  if (!command || !flags) return help;
  const name = command === "add-source" ? "fetch" : command;
  const all = entries(help);
  const usage = all.filter((e) => new RegExp(`^ultrasearch ${name}(\\s|$)`).test(e.head));
  const about = all.filter((e) => {
    const names = /^([a-z]+(?:\s\|\s[a-z]+)*)\s/.exec(e.head)?.[1];
    return names?.split("|").some((n) => n.trim() === name);
  });
  const options = all.filter((e) => e.head.startsWith("-") && flags.some((f) => new RegExp(`--${f}(?![a-z0-9-])`).test(e.head)));
  const block = (title: string, list: { text: string }[]) => (list.length ? [title, ...list.map((e) => e.text), ""] : []);
  return [...block("Usage:", usage), ...block("What it does:", about), ...block("Options:", options), "All commands: ultrasearch --help", ""].join("\n");
}
