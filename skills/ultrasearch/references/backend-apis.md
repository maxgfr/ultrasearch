# Backend APIs — keyless endpoints & rate limits

Every backend is keyless and free. All requests go through one HTTP layer with
a timeout, a UA string, and a body cap; a backend never throws — failures become
honest notes in the dossier.

The scholarly APIs (`pubmed`, `europepmc`, `clinicaltrials`, `crossref`,
`openalex`, `semanticscholar`, `zenodo`) also back off on a 429/503: 3 attempts, a
`Retry-After` ≤ 30 s honoured as sent, else exponential from
`ULTRASEARCH_BACKOFF_MS` (default 1000 → 1 s, 2 s). One still throttled after
that is noted as `rate-limited (HTTP 429 after 3 attempts)`, never as `failed`;
one that answered fine with nothing says `returned nothing for "<query>"`.
E-utilities is also **paced**: one call every 350 ms at most (NCBI allows
3 requests/s without a key), across every reader in the run —
`ULTRASEARCH_NCBI_INTERVAL_MS` changes the gap, `0` turns it off.

| Backend | Endpoint | Notes / limits |
|---------|----------|----------------|
| `searxng` | `GET {base}/search?q=…&format=json` | base = `--searxng` / `ULTRASEARCH_SEARXNG` / `http://localhost:8888`. **Public instances usually disable `format=json`** (returns 403/HTML) — run your own (`ultrasearch searxng up` — user-run, or on the user's explicit yes, SKILL.md I7; no clone needed — the compose file ships inside the engine). Skips silently when unreachable. |
| `firecrawl` | `POST {base}/v2/search` (falls back to `/v1` on 404) | Self-hosted Firecrawl, keyless (`USE_DB_AUTHENTICATION=false`); base = `--firecrawl` / `ULTRASEARCH_FIRECRAWL` / `http://localhost:3002`, `off` disables. Its own cascade is Fire-Engine → SearXNG → DuckDuckGo. **Explicit only** — never in the `auto` cascade. Gated by a memoised 2s probe of `GET /`. Firecrawl Local (`firecrawl-local`, which answers `GET /health` with its engine name) is never asked: it has no local search and would pass the query on to Firecrawl Cloud, so the backend returns nothing and notes why. |
| `duckduckgo` | `GET https://html.duckduckgo.com/html/?q=…` | HTML scrape; decodes the real URL from the `uddg` redirector param. Fragile if DDG changes markup and can rate-limit — the web search bridge is the real workhorse. |
| `ddglite` | `GET https://lite.duckduckgo.com/lite/?q=…` | HTML scrape of DDG's flat "lite" results table; simpler/sturdier markup than the main endpoint. First cascade fallback for `duckduckgo`. |
| `mojeek` | `GET https://www.mojeek.com/search?q=…` | HTML scrape of an independent crawler/index (not a Bing/Google reseller). Direct result URLs (no redirector). Widens recall; cascade fallback. |
| `marginalia` | `GET https://api.marginalia-search.com/public/search/{q}` | Free public JSON API, no key. Indexes the non-commercial, text-first long-tail web. Broad-recall final cascade fallback; best-effort. |
| `wikipedia` | `…/w/rest.php/v1/search/page` + `…/api/rest_v1/page/summary/{title}` | Language-aware via `--lang`. Returns the summary extract as text. |
| `stackexchange` | `GET https://api.stackexchange.com/2.3/search/advanced?site=<site>&filter=withbody` | Fans out across `stackoverflow, serverfault, superuser, askubuntu, unix.stackexchange` (one small page each). Reads `quota_remaining`/`backoff` into a note. Body HTML → text. |
| `hackernews` | `GET https://hn.algolia.com/api/v1/search?tags=story` | Generous. Ask-HN posts have no `url` → falls back to the discussion link. |
| `github` | `GET https://api.github.com/search/issues?q=…` | Unauthenticated search is **~10 req/min** — one page; may 403 when throttled (recorded as a note). |
| `arxiv` | `GET http://export.arxiv.org/api/query?search_query=all:…` (`--since` → `AND submittedDate:[<date>0000 TO <today>2359]`) | Atom XML; parsed for title/summary/id/authors/year. The source URL points at the HTML full text (`arxiv.org/html/<id>`) so the gatherer hydrates the whole paper, not just the abstract; the abstract is the snippet/fallback when no HTML rendering exists. |
| `crossref` | `GET https://api.crossref.org/works?query=…` | Polite pool. Abstracts (when present) are JATS XML → stripped. |
| `openalex` | `GET https://api.openalex.org/works?search=…` | Abstract is an inverted index → reconstructed to text. Keyless use draws on one free daily budget per client (a browser UA gets HTTP 429 "Insufficient budget"), so the call sends the contact UA `ultrasearch/<ver> (+repo URL)`. |
| `semanticscholar` | `GET https://api.semanticscholar.org/graph/v1/paper/search` (`--since` → `publicationDateOrYear=<date>:`) | Unauthenticated; can rate-limit. Carries DOI + arXiv id in `externalIds`. |
| `europepmc` | `GET https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core` (`--since` → `AND FIRST_PDATE:[<date> TO 3000-12-31]`, open-ended so an issue dated ahead of today is kept) | Biomedical/life-sciences. `resultType=core` returns the abstract inline (content backend). Carries DOI + journal + year. |
| `pubmed` | `esearch.fcgi` → idlist, then `esummary.fcgi` (db=pubmed, `tool=ultrasearch`, no email/PII; `--since` → `datetype=pdat&mindate=…&maxdate=3000`, open-ended) | MeSH-indexed/clinical (clinical standard, research deep). esummary is metadata-only → the gatherer hydrates the DOI/PubMed landing page for the abstract, falling back to `efetch.fcgi` when that page walls (see below). |
| `clinicaltrials` | `GET https://clinicaltrials.gov/api/v2/studies?query.term=…&format=json` (`--since` → `filter.advanced=AREA[StartDate]RANGE[…,MAX]`) | The trial registry of record (clinical mode). Content backend: each study's status, design, phase, enrollment, conditions, interventions, primary outcomes and summaries become the text. Cites `clinicaltrials.gov/study/<NCT id>`, never the API; the sponsor is kept apart from the authors. |
| `dblp` | `GET https://dblp.org/search/publ/api?q=…&format=json` (`--since` keeps the records from that year on, client-side: dblp's search has no date filter) | Computer-science bibliography (research deep). Metadata-only → the gatherer hydrates the `ee`/DOI landing page; DOI/author metadata dedupes it against Crossref/OpenAlex and feeds `refs.bib`. |
| `zenodo` | `GET https://zenodo.org/api/records?q=…&type=publication&size=N` (`--since` → `(…) AND publication_date:[YYYY-MM-DD TO *]` inside `q`) | Zenodo publications only (research deep): `type=publication` keeps articles, preprints, reports, conference papers, books — never datasets or software (`resource_type.type=` and `f=` are silently ignored). Abstract = the HTML description; cited by the record page (`links.self_html`), DOI = Zenodo's own `10.5281/zenodo.N` or the publisher's. Venue = `journal.title` only, never the resource type (refs.bib would print `journal = {Report}`). Its search ORs the words, so the query's Elasticsearch syntax (`/`, `:`, brackets, quotes, `AND`/`OR`/`NOT`) is neutralised and its records go through the homonym filter like arXiv's and Crossref's. Anonymous limit **30 requests/min**; needs the contact UA (a browser UA gets a 403). |
| `reddit` | `GET https://www.reddit.com/search.rss?q=…&sort=relevance&t=<window>` | Keyless Atom feed (`search.json` is a 403). `t` comes from `--since` (day/week/month/year, else all). **One request per run, never retried** — a second rapid request is a 429. At `--depth deep` it also reads the top 3 threads' comment feeds (`<thread>/.rss`) one at a time and stops at the first refusal: 4 requests at most. Communities in the results are skipped; failures become a note suggesting `site:reddit.com` in your web search. Thread posting date feeds the recency score. |
| `pepper` | `GET https://<host>/search?q=<merchant>`; deep: `GET https://<host>/<vouchers>/<slug>` | The Pepper deal network, picked by `--region` (else the `--lang` region subtag, else the language) — see the table below. Thread cards carry the voucher code as a JSON field (`data-vue3`), read structurally, with a regex window as fallback; the voucher page's Next.js payload lists active and expired codes with terms and end dates. Threads about other merchants are dropped. Cites the thread page — **never** the `/visit/` affiliate links. A region outside the table makes no request. One search + one voucher page per run. |
| `standards` | `GET https://datatracker.ietf.org/api/v1/doc/document/?format=json&name=rfc<n>` (or `&title__icontains=…`) + `GET https://developer.mozilla.org/api/v1/search?q=…&locale=en-US` | Defining specs for standards-backed topics (topic/bug standard, learn deep). An explicit "RFC 6585" resolves directly; else a title search kept to real RFC numbers with a word-boundary relevance re-check (drops the "RFC 2429 shares digits" false friend). RFC abstract is the text; the source URL is `rfc-editor.org/rfc/rfc<n>` (clean full text on hydration). MDN hits are discovery (url + summary). |

### Pepper sites by region

| `--region` | Site | Voucher page | Probed 2026-10-01 |
|---|---|---|---|
| `fr` | www.dealabs.com | `/codes-promo/<slug>` | search + vouchers 200 |
| `gb` (`uk`) | www.hotukdeals.com | `/vouchers/<slug>` | search + vouchers 200 |
| `de` | www.mydealz.de | `/gutscheine/<slug>` | search + vouchers 200 |
| `at` | www.preisjaeger.at | — (no voucher section) | search 200 |
| `es` | www.chollometro.com | `/cupones/<slug>` | search + vouchers 200 |
| `pl` | www.pepper.pl | `/kupony/<slug>` | search + vouchers 200 |
| `nl` | nl.pepper.com | `/kortingscode/<slug>` | search + vouchers 200 |

`<slug>` is Pepper's own merchant slug (`merchantUrlName` in the thread JSON —
`decathlon`, `otto-de`, `allegro.pl`…), read from the search results. pepper.it
closed on 2025-08-14 and is not listed; `us` and any other region get a note,
no request.

## Content extraction

- HTML pages are narrowed to their **main content region** (a dependency-free
  readability pass — `<main>`/`<article>`/content containers) before the prose
  strip, so nav/sidebar/footer boilerplate doesn't dilute the text or the
  relevance score. It falls back to the full document when no main region is
  confidently found, so it never extracts *less* than a blunt strip.
- **PDFs** (`.pdf` URL or `application/pdf`) go through an **extractor ladder**,
  stopping at the first rung whose output passes a quality gate:
  1. **pdf-inspector** — `npx -y --prefer-offline @firecrawl/pdf-inspector@1 -`,
     the PDF bytes on stdin. Real Markdown with reading order and tables. Costs
     one ~6 MB npx download the first time it is ever used, in a child process
     (so it can never take a run down). `ULTRASEARCH_NO_NPX=1` skips this rung.
  2. **anydoc** — `npx -y --prefer-offline @firecrawl/anydoc@0.1 - --format pdf`.
     The same conversion by another route: anydoc embeds pdf-inspector for text
     PDFs, and on a real paper the two outputs differ by a single trailing
     newline. It is here purely for **platform coverage** — npm publishes an
     anydoc binary for `darwin-x64` and pdf-inspector does not, so on an Intel
     Mac this is what keeps PDFs readable without Docker or poppler. It only
     ever runs after rung 1 has failed, so it costs nothing elsewhere.
     `ULTRASEARCH_NO_NPX=1` skips this rung too.
  3. **Firecrawl** — the already-running Firecrawl (Docker or `firecrawl-local`), which covers hosts with no
     npm at all and any platform neither binary is built for (Docker runs the
     linux-x64 image there anyway).
  4. **pdftotext** — poppler, if installed. Fast, no network.
  5. the **built-in** dependency-free reader (`zlib`-inflated content streams →
     text operators). Frequently wrong on CID fonts and ligatures, so it is a
     last resort, kept only for a machine with no tools at all.
  6. **OCR** — [`copyable-pdf`](https://github.com/maxgfr/copyable-pdf) +
     `tesseract`, if both are installed (`brew install maxgfr/tap/copyable-pdf
     tesseract`). The only rung that can read a page with **no text layer**,
     which is exactly what every rung above it fails on: before it, a scanned
     PDF could only be refused. It is last because it is the only expensive one
     (~2.7s per page at 300 DPI), and it is **budgeted per process** —
     `ULTRASEARCH_OCR_MAX` (default 3, `0` disables). A scan skipped for budget
     says so, rather than being reported as unreadable.
     `ULTRASEARCH_OCR_LANG` takes tesseract codes (`fra+eng`); it is deliberately
     NOT derived from `--lang`, because a code whose language pack is missing
     turns a working rung into a failing one. `ULTRASEARCH_OCR_TIMEOUT_MS`
     bounds a single document (default 300000).

     Both binaries are checked before the tool is spawned. That is not a
     nicety: asked for a missing `tesseract`, copyable-pdf offers to run
     `brew install` / `sudo apt-get install -y` and waits on stdin, and a
     research run must never install a system package as a side effect.

  The gate (`assessPdfText`) rejects output laced with C0/C1 control bytes or
  U+FFFD, whatever its LENGTH — the built-in reader can emit 16 MB of
  image-stream garbage for a 12 MB paper, which every length-limited check waves
  through. When every rung fails, the source is REFUSED with a reason rather
  than cited: a scanned PDF says so instead of quietly contributing nothing.
  `ULTRASEARCH_PDF_ENGINE=<rung>` forces one rung; `ultrasearch doctor` shows
  which are available.

  Both npx rungs run a **pinned range**, not `latest` — `pdf-inspector@1` (1.x is
  semver-compatible, so improvements still flow in) and `anydoc@0.1` (0.x lets a
  MINOR break, and the package is new). Floating would let an upstream release
  quietly change what every dossier is grounded on, and the quality gate only
  catches garbage, not a subtly different extraction. The specs live in one place
  (`src/backends/pdf/exec.ts`) so the ladders and `doctor` cannot disagree.

  arXiv PDFs are cited as `/abs/<id>` but READ as the PDF (`preferText` in
  providers.ts): the abstract page always fetches successfully, so treating the
  PDF as a mere fallback meant papers were only ever grounded on their abstract.
- **Office documents** — `.docx`/`.doc`/`.odt`/`.rtf`, `.pptx`/`.ppt`/`.odp`,
  `.xlsx`/`.xls`/`.ods`, `.epub`, `.csv`, recognised by extension or by
  content-type — go through their own two-rung **document ladder**:
  1. **anydoc** — `npx -y --prefer-offline @firecrawl/anydoc@0.1 -`, the bytes on
     stdin, converting to GitHub-Flavored Markdown. The format is read from the
     BYTES (ZIP package mimetype, OLE stream names, the RTF open group), so a
     mislabelled file still converts; `--format` is passed only for CSV, which
     has no signature to detect from stdin.
  2. **Firecrawl** — the already-running Firecrawl (Docker or `firecrawl-local`), for hosts without npm.

  Same gate as the PDF ladder, and the same refusal: when no rung can read the
  document the source is REFUSED with a reason. That refusal is the point. These
  formats are ZIP or OLE containers, so the older behaviour — falling through to
  "not HTML, use the response body as text" — did not degrade the evidence, it
  fabricated it: a `.docx` entered the dossier as hundreds of kilobytes of
  U+FFFD, citable, with no note saying anything was wrong. The one exception is
  `.csv`, which is already readable as plain text and so falls back to its raw
  body instead of being refused.

  anydoc needs **Node 20+**, one version above this package's own floor, so an
  unavailable converter is a normal outcome on a Node 18 host rather than a
  misconfiguration. `ULTRASEARCH_DOC_ENGINE=<rung|none>` forces one rung or
  disables the ladder; `ultrasearch doctor` shows what is available.

  PDFs never take this path — they have their own ladder, with rungs this one
  does not have.
- When a local **Firecrawl** answers — the Docker stack or `firecrawl-local` (`ultrasearch firecrawl up`, run by
  the user or on their explicit yes — SKILL.md I7) — it reads HTML pages as a real
  headless browser returning main-content markdown via `POST {base}/v2/scrape`
  (`formats:["markdown"], onlyMainContent, blockAds, removeBase64Images`, plus a
  24h `maxAge` so Firecrawl can serve its own cached copy). One page per call;
  the async `/batch/scrape` job API is deliberately unused. **Any** failure —
  disabled, unreachable, non-2xx, empty markdown — falls back to the built-in
  reader below. **Which one reads first matters:** the Docker stack (any
  self-hosted Firecrawl that is not Firecrawl Local) reads every HTML page FIRST;
  Firecrawl Local is only a **rescue** — the built-in reader reads first, and
  Local is asked (and started, when installed and nothing answers on the default
  base) only when that read fell short: refused (HTTP 0/401/402/403/429/503), a
  wall or challenge, or under 200 characters (a JavaScript shell). Its read is
  kept only when better. PDFs never take this HTML path — they reach Firecrawl only as
  rung 2 of the ladder above, after the bytes are already in hand. In the
  default text format Firecrawl's markdown is flattened to the built-in reader's
  shape (links to labels, images and emphasis dropped, the top skip-link /
  Navigation chrome stripped), so the output does not depend on which one read.
- A short extraction dominated by **consent / anti-bot / "enable JavaScript"**
  boilerplate is rejected (it can't masquerade as full text): the source keeps
  only its search snippet and is marked `⚠ snippet only`. When Firecrawl is up,
  the page is **re-extracted through it first** (Firecrawl Local: unless the read
  above already offered it the page) — a browser gets past most walls
  — and only demoted to snippet-only if that also comes back as boilerplate.
  A challenge template (Anubis's "Making sure you're not a bot!" proof-of-work
  page) is a wall whatever prose it carries.
- A read **redirected to an anti-bot challenge** (an abuse-detection apology
  page, `/verify-human/`, Cloudflare's challenge platform) is asked once more
  under the other User-Agent; if it still lands there, the source keeps its own
  URL and its snippet and is flagged a wall — the challenge's address and text
  are never banked. A redirect that ends on a 404/410 is not followed either:
  the archive is asked for the address the document had.
- A **dead link** (404/410/451/403) is retried against the **Wayback Machine**'s
  closest snapshot before it's dropped; the recovered text is used, the original
  URL is kept, and a note records the snapshot (disable with
  `ULTRASEARCH_NO_WAYBACK`; capped per run).

## Citable URLs — fetch anywhere, cite a page

A source's URL is a promise to the reader: click it, get the document. A machine
endpoint breaks that promise. But endpoints are often exactly where the text is
— a page rate-limits or walls while a keyless API next door keeps serving the
same record (PubMed answers `pubmed.ncbi.nlm.nih.gov/<pmid>/` with a reCAPTCHA
interstitial **under HTTP 200**, while E-utilities hands back the abstract).

So the two roles are kept apart, by rules that are **provider-agnostic**:

1. **Is this URL citable?** Shape alone decides: a known API host, an `/api/`,
   `.fcgi`, `webservices/` path, or a `format=json` / `retmode=text`-style
   parameter. No allow-list of services to maintain.
2. **If it isn't, what document is this?** The payload is asked to name itself,
   in descending order of authority: the `<link rel="canonical">` / `og:url` the
   page declares → a **DOI** → an **arXiv id** → a **PMID**. Whatever answers
   first becomes the recorded URL; the endpoint is kept in `meta.textVia`.
3. **If nothing answers**, the engine refuses rather than cite an endpoint —
   and hands the job back to you, because reconstructing a page from a title is
   a search, not a regex. Three ways in: `fetch --url "<endpoint>" --cite-url
   "<page>"` at ingest time, a `citeUrl` on each hit of `ingest --web-results`
   (`[{"url": "<endpoint>", "citeUrl": "<page>"}]` — `cite_url` works too), or
   `relink --id S# --url "<page>"` afterwards. All keep the endpoint in
   `meta.textVia`.

A URL that IS a text endpoint the engine can map onto a page (an `efetch` URL,
say) is read where it points. The page it resolves to is only read when the
endpoint returns nothing — never back over text the endpoint already gave.

**PubMed and PMC have a native reader** (`src/providers/ncbi.ts`), because both
landing pages are walls to anything but a browser — PubMed's "Cookies must be
enabled", PMC's anti-bot interstitial. For these, the endpoint is read
**first**, in `gather`, `ingest` and `fetch` alike, and the page is cited:

| Address | Text read from |
|---|---|
| `pubmed.ncbi.nlm.nih.gov/<pmid>/` (or `ncbi.nlm.nih.gov/pubmed/<pmid>`, or a single-id `efetch.fcgi?db=pubmed`) | E-utilities `efetch … rettype=abstract&retmode=text` |
| `pmc.ncbi.nlm.nih.gov/articles/PMC<n>/` (or the legacy `ncbi.nlm.nih.gov/pmc/articles/`, or `efetch.fcgi?db=pmc`) | Europe PMC `…/rest/PMC<n>/fullTextXML`, converted to title + abstract + section headings + paragraphs (tables, formulas and the reference list dropped) |

A PubMed record with no abstract (an editorial, a letter) is kept — it is a
real record — but **snippet-only**: its citation is not a text to rest a claim
on. A PMC article outside the open-access subset (no full-text XML) falls back
to its title and abstract from Europe PMC's search
(`…/rest/search?query=PMCID:PMC<n>&resultType=core`) — never to the PMC page,
which is an interstitial or a navigation menu. Only when both have nothing does
the ordinary ladder run — landing page, Firecrawl, Wayback, the browser rung —
and a refusal names what the endpoints answered. A 429 from E-utilities is
waited out (above), never taken as "no record": the PubMed page it would fall
back to is the cookie wall.

Two things need the URL's shape *before* a request is spent, and those are the
only per-provider entries — a short, optional table (an unlisted URL just falls
through to the generic path):

| Shape | Effect |
|---|---|
| `…/efetch.fcgi?db=pubmed&id=<pmid>` (one id) | recorded as `https://pubmed.ncbi.nlm.nih.gov/<pmid>/` |
| `pubmed.ncbi.nlm.nih.gov/<pmid>/` | text read from `efetch.fcgi?…&rettype=abstract&retmode=text` first (above) |
| `…?id=<a,b,c>` (several ids) | **refused** — a source is ONE document; pass the ids one at a time |
| `…/esearch.fcgi?term=…` | **refused** — a query points at a result list, not a document |
| `pmc.ncbi.nlm.nih.gov/articles/PMC<n>/` ↔ `…?db=pmc&id=PMC<n>` | recorded as the PMC page, text read from Europe PMC's full-text XML first |
| `arxiv.org/pdf/<id>` | recorded as `arxiv.org/abs/<id>`, text still read from the PDF |

The same three rules run again as a repair pass over a finished dossier:
`relink --run <dir>` re-reads each stored extract, rewrites every source whose
own text proves where it lives, and hands you the rest as a worklist. Each
remaining entry carries `evidence` — the record's title and the head of its
text — because that is what a search needs; `--id S# --url "<page>"` folds your
answer back in. `check` warns about what is left, so a dossier gathered before
any of this can still be brought up to standard.

## Rate-limit etiquette

- `--per-source` caps results per backend; `--depth` scales it.
- Rate-limited backends (GitHub, StackExchange, Semantic Scholar, PubMed,
  Reddit, Pepper) are queried with a **single** query variant per run (no
  variant fan-out). Reddit and Pepper also skip the transient retry below
  (`retries: 0`) and wait for their host's polite slot before every request.
- The polite scholarly APIs that DO fan out across variants (arXiv, Crossref,
  OpenAlex, Europe PMC, dblp, Zenodo) run their per-variant calls **sequentially** with a
  small gap (`ULTRASEARCH_POLITE_DELAY_MS`, default 400ms) rather than all at
  once, so a multi-query run never opens N connections to the same host.
- Every request retries **once** on a transient status (429/503) — honoring
  `Retry-After` (clamped to 5s) — so one throttled call doesn't zero a backend.
  Tunable via `ULTRASEARCH_MAX_ATTEMPTS` / `ULTRASEARCH_RETRY_MS` — but these
  delays exist to keep free services willing to serve us. Zero them in CI, never
  on a live run. Full env-var table: `references/operations.md`.
- The hydrate step (fetching discovered pages) runs with **bounded concurrency**
  (default 6, set with `--concurrency`) so a run stays polite rather than firing
  dozens of fetches at once.
- Requests send a realistic desktop-browser **User-Agent** (many keyless web
  endpoints serve 403/empty to bot UAs); override with `ULTRASEARCH_UA`. The
  polite scholarly APIs (arXiv, Crossref) instead send a contact UA so they can
  attribute the traffic.
- When a backend is throttled or down, it returns no items + an honest note
  (429s are reported as rate-limited, not "unreachable") — the run continues on
  the others, and you should enrich via your own web search.

## Trust scoring

Each source gets a 0–1 `trust` from the ROUTE it arrived by, and nothing else:
a scholarly API vouches for a bibliographic record, a general-web engine vouches
for nothing (0.5, neutral). There is deliberately **no hostname table** — one
used to exist and it scored the WHATWG HTML Standard the same as a content farm,
because nobody had added whatwg.org to it.

So `trust` does not tell you whether a page is any good. That judgment is yours,
made from the extract, helped by the three measured facts each source carries
(external sources cited · engines that surfaced it · whether it declares a
persistent identity). Prefer the primary source when a claim is contested, and
say so in the report when only a weak source carries one.
