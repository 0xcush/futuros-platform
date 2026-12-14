#!/usr/bin/env python3
"""freshness-guard — snapshot / compare / repair parameter-cache indicator state.

The multisource runner prunes+rewrites exactly the indicator ids a run produced.
If an adapter returns fewer countries than last time (throttle, transport drop,
auth change), those cells are silently DELETED. This guard makes every rerun
non-destructive by construction:

    snapshot  -> record {indicator_id: {country: (vintage, value)}} before a run
    compare   -> after the run, report per-indicator coverage/vintage deltas
    repair    -> restore, from the snapshot, ONLY the (indicator, country) cells
                 that regressed (disappeared or moved backwards in vintage),
                 leaving genuine advances in place.

Usage:
    python3 scripts/freshness-guard.py snapshot <out.json> [--only=<substr>,...]
    python3 scripts/freshness-guard.py compare  <before.json> [--only=...]
    python3 scripts/freshness-guard.py repair   <before.json> [--only=...] [--apply]
"""
import json, sys, os, glob, collections

PCACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "data", "parameter-cache")
PCACHE = os.path.normpath(PCACHE)


def load_cells():
    for fp in sorted(glob.glob(os.path.join(PCACHE, "*.json"))):
        try:
            with open(fp, encoding="utf8") as fh:
                cell = json.load(fh)
        except Exception:
            continue
        payload = cell.get("payload")
        if not payload:
            continue
        yield fp, cell, payload


def key_of(fp):
    """cell key = <pillar>__<ISO3> from the filename"""
    return os.path.basename(fp)[:-5]


def snapshot(only_terms):
    snap = {}
    for fp, _cell, payload in load_cells():
        ck = key_of(fp)
        for ind in payload.get("indicators") or []:
            iid = ind.get("id")
            if not iid:
                continue
            if only_terms and not any(t in iid.lower() or t in str(ind.get("source", "")).lower() for t in only_terms):
                continue
            snap.setdefault(iid, {})[ck] = {
                "vintage": ind.get("vintage_year"),
                "value": ind.get("value"),
                "obj": ind,
            }
    return snap


def strip_objs(snap):
    return {iid: {ck: {"vintage": v["vintage"], "value": v["value"], "obj": v["obj"]}
                  for ck, v in cells.items()} for iid, cells in snap.items()}


def diff(before, after):
    """returns per-indicator: gone[], regressed[(ck,oldv,newv)], advanced[(ck,oldv,newv)], added[]"""
    out = {}
    for iid in sorted(set(before) | set(after)):
        b = before.get(iid, {})
        a = after.get(iid, {})
        gone = sorted(set(b) - set(a))
        added = sorted(set(a) - set(b))
        regressed, advanced = [], []
        for ck in sorted(set(b) & set(a)):
            bv, av = b[ck].get("vintage"), a[ck].get("vintage")
            if isinstance(bv, int) and isinstance(av, int):
                if av < bv:
                    regressed.append((ck, bv, av))
                elif av > bv:
                    advanced.append((ck, bv, av))
        if gone or added or regressed or advanced:
            out[iid] = {"gone": gone, "added": added, "regressed": regressed, "advanced": advanced,
                        "n_before": len(b), "n_after": len(a)}
    return out


