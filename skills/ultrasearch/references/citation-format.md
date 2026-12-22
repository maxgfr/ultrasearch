# What `check` accepts

`REPORT.md` must sit next to `sources.json`. `check` reads the citations and compares them with the stored extracts.

```
A token bucket allows bursts up to the bucket size [S2]. Exceeding the limit
returns HTTP 429 [S3][S7].

Most gateways default to token buckets. [M]

> [model-hint] Sliding windows are common too, though no source here says so.
```

## It fails on

- a report without any citation. Lines under a final `## Sources` or `## References` heading do not count;
- a `[S#]` that is not in `sources.json`, in any file. After a `merge`, only the numbers of the merged dossier exist;
- a paragraph, list item or table row of `REPORT.md` that states something without `[S#]`, `[M]` or `[model-hint]`. Headings, table header rows and code are not claims. A Markdown link or an HTML comment is not a citation. A sentence made only of linking words ("Three points follow from that table.") or that gives the day the pages were read needs none;
- a quotation of five words or more that no source cited for it contains. The message names the source that does. Case, punctuation and line breaks are ignored; `…`, `[…]` and `[inserted words]` split a quotation into parts that are checked one by one. In a verification report this only warns;
- a cited source whose text is a cookie, consent or anti-bot page;
- a cited source whose extract is missing, empty or unreadable: nothing can be compared with it. The message gives the `fetch` or `ingest --files` command that reads it again under the same number.

`SUMMARY.md` and `glossary.md` only warn about missing citations.

## It warns about

- a figure of two digits or more, or a full date, found in no cited extract (`--strict-numerals` makes this fail). Dates are compared across notations and languages. Numbers written as words are not checked;
- an address that no source has or prints;
- sentences after the last `[S#]` of their paragraph;
- a cited source that is only a snippet (`--fail-on-wall` makes this fail);
- a thin dossier (`--min-sources <n>` makes this fail), or a missing "Open questions" section.

A number that is a label is not a claim: a first column headed `#`, `N°`, `Ref`, or holding only running numbers, is skipped. For another block, put `<!-- ultrasearch:no-numerals -->` on the line before it; it still needs its citation.

## Checking an answer instead of a report

`check --run <RUN> --answer <file|->` applies the same rules to the text the user will read, after `lookup` or a full run:

- a link to a page the dossier holds is its citation: `[420 €](https://shop.example/pi5)`. `[S1]` works too. A link to a page that was never read is not one. On the line that introduces a list, a link backs every item that has none;
- "(unverified)", "(my calculation)", "(my own knowledge)", "(non vérifié)" and "(mon calcul)" stand for `[M]`;
- "I could not open the Farnell page." needs no source: one short clause, no figure, no quotation. A bold title on a line of its own needs none either;
- "I did not find any evidence supporting this treatment." is not such a clause. The reader takes it as a statement about the treatment, so it needs a source or "(unverified)". It becomes a statement about your own search when it says where you looked: "I did not find any evidence supporting this treatment in the 5 pages I read." That passes when the dossier bears it out: at least 3 pages read in full, at least as many as you say, and no search engine that failed or answered only in part. The same holds for studies, proof, support, risks or links that were "not found";
- no "Open questions" section is asked for. `lookup` keeps whole pages, so a figure reported missing is nowhere on the page.

## It cannot see

- A paraphrase that says the opposite of its source.
- An invented sentence in a paragraph that has a citation elsewhere: cite each claim, not each paragraph.
- A table row of fewer than six substantive words without a citation: cite it anyway.

`verify`, in the deep workflow, is what judges meaning. It judges the report, so `--answer` with `--semantic` or `--require-verify` is refused with exit 2: run the two checks one after the other.

## `--semantic` and `--require-verify`

Both fail when `VERIFY.json` is missing, unreadable or without verdicts. `--semantic` fails on a claim that a cited source refutes, or whose cited sources are all `unsupported`, and on a verdict given for words the report no longer contains: run `verify` again after changing a verified claim. `--require-verify` also fails on any claim and source pair left without a verdict. The result is recomputed from the verdicts each time, so editing a stored summary changes nothing.
