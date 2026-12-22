# Where sources come from

Read this when retrieval is thin, blocked or off target. A source that fails is named in the dossier and never stops the run.

## How wide to search (`--search`)

| Profile | Uses |
|---|---|
| `light` | your hits and the API sources of the mode. Default with `--web-results` |
| `full` | the same, plus the free search engines below. Default without `--web-results`; useful when your own search came back thin |
| `max` | the same as `full` with every limit raised, `--depth deep`, and Firecrawl's search. It expects both containers, so ask the user first |

Accepted values: `--search auto|light|full|max`. A wider search finds more and ranks worse: on commercial subjects, blog posts written around the question outrank the specification that answers it.

`--queries "a|b|c"` replaces the wording sent to the API sources and free engines, `--seed-domains a,b` searches up to 3 hosts with `site:`, and `--exclude-domains a,b` drops hosts. Only with `full` or `max`: `--pages <n>` and `--web-breadth <n>` (result pages and engines, up to 5) and `--rounds 2` (a second search on poorly covered terms).

`--web-engine auto|searxng|firecrawl|ddg|ddglite|mojeek|marginalia|host` picks one engine; `host` means only your own hits.

`--backends a,b` replaces the whole source list of the mode, and cancels `--search`, `--web-engine`, `--seed-domains`, `--rounds` and your `--web-results` unless `host` is listed.

`search --backend <name> --q "<query>"` tries one source and writes nothing.

## Sources

None needs a key. "One query" means a single wording is sent per run, to respect the limit.

| Name | Covers | Limits |
|---|---|---|
| `wikipedia` | encyclopedia, in the `--lang` language | |
| `stackexchange` | Stack Overflow, Server Fault, Super User, Ask Ubuntu, Unix & Linux | daily quota; one query |
| `github` | issues and pull requests | about 10 requests a minute; one query |
| `hackernews` | stories and discussions | |
| `standards` | IETF RFCs, MDN | |
| `arxiv` | preprints, full text when an HTML version exists | |
| `openalex`, `crossref` | all disciplines | OpenAlex has a daily budget |
| `semanticscholar` | all disciplines | often throttled; one query |
| `europepmc`, `pubmed` | life sciences and medicine | PubMed: 3 requests a second; one query |
| `clinicaltrials` | trial registry | |
| `dblp` | computer science | |
| `zenodo` | publications deposited on Zenodo, not datasets or software | 30 requests a minute |
| `pepper` | deal communities, by `--region` | `fr`, `gb`, `de`, `at`, `es`, `pl`, `nl` only; one query |
| `reddit` | nothing: its feeds are closed | search `site:reddit.com` yourself |
| `searxng` | many engines at once | needs its container; public servers usually refuse |
| `duckduckgo`, `ddglite`, `mojeek`, `marginalia` | general web, by scraping or a shared key | often throttled or blocked |
| `firecrawl` | general web | Docker version only, when named or with `max` |
| `generic`, `host`, `fixture` | addresses given with `--url`; your own hits; offline sample | |

The scholarly sources wait and retry up to 3 times when throttled, then say `rate-limited`. That means unknown, not empty.

## How pages are read

- **Web pages**: the main content only. See [walled-pages.md](walled-pages.md) when that fails.
- **PubMed and PMC**: through their APIs, whatever address you give, and cited by their page. A PubMed record without an abstract stays "snippet only". A PMC article outside the open-access set gives its abstract only.
- **arXiv**: a PDF address is read in full and cited as its `/abs/` page.
- **PDF**: pdf-inspector, anydoc, Firecrawl, pdftotext, a built-in reader, then OCR for scans when `copyable-pdf` and `tesseract` are installed. The first two are small npx downloads.
- **Office files, EPUB, CSV**: anydoc (Node 20+), then Firecrawl.
- **Dead links**: the Wayback Machine's copy, cited by the original address.

A document no converter can read is refused with the reason, never stored as garbage. `doctor` shows which converters work here.

The same paper under several addresses (DOI, PubMed, PMC, arXiv) becomes one source.

## Trust

`trust` (0 to 1) reflects how a source arrived: a scholarly API vouches for a record, a web search vouches for nothing. There is no list of good websites. The dossier also counts, for each source, the outside pages it links to, the engines that found it, and whether it has a permanent identifier. A source that "shares most of its text" with another is a copy, not a second confirmation.