def cmd_compare(before, only_terms):
    after = snapshot(only_terms)
    d = diff(before, after)
    if not d:
        print("no change")
        return 0
    bad = 0
    print("%-38s %5s %5s  %s" % ("indicator", "before", "after", "delta"))
    for iid, r in sorted(d.items()):
        flags = []
        if r["gone"]:
            flags.append("LOST %d (%s)" % (len(r["gone"]), ",".join(x.split("__")[-1] for x in r["gone"][:8])))
            bad += len(r["gone"])
        if r["regressed"]:
            flags.append("REGRESSED %d (%s)" % (len(r["regressed"]),
                         ",".join("%s %s->%s" % (c.split("__")[-1], o, n) for c, o, n in r["regressed"][:6])))
            bad += len(r["regressed"])
        if r["advanced"]:
            yrs = collections.Counter("%s->%s" % (o, n) for _c, o, n in r["advanced"])
            flags.append("ADVANCED %d (%s)" % (len(r["advanced"]), ", ".join("%s x%d" % (k, v) for k, v in yrs.most_common(3))))
        if r["added"]:
            flags.append("NEW %d" % len(r["added"]))
        print("%-38s %5d %5d  %s" % (iid[:38], r["n_before"], r["n_after"], " | ".join(flags)))
    print("\nregression cells (lost+backwards): %d" % bad)
    return bad


def cmd_repair(before, only_terms, apply_it):
    after = snapshot(only_terms)
    d = diff(before, after)
    # collect (cell_key -> {iid: obj}) that must be restored
    restore = collections.defaultdict(dict)
    for iid, r in d.items():
        for ck in r["gone"]:
            restore[ck][iid] = before[iid][ck]["obj"]
        for ck, _o, _n in r["regressed"]:
            restore[ck][iid] = before[iid][ck]["obj"]
    if not restore:
        print("nothing to repair")
        return 0
    total = sum(len(v) for v in restore.values())
    print("restoring %d indicator-cells across %d files%s" % (total, len(restore), "" if apply_it else " (DRY RUN — pass --apply)"))
    for ck, inds in sorted(restore.items()):
        print("  %-46s %s" % (ck, ",".join(sorted(inds))))
    if not apply_it:
        return total
    for fp, cell, payload in load_cells():
        ck = key_of(fp)
        if ck not in restore:
            continue
        arr = payload.get("indicators") or []
        by_id = {x.get("id"): i for i, x in enumerate(arr)}
        for iid, obj in restore[ck].items():
            if iid in by_id:
                arr[by_id[iid]] = obj
            else:
                arr.append(obj)
        payload["indicators"] = arr
        # Indent 2 + trailing newline is the canonical parameter-cache format —
        # it is what scripts/ingest-multisource.ts writes (JSON.stringify(x,
        # null, 2)) and what every committed cell uses. Writing indent=1 here
        # re-formatted every repaired file end to end, so a 6-cell repair showed
        # up as a ~450k-line diff and buried the actual data change in review.
        with open(fp, "w", encoding="utf8") as fh:
            json.dump(cell, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
    print("repaired.")
    return total


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    cmd = sys.argv[1]
    only = []
    for a in sys.argv[2:]:
        if a.startswith("--only="):
            only = [t.strip().lower() for t in a[len("--only="):].split(",") if t.strip()]
    apply_it = "--apply" in sys.argv
    pos = [a for a in sys.argv[2:] if not a.startswith("--")]

    if cmd == "snapshot":
        out = pos[0]
        snap = snapshot(only)
        with open(out, "w", encoding="utf8") as fh:
            json.dump(snap, fh, ensure_ascii=False)
        n = sum(len(v) for v in snap.values())
        print("snapshot: %d indicators, %d indicator-cells -> %s" % (len(snap), n, out))
        return 0

    with open(pos[0], encoding="utf8") as fh:
        before = json.load(fh)
    # Filter the BASELINE by the same terms as the live snapshot. Without this,
    # every indicator outside the filter looks "gone" and repair would restore
    # the whole platform to baseline — including deliberate corrections.
    if only:
        before = {iid: cells for iid, cells in before.items()
                  if any(t in iid.lower() or
                         any(t in str(c.get("obj", {}).get("source", "")).lower() for c in cells.values())
                         for t in only)}

    if cmd == "compare":
        cmd_compare(before, only)
        return 0
    if cmd == "repair":
        cmd_repair(before, only, apply_it)
        return 0
    print("unknown command %r" % cmd)
    return 2


if __name__ == "__main__":
    sys.exit(main())
