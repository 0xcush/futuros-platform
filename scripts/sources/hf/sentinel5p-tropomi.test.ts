/**
 * Sentinel-5P TROPOMI adapter + minimal HDF5 range reader. Zero network:
 * HDF5 fixtures are real HDF5 bytes written by fixtures/make-s5p-fixtures.py,
 * and the listing fixture is a verbatim S3 ListObjectsV2 response
 * (meeo-s5p, OFFL CO, 2026-09-27, fetched 30 Sep 2026).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { S5pHdf5Error, S5pHdf5File, bufferSource, decodeFilters, unshuffle } from "./s5p-hdf5";
import {
  GEO_METHOD_S5P,
  S5P_MIN_PIXELS,
  S5P_PRODUCTS,
  S5P_VERSION,
  S5pShapeError,
  type S5pAccumulator,
  type S5pObservation,
  accumulateSwath,
  finalizeCountryDays,
  loadCountryIndex,
  parseS5pListing,
  readOrbitInto,
  runSentinel5p,
  s5pListUrl,
  selectLacOrbits,
} from "./sentinel5p-tropomi";

const FX = new URL("./fixtures/", import.meta.url);
const fx = (name: string) => new Uint8Array(readFileSync(new URL(name, FX)));
const LISTING = readFileSync(new URL("s5p-list-co-20260927.xml", FX), "utf8");
const CO = S5P_PRODUCTS.co;
const NO2 = S5P_PRODUCTS.no2;

describe("s5p-hdf5 reader", () => {
  test("resolves dense (fractal-heap) links in /PRODUCT", async () => {
    const f = await S5pHdf5File.open(bufferSource(fx("s5p-co-mini.nc")));
    expect(await f.list("/")).toEqual(["METADATA", "PRODUCT"]);
    const names = await f.list("PRODUCT");
    expect(names.length).toBeGreaterThan(8); // > max-compact 8 => dense storage path
    expect(names).toContain("carbonmonoxide_total_column");
    expect(names).toContain("qa_value");
  });

  test("reads a single-chunk fletcher32+shuffle+deflate variable", async () => {
    const f = await S5pHdf5File.open(bufferSource(fx("s5p-co-mini.nc")));
    const lat = await f.readDataset("PRODUCT/latitude");
    expect(lat.info.shape).toEqual([1, 6, 5]);
    expect(lat.info.dtype).toEqual({ kind: "float", size: 4 });
    expect([...lat.info.filters].sort()).toEqual([1, 2, 3]);
    expect(lat.data[0]).toBeCloseTo(4.6, 5);
    expect(lat.data[29]).toBeCloseTo(-20, 5);
    const qa = await f.readDataset("PRODUCT/qa_value");
    expect(qa.info.dtype).toEqual({ kind: "uint", size: 1 });
    expect(qa.data[0]).toBe(40);
    expect(qa.data[19]).toBe(255);
    const co = await f.readDataset("PRODUCT/carbonmonoxide_total_column");
    expect(co.data[6]).toBeGreaterThan(1e36); // fill value survives decoding untouched
    expect(co.data[29]).toBeCloseTo(0.049, 6);
  });

  test("assembles a 2x2 multi-chunk variable with ragged edge chunks", async () => {
    const f = await S5pHdf5File.open(bufferSource(fx("s5p-no2-mini.nc")));
    const v = await f.readDataset("PRODUCT/nitrogendioxide_tropospheric_column");
    expect(v.info.layout.kind).toBe("chunked");
    expect(v.info.shape).toEqual([1, 7, 6]);
    expect(v.data.length).toBe(42);
    for (let i = 0; i < 42; i++) expect(v.data[i]).toBeCloseTo(1e-5 * (1 + i), 10);
  });

  test("parser guard: non-HDF5 bytes and missing paths throw S5pHdf5Error", async () => {
    await expect(S5pHdf5File.open(bufferSource(new TextEncoder().encode("<Error>AccessDenied</Error>".padEnd(64))))).rejects.toThrow(
      S5pHdf5Error,
    );
    const f = await S5pHdf5File.open(bufferSource(fx("s5p-co-mini.nc")));
    await expect(f.readDataset("PRODUCT/nitrogendioxide_tropospheric_column")).rejects.toThrow(/not found/);
    const bad = fx("s5p-co-mini.nc").slice();
    bad[8] = 0; // superblock v0 (symbol-table groups) is out of scope
    await expect(S5pHdf5File.open(bufferSource(bad))).rejects.toThrow(/superblock v0/);
  });

  test("unshuffle inverts HDF5 byte shuffle and keeps the remainder", () => {
    const orig = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const shuffled = new Uint8Array([1, 5, 2, 6, 3, 7, 4, 8, 9]); // 2 x uint32 + 1 trailing byte
    expect([...unshuffle(shuffled, 4)]).toEqual([...orig]);
    expect([...decodeFilters(new Uint8Array([9, 9, 1, 2, 3, 4]), [3], 0, 1)]).toEqual([9, 9]);
  });
});

describe("sentinel5p listing", () => {
  test("parses the verbatim S3 listing and keeps one file per orbit", () => {
    const files = parseS5pListing(LISTING, CO);
    expect(files.length).toBe(14);
    expect(files[0].orbit).toBe(46402);
    expect(files.every((f) => f.url.startsWith("https://meeo-s5p.s3.amazonaws.com/OFFL/L2__CO____/2026/09/27/S5P_OFFL_L2__CO_____"))).toBe(true);
    expect(files.every((f) => f.processor === "020901")).toBe(true);
  });

  test("newest production wins when an orbit is reprocessed", () => {
    const dup = LISTING.replace(
      "</ListBucketResult>",
      "<Contents><Key>OFFL/L2__CO____/2026/09/27/S5P_OFFL_L2__CO_____20260927T002712_20260927T020841_46402_03_020901_20260930T000000.nc</Key><Size>1</Size></Contents></ListBucketResult>",
    );
    const f = parseS5pListing(dup, CO).find((x) => x.orbit === 46402);
    expect(f?.production).toBe("20260930T000000");
  });

  test("parser guard: shape drift throws S5pShapeError", () => {
    expect(() => parseS5pListing("<html>maintenance</html>", CO)).toThrow(S5pShapeError);
    expect(() => parseS5pListing(LISTING.replace("<IsTruncated>false", "<IsTruncated>true"), CO)).toThrow(/truncated/);
    expect(() => parseS5pListing(LISTING.replace(/_46402_03_/, "_4640X_03_"), CO)).toThrow(/unexpected object name/);
    expect(() => parseS5pListing(LISTING, NO2)).toThrow(/is not L2__NO2___/);
  });

  test("LAC window selection needs gap-free coverage of 14:00-23:30 UTC", () => {
    const files = parseS5pListing(LISTING, CO);
    const sel = selectLacOrbits(files, "2026-09-27");
    expect(sel?.map((f) => f.orbit)).toEqual([46410, 46411, 46412, 46413, 46414, 46415]);
    const gap = files.filter((f) => f.orbit !== 46412);
    expect(selectLacOrbits(gap, "2026-09-27")).toBeNull();
    expect(selectLacOrbits(files.filter((f) => f.orbit < 46415), "2026-09-27")).toBeNull();
  });

  test("list URL is the per-day prefix", () => {
    expect(s5pListUrl(CO, "2026-09-27")).toBe(
      "https://meeo-s5p.s3.amazonaws.com/?list-type=2&prefix=OFFL/L2__CO____/2026/09/27/",
    );
  });
});

describe("sentinel5p aggregation", () => {
  const index = loadCountryIndex();

  test("country index covers the 25 Atlas geos and assigns capitals", () => {
    expect(index.isos.length).toBe(25);
    expect(index.countryOf(4.71, -74.07)).toBe("COL");
    expect(index.countryOf(-34.6, -58.38)).toBe("ARG");
    expect(index.countryOf(-20, -100)).toBeNull(); // Pacific
  });

  test("qa filter, fill drop, point-in-polygon, and the pixel floor", async () => {
    const acc: S5pAccumulator = new Map();
    const kept = await readOrbitInto(acc, bufferSource(fx("s5p-co-mini.nc")), CO, 46412, index);
    expect(kept).toBe(17); // 10 COL + 10 PER - qa40 - fill - qa255 (ocean pixels never count)
    expect(acc.get("COL")?.n).toBe(8);
    expect(acc.get("PER")?.n).toBe(9);
    const files = parseS5pListing(LISTING, CO);
    expect(finalizeCountryDays(acc, CO, "2026-09-27", files, "2026-09-29T07:20:52.000Z")).toEqual([]); // < floor
    const rows = finalizeCountryDays(acc, CO, "2026-09-27", files, "2026-09-29T07:20:52.000Z", 1);
    expect(rows.map((r) => r.iso3)).toEqual(["COL", "PER"]);
    expect(rows[0].co_column_mol_m2).toBeCloseTo(0.024875, 5); // mean of k in {1..5,7,8,9} of 0.02+0.001k
    expect(rows[1].co_column_mol_m2).toBeCloseTo(0.034, 5); // mean of k 10..18
    expect(rows[0].s5p_pixels).toBe(8);
    expect(rows[0].s5p_orbits).toEqual([46412]);
    expect(rows[0].source_url).toContain("_46412_");
    expect(rows[0].geo_method).toBe(GEO_METHOD_S5P);
  });

  test("NO2 applies the stricter 0.75 qa threshold and the µmol/m² multiplier", () => {
    const acc: S5pAccumulator = new Map();
    const lat = [-34.6, -34.6, -34.6];
    const lon = [-58.4, -58.4, -58.4];
    accumulateSwath(acc, { lat, lon, qa: [80, 75, 100], value: [2e-5, 9e-5, 4e-5] }, NO2, 1, index);
    const rows = finalizeCountryDays(acc, NO2, "2026-09-21", [{ orbit: 1, url: "u", processor: "020901" } as never], "t", 1);
    expect(rows[0].no2_trop_column_umol_m2).toBeCloseTo(30, 6);
    expect(rows[0].s5p_pixels).toBe(2);
    expect(() => accumulateSwath(acc, { lat, lon: [1], qa: [], value: [] }, NO2, 1, index)).toThrow(S5pShapeError);
  });
});

describe("sentinel5p run (offline)", () => {
  const index = loadCountryIndex();
  const now = new Date("2026-09-28T12:00:00Z");
  const listing = async (url: string) => (url.includes("/2026/09/27/") ? LISTING : null);

  test("end to end: complete day -> country-day rows over every LAC orbit", async () => {
    const res = await runSentinel5p(CO, {
      now,
      days: 1,
      searchDays: 1,
      listing,
      index,
      sourceFor: () => bufferSource(fx("s5p-co-mini.nc")),
    });
    const rows = res.observations as S5pObservation[];
    expect(res.coverage_iso3).toEqual(["COL", "PER"]);
    expect(rows[0].s5p_pixels).toBe(48); // 8 px x 6 LAC orbits >= floor
    expect(rows[0].s5p_pixels).toBeGreaterThanOrEqual(S5P_MIN_PIXELS);
    expect(rows[0].s5p_orbits).toEqual([46410, 46411, 46412, 46413, 46414, 46415]);
    expect(rows[0].period).toBe("2026-09-27");
    expect(rows[0].version).toBe(S5P_VERSION);
    expect(rows[0].source).toBe("SENTINEL5P_CO");
    expect(rows[0].available_ts).toBe("2026-09-29T12:19:24.000Z"); // newest production among the 6 (orbit 46415)
  });

  test("one failed orbit drops the whole day (no partial means)", async () => {
    let calls = 0;
    const res = await runSentinel5p(CO, {
      now,
      days: 1,
      searchDays: 1,
      listing,
      index,
      sourceFor: () => {
        calls++;
        return calls === 3 ? bufferSource(new Uint8Array(64)) : bufferSource(fx("s5p-co-mini.nc"));
      },
    });
    expect(res.observations).toEqual([]);
  });

  test("dead listing -> [] without throwing", async () => {
    const res = await runSentinel5p(NO2, { now, days: 1, searchDays: 2, listing: async () => null, index });
    expect(res.observations).toEqual([]);
    expect(res.coverage_iso3).toEqual([]);
  });
});
