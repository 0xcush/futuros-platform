# Curated national NSO / central-bank series — one JSON file per country

This directory holds the **own-source national layer** for countries whose only
machine-readable surface is a PDF, a legacy `.xls` (OLE2), or an official press
release — formats the in-process xlsx/csv/json reader can't parse live. Each file
`<ISO3>.json` carries verified values transcribed from the country's retrieval
recipe in `state/recipes/<ISO3>.md` (each value read from a real official file /
release on 2026-06-14), deep-linked to its **specific** official record.

`scripts/sources/observatory.ts` → `adapterCuratedNSO` reads every `*.json` here
and emits them under the same citation contract as the live adapters
(`provenance: "cited"`). `bun run scripts/ingest-observatory.ts` materializes them
into `public/data/parameter-cache/`. Honesty contract: values are transcribed from
official sources, never synthesized; aggregator-sourced numbers (WB/CEPAL/IMF) are
**not** included here — only genuinely first-party national-government series.

**Recurring refresh (HTML/PDF, no Firecrawl):** `scripts/sources/official/` —
`bun run refresh:official-docs` (dry-run) / `refresh:official-docs:write`. See
that directory’s README for graduation off Firecrawl.

## Schema

```jsonc
{
  "iso3": "GTM",
  "_recipe": "state/recipes/GTM.md",
  "_note": "1-line note on retrieval + honest caveats",
  "indicators": [
    {
      "id": "banguat_gtm_pib",          // unique snake_case: <keylc>_<iso3lc>_<concept>
      "prefix": "banguat-pib",          // routing prefix; see PREFIX RULES
      "source_key": "BANGUAT",          // UPPERCASE registry key
      "source_name": "Banguat — Banco de Guatemala",
      "label_es": "Crecimiento del PIB real",
      "label_en": "Real GDP growth",
      "unit": "%",                      // short: %, índice (0–1), US$ millones, por 100 000 hab.
      "good_direction": "up",           // "up" | "down" | "neutral"
      "pillars": ["trabajo-economia"],  // one+ of the valid slugs below
      "source_url": "https://banguat.gob.gt/page/producto-interno-bruto-anual",
      "note": "file/sheet/table provenance + any caveat from the recipe",
      "series": [ { "year": 2020, "value": -1.8 }, { "year": 2021, "value": 8.0 } ]
    }
  ]
}
```

### Valid pillar slugs (use ONLY these)
`trabajo-economia` · `cohesion-social-inclusion` · `salud` · `seguridad` ·
`educacion` · `gobernanza-democratica` · `infraestructura` ·
`innovacion-soberania-tecnologica` · `justicia-estado-derecho` ·
`medio-ambiente-clima`

### Hard rules
1. **≥2 annual points.** Only include indicators with ≥2 distinct year:value points.
   Skip single-value indicators and quarterly/monthly series the recipe says NOT to
   annualize (e.g. DR ENCFT unemployment). One figure per year is fine.
2. **Exact transcription.** Copy values verbatim from the recipe; match its units.
   Never invent, interpolate, round differently, or compute a new figure.
3. **First-party only.** If the recipe's "verification source" / "Dead/blocked"
   notes a value came from an AGGREGATOR (World Bank / CEPAL / IMF / ECLAC / OWID)
   rather than the national producer, OMIT it — do not mislabel it as the NSO. List
   omissions in your report.
4. **Specific deep-link.** `source_url` must be a SPECIFIC record: the file URL, a
   CKAN/dataset page, a dataset-specific PDF, or a specific press-release URL —
   NEVER the provider's bare homepage. Use the recipe's "deep-link landing" when it
   is a specific page, else the exact file URL.
5. **Prefix routing.** Each `prefix` must begin with a token that uniquely routes to
   one source. Scope per-country for shared NSO names (`ine-gt-`, `inec-pa-`,
   `bcr-sv-`). Reuse these EXISTING tokens where the source matches: `onei-` (Cuba),
   `ihsi-` (Haiti), `statin-` (Jamaica STATIN), `cso-` (Trinidad CSO), `bos-`
   (Guyana BoS), `gbs-`/`abs-` (Suriname), `bcrd-` (DR central bank), `dgeec-`/`ine-`
   (Paraguay).
