# public/data/social-trends — social "pulse" layer

One file per `(parameter, ISO3)`: `<pillar>__<ISO3>.json` (a `TrendData`), plus
`_index.json` (the manifest + hot leaderboard). Country-level cross-pillar rollups
live in the sibling `public/data/social/<ISO3>.json` (`SocialRollup`).

Baked by `scripts/bake-trends.ts` (run via `bun run ingest:social`). Consumed by:
- `src/components/PulseSocialPanel.tsx` — the "Pulso social" block in the country &
  state overview panes (`src/lib/api.ts` → `fetchTrends` / `fetchSocialRollup`).
- `src/routes/pulso.tsx` — the `/pulso` regional board (`fetchTrendsIndex`).
- `server/chat/datasets.ts` — the `social-trends` chat dataset (`kind: "pulse"`).

## Sources

- **GDELT 2.0 DOC API** (keyless, open) — articles (sample docs + topics + ADM1
  text-match), `TimelineVolRaw` (daily volume → velocity), `TimelineTone` (sentiment).
  Hard limit **1 req / 5 s**; the bake paces at 6 s with long 429 backoff.
- **Reddit / YouTube / Google Trends** — wired but dormant; light up when
  `REDDIT_CLIENT_ID`+`REDDIT_CLIENT_SECRET` / `YOUTUBE_API_KEY` / `SERPAPI_KEY` are set.

## Honesty

Every figure is a **derived aggregate** over cited sample posts (each topic keeps
links to the originals). Sentiment carries its method (`gdelt_tone`). The per-state
breakdown counts mentions that **name** the state/capital — an attention signal, not
a geo-coded location (GDELT's GEO API is unavailable). Snippet+link only; never full
bodies. A complementary layer, **not** a substitute for the official indicators.

## Regeneration

```bash
bun run ingest:social                          # all pillars × countries
bun run ingest:social --countries=MEX,BRA      # a slice (e.g. per daemon tick)
bun run ingest:social --days-back=7            # window
```

Production cadence: the parent `/futuros-tick` daemon (preferred) or
`.github/workflows/social-ingest.yml` (hourly-ish, PR-based). Files are committed
and served verbatim; GDELT updates ~every 15 min, so effective freshness with the
Vercel cache is ≈ 15–60 min.
