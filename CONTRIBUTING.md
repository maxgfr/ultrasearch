# Contributing to ultrasearch

Thanks for helping! ultrasearch ships as **one committed, dependency-free
bundle** (`scripts/ultrasearch.mjs`) built from the TypeScript in `src/`. Agents
run the bundle directly with `node` — no install at skill-use time.

## Dev setup

```bash
pnpm install            # devDeps only (tsup, vitest, typescript, semantic-release)
pnpm run build          # src/ → scripts/ultrasearch.mjs (tsup) → mirrored into skills/
pnpm run typecheck      # tsc --noEmit
pnpm run lint           # biome ci .
pnpm test               # vitest, fully offline (network is mocked)
pnpm run test:coverage  # same, with the coverage ratchet (see vitest.config.ts)
pnpm run check:build    # the composite gate: rebuild + mirror + both bundles
                        # committed byte-identical + verify:bundle
pnpm run eval           # offline eval suite (gates CI)
```

To try the in-repo skill with your agent, `npx skills add .` installs it from
`skills/ultrasearch/` (add `-a <agent>` to target one). The install output
(`.agents/skills/`, `.claude/skills/`, `skills-lock.json`) is gitignored — never commit it.

`check:build` is the one to run before pushing: it rebuilds, re-mirrors, fails if
either committed bundle differs, and then runs `verify:bundle` (install shape +
the doc↔CLI drift gate).

## The golden rules

1. **Edit `src/`, never `scripts/ultrasearch.mjs` by hand.** The bundle is
   generated. Run `pnpm run build` and commit the regenerated bundle alongside
   your source change. CI fails (`check:build`) if the committed bundle is stale.
2. **No runtime dependencies.** Anything you need (e.g. a markdown renderer)
   must be hand-rolled or tsup-inlined into the bundle. `package.json` has
   `devDependencies` only.
3. **Tests stay offline.** Backends must go through the single HTTP layer in
   `src/backends/fetch.ts`; tests stub `globalThis.fetch` with fixtures. Never
   hit the live network in `vitest run`.
   Dependency bumps come from dependabot. A **vitest major** gets a pull request
   of its own, never folded into another: the coverage thresholds in
   `vitest.config.ts` are tuned to the current major's instrumentation, and a
   new one moves the numbers the ratchet compares.
4. **The Node-18 floor is real.** The bundle declares `engines.node >=18`. Don't
   use a Node 20+ runtime API in `src/` — CI runs the committed bundle on Node 18.

## The vendored engine

Most of what this repo does to the web is not written here. `webindex`
(github.com/maxgfr/webindex) owns HTTP, extraction, the PDF and office ladders,
ranking, the container stack and the whole MCP protocol; `src/vendor/` holds its
published bundle, pinned by tag and SHA-256, and tsup inlines it so the skill
still ships as one file with no install.

**Everything in `src/` reaches it through `src/engine.ts` — never
`src/vendor/*` directly.** That module calls `configure()` once, so you cannot
obtain an engine function without first importing the module that configured it.
There is no ordering hazard to remember and no entry point that can forget.

Three scripts keep the arrangement honest, all wired into `check:build`:

| Script | What it refuses |
|---|---|
| `sync-engine.mjs --check` | A **tampered** vendor (bytes differ from the pin) or a **stale** one (pinned below `minRef`). The second matters because tsup inlines the bundle: a stale pin ships old behaviour with every test green. |
| `verify-engine-usage.mjs` | A local declaration that **shadows** an engine export — exported or not — unless it is argued for in `engine-forks.json`. Also a drop below the usage floor, which would mean a whole layer quietly stopped being used. |
| `verify-skill-bundle.mjs` | A skill directory that would not install, and any drift between the flags the docs name and the flags the CLI has. |

Two rules follow from this, and both are easy to get wrong:

- **Adopting an engine export and bumping `minRef` happen in the SAME commit.**
  Deleting a local copy while pinned to a release that lacks its replacement
  builds green and ships broken.
