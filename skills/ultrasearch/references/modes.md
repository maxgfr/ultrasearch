# Modes and depth

`modes` prints the live list. The mode chooses the API sources and the report outline printed in `DOSSIER.md`.

| Mode | For | Sources beyond your own search | At `--depth deep`, also |
|---|---|---|---|
| `topic` | anything else | Wikipedia, IETF RFCs, MDN | |
| `bug` | an error, a failure | Stack Exchange, GitHub issues, Hacker News, RFCs, MDN | |
| `research` | papers, state of the art | arXiv, OpenAlex, Crossref, Semantic Scholar, Europe PMC | PubMed, dblp, Zenodo, Wikipedia |
| `clinical` | treatment, diagnosis, outcomes, harms | PubMed, Europe PMC, ClinicalTrials.gov, Crossref | OpenAlex, Semantic Scholar |
| `learn` | learning a subject | Wikipedia | RFCs, MDN |
| `startup` | market, competitors, pricing | Hacker News | Wikipedia |
| `deals` | discount codes | the country's deal community | |
| `flights` | evidence around a flight | none; prices come from the `flights` command | |

Reddit has no usable feed any more: search `site:reddit.com` yourself and ingest the threads.

For `bug`, search the exact error text, and check which version each fix applies to.

## Depth

| | `summary` | `standard` | `deep` |
|---|---|---|---|
| Results per API source (`--per-source`) | 4 | 6 | 10 |
| Text kept per source in the dossier | 4,000 characters | 8,000 | all |
| "Thin dossier" warning below | 3 sources | 6 | 12 |

Every page you hand over is fetched, and kept if it is on topic. `--max-sources <n>` limits how many are fetched, if cost matters.

## Files and rules by mode

The outline is free: rename, merge or drop headings. `--template <t>` (on `gather`, `ingest`) uses the outline of another mode, or `verification`.

- **research, clinical**: the engine writes `refs.bib` from the scholarly sources and refreshes it whenever the dossier changes. Give the design and size of each study next to its citation. A registered trial proves that a study exists and what it measures, not its result, unless the record says "Results posted: yes".
- **learn**: write `glossary.md`, one `**term** — definition [S#]` per line, and put exercises and their solutions in the report.
- **deals**: `codes.json`, see [deals.md](deals.md).
- **verification**: see [refcheck.md](refcheck.md).

## Language and country

`--lang <code>` sets the search language, `--region <cc>` the country when the language does not imply it (`--lang en --region de`). The engine does not translate: write your searches and `--queries` in the target language. `--since <date>` filters the sources that support dates.
