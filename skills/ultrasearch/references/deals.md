# Discount codes for a merchant

The run of SKILL.md with `--mode deals`. The country picks the deal community, so always pass it:

```
node <skill-dir>/scripts/ultrasearch.mjs gather --q "code promo decathlon.fr" --mode deals --lang fr --region fr --seed-domains decathlon.fr --web-results <RUN>/websearch.json --depth deep --out <RUN>
```

Communities by `--region`: `fr` Dealabs, `gb` hotukdeals, `de` mydealz, `at` preisjaeger, `es` chollometro, `pl` pepper.pl, `nl` nl.pepper.com. Any other region gets none, with a note.

Search first for the merchant plus "promo code" in the local language with this month and year, the deal community, local coupon sites, and `site:reddit.com` (the engine cannot search Reddit itself).

The engine writes the codes it finds to `codes.json`, ranked by how many different sites show them, with discount, minimum spend, expiry and confidence; expired ones are listed apart. `DOSSIER.md` shows the top of that list, and the shop's own announcement bar appears in its page extract under `Site banner:`.

A candidate is a lead. Confirm each one in the extract of the `[S#]` it cites, and never invent, guess or complete a code. In the report, use one table row per code (code, discount, conditions, expiry, sources, confidence, tested), each row with its `[S#]`. "Tested" is `no` unless the code was really tried. Expired, doubtful or single-source codes go in a section of their own.

## Testing codes in the user's own cart

Only when a browser tool is available AND the user asked for it:

- Use the cart the user has already filled. Try the cited candidates one at a time, and note accepted or refused, the discount shown and any message.
- **Never pay**: stop before any payment step.
- **Never guess or enumerate codes.**
- Stop at the first CAPTCHA or login wall and hand back to the user.
- Fill in the "tested" column, then run `check` again.
