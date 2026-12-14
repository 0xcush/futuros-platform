#!/usr/bin/env python3
"""Rebuild public/investigacion/index.json from papers/*.json."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAPERS = ROOT / "public" / "investigacion" / "papers"
INDEX = ROOT / "public" / "investigacion" / "index.json"
COVERAGE = ROOT / "public" / "investigacion" / "coverage.json"

GRADE_RANK = {"A": 3, "B": 2, "C": 1}
TRANSFER_RANK = {"local": 3, "latam_peer": 2, "global_transfer": 1, "assumption": 0}


def max_grade(grades: list[str]) -> str | None:
    best = None
    best_r = 0
    for g in grades:
        r = GRADE_RANK.get(g or "", 0)
        if r > best_r:
            best_r = r
            best = g
    return best


def best_transfer(cites: list[dict]) -> str | None:
    best = None
    best_r = -1
    for c in cites:
        t = c.get("evidence_transfer")
        r = TRANSFER_RANK.get(t or "", -1)
        if r > best_r:
            best_r = r
            best = t
    return best


def main() -> int:
    papers_dir = PAPERS
    if len(sys.argv) > 1:
        papers_dir = Path(sys.argv[1])
    index_path = INDEX if papers_dir == PAPERS else papers_dir.parent / "index.json"
    coverage_path = COVERAGE if papers_dir == PAPERS else papers_dir.parent / "coverage.json"

    entries = []
    coverage: dict = {}
    for path in sorted(papers_dir.glob("*.json")):
        data = json.loads(path.read_text())
        body = data.get("body_es") or data.get("body_md") or ""
        cites = data.get("citations") or []
        levers = data.get("levers") or []
        grades = []
        for L in levers:
            g = L.get("evidence_grade")
            if g:
                grades.append(g)
        for c in cites:
            g = c.get("evidence_grade")
            if g:
                grades.append(g)
        n_doi = sum(1 for c in cites if c.get("doi"))
        n_assumption = sum(1 for c in cites if c.get("verify") == "ASSUMPTION")
        n_verify = sum(1 for c in cites if c.get("verify") == "VERIFY-DOI")
        mg = max_grade(grades)
        bt = best_transfer(cites)
        lever_grades = sorted({L.get("evidence_grade") for L in levers if L.get("evidence_grade")})
        entry = {
            "id": data["id"],
            "slug": data["slug"],
            "iso3": data["iso3"],
            "eje": data["eje"],
            "title_es": data["title_es"],
            "title_en": data.get("title_en") or data["title_es"],
            "title_pt": data.get("title_pt") or data["title_es"],
            "abstract_es": data["abstract_es"],
            "abstract_en": data.get("abstract_en") or data["abstract_es"],
            "n_citations": len(cites),
            "n_levers": len(levers),
            "n_doi": n_doi,
            "n_assumption": n_assumption,
            "n_verify_doi": n_verify,
            "body_len": len(body),
            "max_evidence_grade": mg,
            "best_transfer": bt,
            "lever_grades": lever_grades,
            "generated_at": data.get("generated_at"),
            "path": f"/investigacion/papers/{path.name}",
        }
        entries.append(entry)
        coverage.setdefault(data["iso3"], {})[data["eje"]] = {
            "slug": data["slug"],
            "n_levers": len(levers),
            "body_len": len(body),
            "max_evidence_grade": mg,
            "best_transfer": bt,
            "n_doi": n_doi,
        }

    payload = {
        "generated_at": __import__("datetime").datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(entries),
        "papers": entries,
        "stats": {
            "min_body_len": min((e["body_len"] for e in entries), default=0),
            "max_body_len": max((e["body_len"] for e in entries), default=0),
            "total_dois": sum(e["n_doi"] for e in entries),
            "below_2800": sum(1 for e in entries if e["body_len"] < 2800),
            "grade_A": sum(1 for e in entries if e.get("max_evidence_grade") == "A"),
            "grade_B": sum(1 for e in entries if e.get("max_evidence_grade") == "B"),
            "grade_C": sum(1 for e in entries if e.get("max_evidence_grade") == "C"),
            "transfer_local": sum(1 for e in entries if e.get("best_transfer") == "local"),
            "transfer_latam": sum(1 for e in entries if e.get("best_transfer") == "latam_peer"),
            "transfer_global": sum(1 for e in entries if e.get("best_transfer") == "global_transfer"),
        },
    }
    index_path.parent.mkdir(parents=True, exist_ok=True)
    index_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    coverage_path.write_text(
        json.dumps({"generated_at": payload["generated_at"], **coverage}, ensure_ascii=False, indent=2) + "\n"
    )
    # Public triage CSV for Research UI (/investigacion/local-transfer-board.csv)
    import csv

    board_path = papers_dir.parent / "local-transfer-board.csv"
    local_rows = [e for e in entries if e.get("best_transfer") == "local"]
    local_rows.sort(key=lambda e: (e["iso3"], e["eje"]))
    with board_path.open("w", newline="") as fh:
        w = csv.DictWriter(
            fh,
            fieldnames=[
                "iso3",
                "eje",
                "slug",
                "n_doi",
                "n_citations",
                "n_levers",
                "body_len",
                "max_evidence_grade",
            ],
        )
        w.writeheader()
        for e in local_rows:
            w.writerow({k: e.get(k) for k in w.fieldnames})

    print(f"indexed {len(entries)} papers → {index_path}")
    print(f"coverage → {coverage_path} stats={payload['stats']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
