# Official HTML/PDF refresh spine

First-party recurring pull for NSO / central-bank / regional-stats surfaces that
**lack clean APIs** but publish SSR HTML tables or monthly/annual PDFs.

## Principles

1. **Prefer API/bulk elsewhere** (WB, IMF, CEPALSTAT, RICYT JSON, UNESCO UIS).
2. **This spine = residual official layer** — `curl`/`fetch` + `pdftotext` + HTML parsers.
3. **Firecrawl is bootstrap only** — set `FUTUROS_FIRECRAWL_FALLBACK=1` when a host
   blocks bots or is JS-only; graduate every source to a direct recipe, then leave
   Firecrawl off in CI and the daemon.
4. **Honesty** — ≥2 annual points, deep-link citations, never invent annuals from
   incomplete monthlies (HTI uses **December** Global only).

## Commands

```bash
# Dry-run writable sources (HTI IPC, BLZ CPI, GUY GDP/CPI)
bun run scripts/sources/official/refresh.ts

# Apply merges into scripts/sources/nso/<ISO3>.json
bun run scripts/sources/official/refresh.ts --write

# One source / one country
bun run scripts/sources/official/refresh.ts --only=hti-ihsi-home-ipc
bun run scripts/sources/official/refresh.ts --only=HTI --write

# Include discovery probes (CARICOM, ILIA, ONEI edu, …)
bun run scripts/sources/official/refresh.ts --probe

# Last resort (local only — burns credits)
FUTUROS_FIRECRAWL_FALLBACK=1 bun run scripts/sources/official/refresh.ts --only=…
```

Cache: `.cache/official-docs/` (gitignored). Tests: `bun test scripts/sources/official`.

## Cadence

| Cadence | Sources |
|---|---|
| Monthly | HTI IPC homepage table, BLZ/GUY Dec CPI when new PDF/page lands |
| Quarterly | GUY national-accounts growth page |
| On release | CUB ONEI AEC chapter PDFs (manual/raster until TLS + fonts stable) |
| Discovery | CARICOMStats Excel map, ILIA 2025, OIG PDF corroboration |

Wire into `/futuros-tick` as a **monthly** meta/ops job — not every 12‑minute tick.

## Graduation off Firecrawl

| Stage | What |
|---|---|
| Discover | Firecrawl search/scrape once → find URL + table shape |
| Recipe | Add `OfficialSource` + parser; prove with fixture test |
| Direct | `refresh.ts` succeeds without `FUTUROS_FIRECRAWL_FALLBACK` |
| Retire | Remove from Firecrawl allowlist; keep probe in registry as monitor |

Proven direct (2026-09-12): **IHSI HTI IPC**, **SIB BLZ CPI PDF**, **BoS GUY data-tables index + GDP page** (HTML).