- **`engine-forks.json` is a ratchet.** Entries may leave, never arrive. A fork
  that no longer matches anything also fails, so the list cannot rot into
  bookkeeping nobody trusts.

To pull a new engine release: `node scripts/sync-engine.mjs --ref vX.Y.Z`, then
`pnpm run check:build`. A daily workflow does this automatically and fails loudly
rather than opening a pull request.

## Commits & releases

We use [Conventional Commits](https://www.conventionalcommits.org/). On every
push to `main`, semantic-release computes the next version (`feat` → minor,
`fix` → patch, `!`/`BREAKING CHANGE` → major), syncs it across `package.json`,
`src/types.ts` and `SKILL.md` via `scripts/sync-version.mjs`, rebuilds the
bundle, tags `v<version>`, and creates the GitHub release.

## The skill bundle's own invariants

The skill ships from `skills/ultrasearch/`, and `scripts/verify-skill-bundle.mjs`
enforces four things that are easy to trip:

1. **No `SKILL.md` at the repo root** — `skills add` would install it alone,
   dropping the engine and the references.
2. **`references/` is bidirectional** — every `references/*.md` on disk must be
   mentioned in `SKILL.md`, and every mentioned file must exist. Adding a
   reference without linking it fails CI.
3. **Docs ⊆ CLI** — every `--flag` appearing in `SKILL.md` or any
   `references/*.md` must be a real flag, and every CLI flag must appear in
   `HELP`. (`SKILL.md` promises `--help` is the full surface.)
4. **One `--web-engine` value list** — the canonical enumeration lives in
   `references/backend-apis.md` and must match `ALL_WEB_ENGINES` exactly. At
   least one such list must exist, so reformatting it away also fails.

`skills/ultrasearch/SKILL.md` is additionally pinned by `tests/skill-md.test.ts`:
the version tracks `src/types.ts`, the description must stay ≤1000 chars, the
file must stay under 10 KB (it is loaded whole on every use), and each safety
rule must be stated exactly once. Put what only some runs need in a reference,
and what a command prints in `HELP`: `<command> --help` selects from it through
the flag table in `src/command-help.ts`.

## Adding a backend

1. Add a file in `src/backends/` exporting a `Backend` handler.
2. Register it in `src/backends/registry.ts`.
3. Add it to the relevant mode profiles in `src/modes/`.
4. Add a fixture in `tests/fixtures/` and a parse test.
5. Say what it covers and its limits in
   `skills/ultrasearch/references/backend-apis.md`; the endpoint belongs in the
   code.
6. If it is a web-discovery engine, update the canonical `--web-engine`
   enumeration in `skills/ultrasearch/references/backend-apis.md` — invariant 4
   above fails otherwise.

## Adding a mode

1. Add `src/modes/<mode>.ts` with a `ModeProfile` (backend priority + template).
2. Register it in `src/modes/registry.ts`.
3. Document the profile in `skills/ultrasearch/references/modes.md`. The
   template needs no copy there: `DOSSIER.md` prints it.
4. Give each `## ` template heading a facet in `FACET_PATTERNS` (`src/plan.ts`)
   that no other mode's heading matches — the table stops at the first match.

## Adding an extra

An extra is an artifact a mode produces besides the dossier (`refs.bib`,
`codes.json`).

1. Add the name to `ModeExtra` in `src/types.ts` — the compiler then refuses to
   build until step 2 is done.
2. Add its entry to `EXTRAS` in `src/extras.ts`: the `files` it writes, an
   optional `annotate(text, source, manifest)` that records what it needs on
   `Source.meta` while the full text is in hand (it must be idempotent — `merge`
   re-annotates), and `write(ctx)`, which writes the artifact through
   `writeArtifact` and returns the lines to put in DOSSIER.md (or none).
3. List it in the mode's `extras`. Nothing else to wire: `writeDossierIndex`
   runs it on every path that rewrites a dossier, and `--stdout` streams its
   `files`.
4. Test it through a real path (gather, ingest, merge) — see
   `tests/extras.test.ts`.
