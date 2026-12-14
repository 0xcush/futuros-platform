# public/data/trends — historical series

One file per (parameter, ISO3) tuple. Used by:
- `src/components/blocks/TrendsBlock.tsx` — full-history line + range selector
- `src/routes/comparar.tsx` — side-by-side multi-country trends

## Sources (priority order)

1. **World Bank Open Data** (`api.worldbank.org/v2`) — primary for the 7 macro
   parameters with WB indicator codes baked into `scripts/fetch-trends.ts`.
2. **OECD .Stat** SDMX-JSON — used for OECD-LATAM (Chile, Colombia, Costa Rica,
   Mexico) when WB lacks a strong primary. *Currently unused; reserved.*
3. **V-Dem v15** long-run democracy series — for rule-of-law and democratic
   governance parameters. Sourced from a pre-bundled snapshot at
   `scripts/data/vdem-v15-latam.json`. Snapshot must be regenerated from
   the [V-Dem dataset](https://v-dem.net/data/) when v15 is updated.
4. **National statistics offices** — placeholder hooks, hand-curated only.

## Regeneration

```bash
bun run scripts/fetch-trends.ts
bun run scripts/fetch-trends.ts --params=salud --isos=CHL,ARG  # subset
```

## Gaps

Country/parameter tuples where no source returned ≥3 data points are logged
to `state/NEEDS_DATA_D.md` after each run.

## Cache hygiene

Files are overwritten on each run. Commit them — they're treated as static
inputs to the build (`public/data/` is served verbatim).
