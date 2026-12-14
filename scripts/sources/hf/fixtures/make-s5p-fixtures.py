"""Regenerate the tiny Sentinel-5P-shaped HDF5 fixtures used by
sentinel5p-tropomi.test.ts (zero-network tests of scripts/sources/hf/s5p-hdf5.ts).

The real TROPOMI L2 files on s3://meeo-s5p are netCDF4 = HDF5 superblock v2,
object-header v2, dense (fractal-heap) link storage in /PRODUCT, and chunked
variables filtered fletcher32 + shuffle + deflate. These fixtures reproduce
that encoding at toy size with h5py (libver v108 = the same file-format
features netCDF-C writes), so the TypeScript reader is exercised on genuine
HDF5 bytes, not a mock.

  python3 -m venv /tmp/h5 && /tmp/h5/bin/pip install h5py numpy
  /tmp/h5/bin/python scripts/sources/hf/fixtures/make-s5p-fixtures.py

Values are synthetic test numbers, never shipped as data.
"""
import os

import h5py
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FILL = np.float32(9.96921e36)


def base(f, nscan, npix):
    f.attrs["time_reference"] = "2026-09-20T00:00:00Z"
    f.attrs["processor_version"] = "2.9.1"
    f.create_group("METADATA", track_order=True)
    p = f.create_group("PRODUCT", track_order=True)
    p.create_group("SUPPORT_DATA", track_order=True)
    p.create_dataset("scanline", data=np.arange(nscan, dtype=np.float64))
    p.create_dataset("ground_pixel", data=np.arange(npix, dtype=np.float64))
    p.create_dataset("time", data=np.array([527385600], dtype=np.int32))
    p.create_dataset("corner", data=np.arange(4, dtype=np.float64))
    p.create_dataset("layer", data=np.arange(3, dtype=np.float64))
    p.create_dataset("delta_time", data=np.zeros((1, nscan), dtype=np.int32))
    return p


def var(p, name, arr, chunks):
    return p.create_dataset(
        name, data=arr, chunks=chunks, fletcher32=True, shuffle=True, compression="gzip", compression_opts=4
    )


def co():
    # 1 x 6 x 5 swath. Row 0-1 over Bogota, rows 2-3 over Lima, rows 4-5 ocean.
    nscan, npix = 6, 5
    lat = np.zeros((1, nscan, npix), np.float32)
    lon = np.zeros((1, nscan, npix), np.float32)
    val = np.zeros((1, nscan, npix), np.float32)
    qa = np.zeros((1, nscan, npix), np.uint8)
    for s in range(nscan):
        for g in range(npix):
            if s < 2:
                lat[0, s, g], lon[0, s, g] = 4.6 + 0.02 * s, -74.1 + 0.02 * g
            elif s < 4:
                lat[0, s, g], lon[0, s, g] = -12.0 - 0.02 * s, -76.9 + 0.02 * g
            else:
                lat[0, s, g], lon[0, s, g] = -20.0, -100.0 + g
            val[0, s, g] = np.float32(0.02 + 0.001 * (s * npix + g))
            qa[0, s, g] = 100
    qa[0, 0, 0] = 40  # below the CO 0.5 threshold -> dropped
    val[0, 1, 1] = FILL  # fill value -> dropped
    qa[0, 3, 4] = 255  # qa fill -> dropped
    with h5py.File(os.path.join(HERE, "s5p-co-mini.nc"), "w", libver=("v108", "v108"), track_order=True) as f:
        p = base(f, nscan, npix)
        var(p, "qa_value", qa, (1, nscan, npix))
        var(p, "latitude", lat, (1, nscan, npix))
        var(p, "longitude", lon, (1, nscan, npix))
        var(p, "carbonmonoxide_total_column", val, (1, nscan, npix))
        var(p, "carbonmonoxide_total_column_precision", val * 0.01, (1, nscan, npix))


def no2():
    # 1 x 7 x 6 swath, 2 x 2 chunks with ragged edges (like the real NO2 files).
    nscan, npix = 7, 6
    idx = np.arange(nscan * npix, dtype=np.float32).reshape(1, nscan, npix)
    lat = (-34.6 + 0.01 * idx).astype(np.float32)
    lon = (-58.4 + 0.0 * idx).astype(np.float32)
    val = (1e-5 * (1 + idx)).astype(np.float32)
    qa = np.full((1, nscan, npix), 100, np.uint8)
    qa[0, 0, 1] = 60  # below the NO2 0.75 threshold
    with h5py.File(os.path.join(HERE, "s5p-no2-mini.nc"), "w", libver=("v108", "v108"), track_order=True) as f:
        p = base(f, nscan, npix)
        var(p, "latitude", lat, (1, 4, 3))
        var(p, "longitude", lon, (1, 4, 3))
        var(p, "qa_value", qa, (1, nscan, npix))
        var(p, "nitrogendioxide_tropospheric_column", val, (1, 4, 3))
        var(p, "nitrogendioxide_tropospheric_column_precision", val * 0.1, (1, 4, 3))
        var(p, "air_mass_factor_troposphere", val, (1, 4, 3))


if __name__ == "__main__":
    co()
    no2()
    print("wrote", sorted(x for x in os.listdir(HERE) if x.startswith("s5p-")))
