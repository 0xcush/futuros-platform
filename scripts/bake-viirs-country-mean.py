#!/usr/bin/env python3
"""
Bake country mean VIIRS radiance (2012–2024) from OpenGeoHub Zenodo COGs.

Requires: pip install rasterio shapely numpy
Cache:    .cache/viirs-zenodo/{year}.tif  (gitignored)
Output:   scripts/sources/gap/wave-e/data/viirs-country-mean-radiance-2012-2024.json

Pre-2012 years in the Zenodo deposit are logistic extrapolations — never baked.
2012–2021 COGs use OpenLandMap 0–2000 encoding; means are ÷10 to match 2022–2024.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

import numpy as np
import rasterio
from rasterio.mask import mask
from shapely.geometry import shape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache", "viirs-zenodo")
GEO = os.path.join(ROOT, "public/geo/boundaries/countries.geojson")
OUT = os.path.join(
    ROOT,
    "scripts/sources/gap/wave-e/data/viirs-country-mean-radiance-2012-2024.json",
)
ZENODO = "https://zenodo.org/api/records/17294744"
ISOS = {
    "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
    "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
    "SLV", "SUR", "TTO", "URY", "VEN",
}
PAT = re.compile(
    r"nightlights\.average_viirs\.v21_m_500m_s_(\d{4})0101_.*\.tif$"
)


def download_years() -> dict[int, str]:
    rec = json.load(urllib.request.urlopen(ZENODO))
    urls: dict[int, str] = {}
    for f in rec["files"]:
        m = PAT.search(f["key"])
        if not m:
            continue
        y = int(m.group(1))
        if 2012 <= y <= 2024:
            urls[y] = f["links"]["self"]
    os.makedirs(CACHE, exist_ok=True)

    def one(y: int, url: str) -> str:
        dest = os.path.join(CACHE, f"{y}.tif")
        if os.path.exists(dest) and os.path.getsize(dest) > 1_000_000:
            return f"{y} skip"
        import subprocess

        r = subprocess.run(
            ["curl", "-L", "--fail", "-o", dest, url],
            capture_output=True,
            text=True,
        )
        return f"{y} {'ok' if r.returncode == 0 else 'FAIL ' + r.stderr[-200:]}"

    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = [ex.submit(one, y, u) for y, u in sorted(urls.items())]
        for fut in as_completed(futs):
            print(fut.result(), flush=True)
    return urls


def country_mean(tif: str, geom) -> tuple[float | None, int]:
    with rasterio.open(tif) as ds:
        try:
            data, _ = mask(ds, [geom], crop=True, filled=False)
        except ValueError:
            return None, 0
    arr = data[0].astype("float64")
    if hasattr(arr, "mask"):
        arr = np.ma.filled(arr, np.nan)
    arr = arr[np.isfinite(arr) & (arr >= 0)]
    if arr.size == 0:
        return None, 0
    return float(arr.mean()), int(arr.size)


def main() -> None:
    download_years()
    g = json.load(open(GEO))
    feats = [f for f in g["features"] if f["properties"].get("iso_a3") in ISOS]
    out = {
        "method": (
            "Country mean of OpenGeoHub Zenodo annual VIIRS average radiance COGs "
            "(doi:10.5281/zenodo.17294744; VNL V2 lineage, Elvidge et al. 2021). "
            "Years 2012–2024 only (pre-2012 logistic extrapolations excluded). "
            "Pixels <0 treated as nodata. Observed ~10× scale break: 2012–2021 COGs "
            "use OpenLandMap 0–2000 encoding; 2022–2024 are native VNL-like units — "
            "Futuros divides 2012–2021 means by 10 so the series is continuous in "
            "native units (nW/cm²/sr class). Area-weighted mean over Natural Earth "
            "country polygons (dark pixels included). No GDP / activity conversion "
            "(IMF WP 2022/109 is an elasticity for growth rates, not a level calibration)."
        ),
        "source_url": "https://doi.org/10.5281/zenodo.17294744",
        "elvidge_cite": "https://doi.org/10.3390/rs13050922",
        "scale_note": "2012-2021 means ÷10 to match 2022-2024 native encoding",
        "scores": {},
        "meta": {},
    }
    for y in range(2012, 2025):
        tif = os.path.join(CACHE, f"{y}.tif")
        t0 = time.time()
        scale = 0.1 if y <= 2021 else 1.0
        n = 0
        for f in feats:
            iso = f["properties"]["iso_a3"]
            m, _c = country_mean(tif, shape(f["geometry"]))
            if m is None:
                continue
            out["scores"].setdefault(iso, {})[str(y)] = round(m * scale, 6)
            n += 1
        out["meta"][str(y)] = {
            "secs": round(time.time() - t0, 2),
            "geos": n,
            "scale": scale,
        }
        print(y, out["meta"][str(y)], flush=True)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as fh:
        json.dump(out, fh, indent=2)
        fh.write("\n")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
