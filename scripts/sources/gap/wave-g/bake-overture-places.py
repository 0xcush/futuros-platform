#!/usr/bin/env python3
"""
bake-overture-places.py · offline bake of Overture Maps Places counts per country.

Writes scripts/sources/gap/wave-g/data/overture-places.json, which the
country_series adapter `scripts/sources/gap/wave-g/overture-places.ts` reads.
The adapter never touches the network; only this script does.

Source: Overture Maps Foundation, Places theme (CC0 1.0 for Places per
https://docs.overturemaps.org/attribution/). Anonymous GeoParquet on S3
(us-west-2). The newest release is discovered by listing the bucket.

Method (aggregates only, no rows are stored):
  * one scan over the LAC bounding box (bbox row-group pruning), grouped by
    addresses[1].country (ISO 3166-1 alpha-2) restricted to the 25 Futuros geos;
  * top-level category = taxonomy.hierarchy[1] (L0: health_care, education,
    community_and_government, food_and_drink, ...). `categories` no longer exists;
  * places whose first address has no country code are NOT counted (undercount,
    disclosed in the JSON and the methodology);
  * operating_status is almost always null, so no open/closed filter is applied;
  * population denominator = World Bank WDI SP.POP.TOTL, most recent value
    (fetched here, year stored per country so the per-capita math is auditable).

Each run appends/replaces one snapshot keyed by release id. The adapter keeps the
latest release of each calendar year, so monthly re-bakes build a real series
over time instead of inventing history.

Run:  python3 scripts/sources/gap/wave-g/bake-overture-places.py [--release 2026-09-23.1] [--dry-run]
Needs: pip install duckdb  (DuckDB >= 1.1 with httpfs)
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scripts/sources/gap/wave-g/data/overture-places.json"
LIST_URL = "https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/"

ISO3_TO_ISO2 = {
    "ARG": "AR", "BLZ": "BZ", "BOL": "BO", "BRA": "BR", "CHL": "CL", "COL": "CO",
    "CRI": "CR", "CUB": "CU", "DOM": "DO", "ECU": "EC", "GTM": "GT", "GUY": "GY",
    "HND": "HN", "HTI": "HT", "JAM": "JM", "MEX": "MX", "NIC": "NI", "PAN": "PA",
    "PER": "PE", "PRY": "PY", "SLV": "SV", "SUR": "SR", "TTO": "TT", "URY": "UY",
    "VEN": "VE",
}
ISO2_TO_ISO3 = {v: k for k, v in ISO3_TO_ISO2.items()}

# Generous LAC envelope: Baja California to Brazil's Atlantic islands (Trindade
# ~-29.3 lon), Patagonia to the US-Mexico border. Country is decided by the
# address code, the box only prunes row groups.
LAC_BBOX = {"xmin": -120.0, "xmax": -25.0, "ymin": -60.0, "ymax": 33.0}

L0_KEEP = [
    "health_care", "education", "community_and_government", "food_and_drink",
    "shopping", "services_and_business", "lodging", "arts_and_entertainment",
    "sports_and_recreation", "travel_and_transportation", "lifestyle_services",
    "cultural_and_historic", "geographic_entities",
]


def latest_release() -> str:
    with urllib.request.urlopen(LIST_URL, timeout=60) as r:
        body = r.read().decode("utf8")
    rel = re.findall(r"<Prefix>release/(\d{4}-\d{2}-\d{2}\.\d+)/</Prefix>", body)
    if not rel:
        sys.exit("no releases listed")
    return sorted(rel)[-1]


def wdi_population() -> dict[str, dict]:
    codes = ";".join(ISO3_TO_ISO2)
    url = (
        f"https://api.worldbank.org/v2/country/{codes}/indicator/SP.POP.TOTL"
        "?format=json&mrnev=1&per_page=100"
    )
    with urllib.request.urlopen(url, timeout=60) as r:
        data = json.loads(r.read().decode("utf8"))
    out: dict[str, dict] = {}
    for row in data[1] or []:
        iso = row.get("countryiso3code")
        if iso in ISO3_TO_ISO2 and row.get("value") is not None:
            out[iso] = {"value": int(row["value"]), "year": int(row["date"])}
    return out


def bake(release: str) -> dict:
    import duckdb  # local import so --help works without duckdb

    con = duckdb.connect()
    con.sql("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
    src = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*"
    iso2 = ",".join(f"'{c}'" for c in ISO2_TO_ISO3)
    l0_cols = ",\n".join(
        f"  count(*) FILTER (WHERE taxonomy.hierarchy[1] = '{k}') AS \"{k}\"" for k in L0_KEEP
    )
    q = f"""
    SELECT addresses[1].country AS iso2,
      count(*) AS total,
      count(*) FILTER (WHERE len(websites) > 0) AS with_website,
      count(*) FILTER (WHERE confidence >= 0.5) AS conf_ge_050,
      count(*) FILTER (WHERE taxonomy.hierarchy[1] IS NULL) AS no_taxonomy,
{l0_cols}
    FROM read_parquet('{src}', hive_partitioning = 0)
    WHERE bbox.xmin > {LAC_BBOX['xmin']} AND bbox.xmax < {LAC_BBOX['xmax']}
      AND bbox.ymin > {LAC_BBOX['ymin']} AND bbox.ymax < {LAC_BBOX['ymax']}
      AND addresses[1].country IN ({iso2})
    GROUP BY 1
    """
    rows = con.sql(q).fetchall()
    names = ["iso2", "total", "with_website", "conf_ge_050", "no_taxonomy", *L0_KEEP]
    missing_q = f"""
    SELECT count(*) FROM read_parquet('{src}', hive_partitioning = 0)
    WHERE bbox.xmin > {LAC_BBOX['xmin']} AND bbox.xmax < {LAC_BBOX['xmax']}
      AND bbox.ymin > {LAC_BBOX['ymin']} AND bbox.ymax < {LAC_BBOX['ymax']}
      AND addresses[1].country IS NULL
    """
    no_country = con.sql(missing_q).fetchone()[0]
    counts: dict[str, dict] = {}
    for r in rows:
        rec = dict(zip(names, r))
        iso3 = ISO2_TO_ISO3[rec.pop("iso2")]
        counts[iso3] = {k: int(v) for k, v in rec.items()}
    return {"counts": dict(sorted(counts.items())), "no_country_in_lac_bbox": int(no_country)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--release", default=None)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    release = a.release or latest_release()
    print(f"[overture-places] release {release}")
    res = bake(release)
    pop = wdi_population()
    snap = {
        "release": release,
        "year": int(release[:4]),
        "baked_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_path": f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/",
        "no_country_in_lac_bbox": res["no_country_in_lac_bbox"],
        "population": {k: pop[k] for k in sorted(pop)},
        "counts": res["counts"],
    }
    for iso, c in snap["counts"].items():
        print(f"  {iso}: total={c['total']:>9,} health={c['health_care']:>7,} edu={c['education']:>7,} gov={c['community_and_government']:>6,}")
    if a.dry_run:
        return
    doc = {"snapshots": []}
    if OUT.exists():
        doc = json.loads(OUT.read_text())
    doc.update({
        "source": "Overture Maps Foundation · Places theme",
        "license": "CC0 1.0 (Places theme, docs.overturemaps.org/attribution)",
        "method": (
            "Count of Overture Places whose first address carries the country ISO2, inside a LAC "
            "bounding box (row-group pruning only). Top-level category = taxonomy.hierarchy[1]. "
            "Places without an address country are not counted (undercount). No open/closed filter "
            "(operating_status is almost always null). Per-capita uses WDI SP.POP.TOTL, latest year."
        ),
    })
    doc["snapshots"] = [s for s in doc.get("snapshots", []) if s["release"] != release] + [snap]
    doc["snapshots"].sort(key=lambda s: s["release"])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    print(f"[overture-places] wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
