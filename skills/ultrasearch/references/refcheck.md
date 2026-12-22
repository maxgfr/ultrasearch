# Checking a bibliography

```
node <skill-dir>/scripts/ultrasearch.mjs refcheck --refs <list.txt|thesis.docx|paper.pdf|refs.bib> [--citing <text.md|.docx|.pdf>] --out <RUN>/refcheck
```

`--refs` is a numbered Vancouver list, a document with a References / Références heading, or a `.bib`. `--citing` is the text that cites the list; by default it is the body of `--refs`.

The command resolves each reference on PubMed or Crossref, checks each DOI on doi.org, and compares authors, title, journal (NLM abbreviation), year, volume, issue, pages and DOI. With a citing text it also lists references never cited, calls to numbers that do not exist, first-citation order, and each figure of a citing sentence that is missing from the cited abstract.

Results are in `REFCHECK.md` and `refcheck.json`. Discrepancies are findings and do not change the exit code. How to read them:

- `≈ minor` is a title that differs by a word or two, not an error. A short author list with `et al.` is a style note.
- A figure missing from an abstract is a lead: it may be in the full text. `fetch --url "<article>" --out <RUN>/refcheck` before calling the citation wrong.
- `undefined` for a DOI means doi.org could not be asked, not that the DOI is broken.
- An unresolved reference is "not verifiable", not "invented". Say so in the report.

If at least one reference resolved, the output directory is also a dossier where source `S12` is reference 12. Write `REPORT.md` there from the outline in `DOSSIER.md`, cite `[S#]`, and run `check` as usual. The report quotes figures of the checked document that no source contains: put `<!-- ultrasearch:no-numerals -->` on the line before such a block.

`--offline` looks nothing up: it reports only orphans, unknown numbers and order, and there is no dossier to check. A directory that already holds a report is refused unless you pass `--force`.
