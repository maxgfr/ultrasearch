# Pages the engine could not read

The engine reads the page itself, then tries a real browser with its own profile, Firecrawl if it answers, and the Wayback Machine for dead links. What is left is marked ⛔ wall or snippet only, and `gather`, `ingest` and `fetch` end with a `walled:` list naming each page. Recover them in this order.

1. **Another copy, from your own web search.** Search the title or DOI on arXiv, PubMed Central, Europe PMC, Zenodo, an institutional repository or the author's page. Give the walled address as `citeUrl` when it is the same work; the source is then repaired under the same `[S#]`:
   ```
   node <skill-dir>/scripts/ultrasearch.mjs ingest --run <RUN> --web-results copies.json
   ```
   ```json
   [{"url": "https://arxiv.org/abs/…", "citeUrl": "<walled url>"}]
   ```
2. **Your host's own page reader.** If it can open the page, pass what it read as `"pageText": "<words of the page>"` on the hit. The engine uses it only when its own readers were refused, and marks the source `relayed`: confirm what rests on it.
3. **The user.** Ask whether they can get past the check now. If yes, run `human --run <RUN>` (`--list` names the pages first) and tell them a browser window is waiting. It allows 300 s per page (`--timeout <s>`), then reads the page and repairs the source. Without a screen, every page is skipped. If no, go on without those sources and say so.

You never solve, click through or script around a CAPTCHA, an anti-bot check, a login or a consent wall. `browser open <url>` opens one page in the same browser for the user.

## Other agent programs, only if the user agrees

`--harnesses auto` (on `gather`, `ingest`, `fetch`) asks the other agent CLIs installed here (Claude Code, Codex, OpenCode) to search and to read refused pages. A list such as `--harnesses codex,opencode` names them. It spends the user's quota on those services. Calls are read-only and time out after 180 s, with at most 8 pages per run. Text retold by a model is marked `model-relayed`.

## Addresses that are not pages

A source must cite a page a reader can open. `fetch` accepts an API address, reads the text there and records the page the text names (canonical link, DOI, arXiv id, PMID). If the text names none, it refuses: find the page and add `--cite-url "<page>"`. It also refuses a search results page, an address listing several documents, and a dead link that redirects to a home page.

`relink --run <RUN>` repairs API addresses in an older dossier and lists those it cannot prove; `relink --run <RUN> --id S7 --url "<page>"` gives your answer.
