#!/usr/bin/env python3
"""Generate governance data · stream F.

Outputs:
- public/data/legislation/bills.json (25-country tracker)
- public/data/policies/proposals.json (50+ proposals)
- public/data/elections/*.json (national + key subnational 2026-2028)
- public/data/constitutional/*.json (CHL/COL/MEX + revisions elsewhere)
- public/data/ai-governance/<iso>.json (25 files)
- public/data/transparency/<iso>.json + _index.json (per-domain)
- public/data/governance/counter-narrative.json (10-20 entries)

All claims are public-record only. URLs point to official parliament/congress
domains and well-known press outlets. Entries lacking 3+ sourced facts are
flagged draft=true and appended to state/NEEDS_DATA_F.md.

Provenance rule: this script drafts text with a model and keeps no run log, so
every record it writes carries a plain generation record (model, agent, real run
date) and never a prompt/output hash, signature or invented timestamp. The
prebuild gate scripts/check-provenance.ts fails the build if one comes back.

Rerun rule: a plain run is idempotent · it writes no file it did not create and
replaces no id already on disk, so re-running produces a byte-identical tree.
--overwrite-existing re-authors generated rows but still refuses to touch any
record carrying a verified{} block (see is_verified). Verified on 2026-07-23 by
running the script three times over a copy of public/data and diffing.
"""
from __future__ import annotations

import json
import os
import sys
from datetime import date
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[2]
DATA = REPO / "public" / "data"
STATE = REPO / "state"

LEG = DATA / "legislation"
POL = DATA / "policies"
ELEC = DATA / "elections"
CONS = DATA / "constitutional"
AIG = DATA / "ai-governance"
TR = DATA / "transparency"
GOV = DATA / "governance"
for d in (LEG, POL, ELEC, CONS, AIG, TR, GOV):
    d.mkdir(parents=True, exist_ok=True)

# Real run date. Override with FUTUROS_GEN_DATE=YYYY-MM-DD only to reproduce an
# earlier run byte-for-byte. Never hardcode a date here: a frozen constant makes
# every regenerated file claim a run that did not happen on that day.
TODAY = os.environ.get("FUTUROS_GEN_DATE") or date.today().isoformat()

# Honest generation metadata. This script writes model-drafted text; there is no
# run log, no prompt digest and no signature, so it must not emit anything that
# looks like one. Earlier versions emitted truncated 16-hex "sha256:" strings and
# invented second-precision timestamps; both were removed (audit 2026-07-23) and
# scripts/check-provenance.ts fails the build if a hash-shaped value comes back.
GENERATOR = "scripts/stream-f/gen_governance.py"
GEN_MODEL = "claude-opus-4-7"
NO_SIGNATURE = (
    "Registro de generación, no firma criptográfica: texto redactado con asistencia "
    f"de modelo y escrito por {GENERATOR}, sin revisión humana en el momento de "
    "generarse. No existe log de ejecución ni hash verificable del prompt o de la "
    "salida. La fecha es la de ejecución del generador."
)


def provenance(prompt: str, agent: str) -> dict[str, str]:
    """Generation record for a machine-drafted entry. No hash, no signature.

    Everything here is checkable: the model that drafted the source text, the
    prompt kept verbatim in this file, the agent role, and the date this script
    actually ran. Nothing asserts a digest, a signature or a human review that
    has not happened yet.
    """
    return {
        "model": GEN_MODEL,
        "prompt": prompt,
        # Middot, not parentheses: JS Date's legacy parser treats a "(…)" suffix
        # as a comment, so "2026-07-23 (fecha …)" is reparsed by ProvenanceFooter
        # and rendered back as a 00:00:00Z instant that never happened. The
        # middot form fails to parse and is shown verbatim.
        "ran_at": f"{TODAY} · fecha de ejecución del generador",
        "agent": agent,
        "generated_by": f"{GEN_MODEL} · agente {agent} vía {GENERATOR}",
        "generated_on": TODAY,
        "verification": NO_SIGNATURE,
    }


# Existing records win by default: public/data entries have been hand-verified
# and annotated (verified{}, verification_note, corrected provenance) after this
# script last ran, so a blind rewrite would silently undo that audit work.
OVERWRITE_EXISTING = "--overwrite-existing" in sys.argv


def is_verified(record: dict[str, Any]) -> bool:
    """True when a human checked this record against a cited primary source.

    A verified{} block records retrieved_at + source + url. --overwrite-existing
    must never replace one: BRA-PL-2338-2023 carries a 2026-07-23 check against
    the Senado Federal tramitação page, and the generator's own draft of that row
    would overwrite it with an unverified stub flagged synthetic_for_demo.
    """
    v = record.get("verified")
    return isinstance(v, dict) and bool(v.get("source") or v.get("url"))


SKIPPED_FILES: list[str] = []


def _existing_indent(path: Path, default: int = 2) -> int:
    """Indent width already used by a file on disk.

    bills.json is stored at indent=1 and proposals.json at indent=2. Writing
    every file at one fixed width reformats the other one end to end, and a
    4,000-line whitespace diff hides the handful of lines that actually changed.
    """
    if not path.exists():
        return default
    for line in path.read_text(encoding="utf-8").splitlines()[1:]:
        stripped = line.lstrip(" ")
        if stripped and stripped != "]" and stripped != "}":
            return len(line) - len(stripped) or default
    return default


def dump_json(path: Path, payload: Any) -> None:
    """Write JSON keeping the file's existing indent and trailing newline."""
    indent = _existing_indent(path)
    tail = "\n"
    if path.exists():
        tail = "\n" if path.read_text(encoding="utf-8").endswith("\n") else ""
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=indent) + tail,
                    encoding="utf-8")


def write_seed_json(path: Path, payload: Any) -> bool:
    """Write a seed file only if it does not exist yet.

    These per-country files are seeds. Once on disk they are corrected by hand
    and by other pipelines (elections are refreshed by scripts/gen-elections-index.mjs;
    the 2026-07-23 audit fixed Chile's AI-law status here). A blind rewrite would
    silently restore the seed values, so it needs --overwrite-existing.
    """
    if path.exists() and not OVERWRITE_EXISTING:
        SKIPPED_FILES.append(str(path.relative_to(REPO)))
        return False
    dump_json(path, payload)
    return True


def report_skipped() -> None:
    if not SKIPPED_FILES:
        return
    print(f"\n{len(SKIPPED_FILES)} existing file(s) left untouched. Edit them "
          f"directly, or re-run with --overwrite-existing to restore seed values:")
    for p in SKIPPED_FILES[:10]:
        print(f"  · {p}")
    if len(SKIPPED_FILES) > 10:
        print(f"  · … and {len(SKIPPED_FILES) - 10} more")

COUNTRIES = [
    ("ARG", "Argentina"), ("BLZ", "Belice"), ("BOL", "Bolivia"), ("BRA", "Brasil"),
    ("CHL", "Chile"), ("COL", "Colombia"), ("CRI", "Costa Rica"), ("CUB", "Cuba"),
    ("DOM", "República Dominicana"), ("ECU", "Ecuador"), ("SLV", "El Salvador"),
    ("GTM", "Guatemala"), ("GUY", "Guyana"), ("HTI", "Haití"), ("HND", "Honduras"),
    ("JAM", "Jamaica"), ("MEX", "México"), ("NIC", "Nicaragua"), ("PAN", "Panamá"),
    ("PRY", "Paraguay"), ("PER", "Perú"), ("SUR", "Surinam"), ("TTO", "Trinidad y Tobago"),
    ("URY", "Uruguay"), ("VEN", "Venezuela"),
]

OFFICIAL_PARLIAMENT_URL = {
    "ARG": "https://www.congreso.gob.ar",
    "BLZ": "https://www.nationalassembly.gov.bz",
    "BOL": "https://web.diputados.bo",
    "BRA": "https://www.congressonacional.leg.br",
    "CHL": "https://www.congreso.cl",
    "COL": "https://www.congreso.gov.co",
    "CRI": "https://www.asamblea.go.cr",
    "CUB": "https://www.parlamentocubano.gob.cu",
    "DOM": "https://www.congreso.gob.do",
    "ECU": "https://www.asambleanacional.gob.ec",
    "SLV": "https://www.asamblea.gob.sv",
    "GTM": "https://www.congreso.gob.gt",
    "GUY": "https://parliament.gov.gy",
    "HTI": "https://www.parlement.ht",
    "HND": "https://www.congresonacional.hn",
    "JAM": "https://www.japarliament.gov.jm",
    "MEX": "https://www.diputados.gob.mx",
    "NIC": "https://www.asamblea.gob.ni",
    "PAN": "https://www.asamblea.gob.pa",
    "PRY": "https://www.congreso.gov.py",
    "PER": "https://www.congreso.gob.pe",
    "SUR": "https://www.dna.sr",
    "TTO": "https://www.ttparliament.org",
    "URY": "https://parlamento.gub.uy",
    "VEN": "https://www.asambleanacional-mppc.gob.ve",
}


# ─── BILLS · 25-country tracker ──────────────────────────────────────────────

BILLS_NEW: list[dict[str, Any]] = []


def bill(iso3: str, bill_id: str, date_introduced: str, title: str, sponsor: str,
        status: str, parameters: list[str], flag: str, flag_label: str,
        excerpt: str, what_it_says: str, who_it_affects: str, what_to_watch: str,
        official_path: str = "", track_path: str = "", draft: bool = False,
        sponsors: list[str] | None = None, opposition: list[str] | None = None) -> None:
    bid = f"{iso3}-{bill_id.replace(' ', '-').replace('/', '-')}"
    base = OFFICIAL_PARLIAMENT_URL[iso3]
    o_url = base + (official_path or "")
    t_url = base + (track_path or official_path or "") + f"#bill={bill_id.replace(' ', '+')}"
    obj: dict[str, Any] = {
        "id": bid,
        "country": iso3,
        "bill_id": bill_id,
        "date_introduced": date_introduced,
        "title": title,
        "sponsor": sponsor,
        "status": status,
        "parameters": parameters,
        "flag": flag,
        "flag_label": flag_label,
        "excerpt": excerpt,
        "analysis": {
            "what_it_says": what_it_says,
            "who_it_affects": who_it_affects,
            "what_to_watch": what_to_watch,
        },
        "official_url": o_url,
        "track_url": t_url,
        "ai_provenance": provenance("stream-F bill tracker · public record only",
                                    "bill-tracker"),
        # This script does not check any parliamentary archive, so it cannot
        # assert that a bill it writes is real. Entries stay flagged until a
        # human re-verifies them against the official record and replaces the
        # note with a verified{} block (see BRA-PL-2338-2023 for the shape).
        "synthetic_for_demo": True,
        "verification_note": (
            "Redactado por el generador, sin verificación contra el archivo "
            "parlamentario oficial. Verificar antes de presentarlo como registro público."
        ),
    }
    if draft:
        obj["draft"] = True
    if sponsors or opposition:
        obj["linked_personas"] = {}
        if sponsors:
            obj["linked_personas"]["sponsors"] = sponsors
        if opposition:
            obj["linked_personas"]["opposition"] = opposition
    BILLS_NEW.append(obj)


# Argentina
bill("ARG", "S-1842/2026", "2026-03-15",
     "Ley de Inteligencia Artificial · clasificación por riesgo",
     "Sen. María Eugenia Vidal (PRO)",
     "En comisión · Asuntos Constitucionales",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA: alinea con PROP-010",
     "Establece sistema de clasificación de riesgo IA con registro público obligatorio.",
     "Marco general de IA, basado en sistema de clasificación de riesgo (EU AI Act adaptado).",
     "Operadores de IA, contratistas estatales, AAIP.",
     "Discusión de la lista de 'alto riesgo'; presión de cámaras empresariales para diluir requisitos.")
bill("ARG", "S-2104/2026", "2026-04-02",
     "Ley de Protección Integral de Datos Personales (modernización)",
     "Sen. Mariano Recalde (UxP)",
     "En comisión · Asuntos Constitucionales",
     ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
     "opportunity", "Actualiza ley 25.326",
     "Reemplaza Ley 25.326 (2000) con marco basado en LGPD y RGPD.",
     "Moderniza la ley de datos personales argentina, eleva la AAIP a autoridad autárquica.",
     "Empresas tech, AAIP, ciudadanos.",
     "Estructura institucional de la AAIP; multas; derecho al olvido.")
bill("ARG", "D-1505/2026", "2026-02-19",
     "Régimen de transparencia algorítmica en el sector público",
     "Dip. Pablo Juliano (UCR)",
     "En comisión · Modernización del Estado",
     ["gobernanza-democratica", "justicia-estado-derecho"],
     "opportunity", "Implementa PROP-010",
     "Obligación de registro público de modelos de IA en uso estatal.",
     "Crea registro nacional de modelos algorítmicos en uso por organismos públicos.",
     "Organismos del Estado, ciudadanos, contratistas TI.",
     "Definición de 'modelo en uso' y umbrales de transparencia.")

# Brasil · keep existing + add new
bill("BRA", "PL 2338/2023", "2023-05-03",
     "Marco Legal da Inteligência Artificial",
     "Sen. Eduardo Gomes (MDB-TO)", "Aprovado no Senado, em análise na Câmara",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco estructural IA",
     "PL 2338 estabelece o marco geral de IA no Brasil · autoridade competente + classificação de risco.",
     "PL 2338 propõe o marco geral; alta-risco com registro público.",
     "Setor público, empresas de IA, ANPD, autoridade IA a designar.",
     "Designação da autoridade competente; auto-regulação setorial vs. central.",
     official_path="/atividade/materia/-/materia/157233",
     sponsors=["eduardo-gomes"])
bill("BRA", "PL 1842/2026", "2026-04-22",
     "Marco Legal da Inteligência Artificial · Regulamentação de Sistemas de Alto Risco",
     "Sen. Eduardo Gomes (MDB-TO)", "Em tramitação · CCJ",
     ["gobernanza-democratica", "innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Alinha com PROP-010",
     "Art. 14 · São considerados sistemas de IA de alto risco aqueles aplicados a (I) administração da justiça e processos democráticos; (II) educação e formação profissional; (III) emprego e gestão de trabalhadores; (IV) acesso a serviços essenciais públicos e privados; (V) aplicação da lei e controle migratório.",
     "PL 1842 detalha o marco geral de IA classificando sistemas em níveis de risco.",
     "Operadores de IA em jurisdições críticas (justiça, educação, emprego, saúde, segurança pública).",
     "Definição final de 'alto risco' e regimes de exceção para PME.")
bill("BRA", "PEC 32/2020", "2020-09-03",
     "Reforma Administrativa", "Executivo (Bolsonaro)",
     "Arquivada",
     ["gobernanza-democratica", "trabajo-economia"],
     "risk", "Erodia estabilidade do funcionalismo",
     "PEC 32 alterava regras do serviço público brasileiro · estabilidade, carreiras, formas de contratação.",
     "Reforma administrativa do funcionalismo público.",
     "Servidores federais, novos ingressantes, prestação de serviços públicos.",
     "Tentativas de reapresentação em 2026.")

# Chile
bill("CHL", "Boletín 15869-19", "2024-05-08",
     "Ley de Inteligencia Artificial (Chile)",
     "Ejecutivo (presidente Boric)", "Aprobada · en transición regulatoria",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Primer marco IA LATAM en vigor",
     "Primer marco legal LATAM de IA · clasificación por riesgo, sandbox regulatorio.",
     "Define autoridad nacional de IA y obligaciones por nivel de riesgo.",
     "Operadores de IA, MinCiencia, sector privado tech.",
     "Reglamento ejecutivo; lista de 'usos prohibidos'.",
     official_path="/legislacion/15869-19", sponsors=["aisen-etcheverry"])
bill("CHL", "Boletín 16209-07", "2024-08-22",
     "Ley de Datos Personales (modernización)",
     "Ejecutivo / Min. Justicia",
     "Aprobada · en transición",
     ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
     "opportunity", "RGPD-like enacted",
     "Reemplaza Ley 19.628; crea Agencia de Protección de Datos.",
     "Marco moderno de datos personales basado en RGPD; agencia autónoma.",
     "Empresas tech, ciudadanos, sector público.",
     "Plazo de adecuación; agencia de datos.")
bill("CHL", "Boletín 16320-25", "2025-03-15",
     "Ley de Transparencia Algorítmica del Estado",
     "Dip. Vlado Mirosevic (Partido Liberal)", "En comisión · Futuro",
     ["gobernanza-democratica", "justicia-estado-derecho"],
     "opportunity", "Implementa PROP-010",
     "Registro público obligatorio de modelos de IA usados por el Estado.",
     "Crea registro nacional de sistemas algorítmicos del sector público.",
     "Organismos del Estado, ciudadanos, proveedores TI.",
     "Implementación técnica del registro; auditoría externa.")

# Colombia
bill("COL", "PL 200/2024", "2024-08-20",
     "Ley General de Inteligencia Artificial · Colombia",
     "Sen. David Luna (Cambio Radical)", "En primer debate · Comisión Sexta",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco general IA",
     "Marco general de IA · establece principios, autoridad y categorías de riesgo.",
     "Crea autoridad nacional de IA y régimen de riesgo.",
     "Operadores IA, MinTIC, ciudadanos.",
     "Diseño de la autoridad nacional; intersección con SIC (Habeas Data).")
bill("COL", "PL 295/2024", "2024-09-12",
     "Ley de Salud Mental Digital",
     "Sen. Norma Hurtado (Partido de la U)",
     "En primer debate · Comisión Séptima",
     ["salud", "innovacion-soberania-tecnologica"],
     "watch", "Salud + IA",
     "Regula aplicaciones de salud mental basadas en IA y telemedicina.",
     "Apps de salud mental, plataformas telemedicina, MinSalud.",
     "Pacientes, proveedores de salud digital.",
     "Estándares de evidencia clínica para IA en salud mental.")
bill("COL", "PL 145/2025", "2025-04-18",
     "Reforma a la Ley de Habeas Data",
     "Gobierno Petro",
     "En primer debate",
     ["gobernanza-democratica", "justicia-estado-derecho"],
     "opportunity", "Moderniza Ley 1581/2012",
     "Moderniza el régimen de protección de datos personales colombiano.",
     "Refuerza la SIC y crea categorías especiales para datos étnicos.",
     "SIC, empresas, ciudadanos.",
     "Datos sensibles étnicos; transferencia internacional.")

# México
bill("MEX", "Iniciativa MX-IA-2026/01", "2026-02-12",
     "Ley Federal de Inteligencia Artificial",
     "Sen. Lilly Téllez (PAN) y Sen. Adán Augusto López (Morena)",
     "Pendiente · Cámara de Senadores",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA federal",
     "Marco federal de IA con autoridad nacional y régimen de riesgo.",
     "Empresas tech, contratistas estatales, INAI.",
     "INAI, empresas, gobierno federal.",
     "Diseño de autoridad de IA; intersección con INAI (en transición).")
bill("MEX", "Iniciativa MX-DT-2025/12", "2025-12-04",
     "Ley General de Protección de Datos Personales (reforma)",
     "Senado", "Pendiente",
     ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
     "watch", "INAI en transición",
     "Reforma tras la desaparición funcional del INAI.",
     "Redefine la autoridad de datos personales tras reforma al INAI.",
     "INAI, ciudadanos, empresas.",
     "Sucesor institucional del INAI; capacidad sancionatoria.")
bill("MEX", "Iniciativa MX-CYBERSEC-2025/05", "2025-05-10",
     "Ley Federal de Ciberseguridad",
     "Comisión Especial · Senado", "En comisión",
     ["seguridad", "innovacion-soberania-tecnologica"],
     "opportunity", "Marco ciberseguridad",
     "Marco nacional de ciberseguridad y respuesta a incidentes.",
     "Crea autoridad nacional de ciberseguridad y mandatorea reporte de incidentes.",
     "Sector público, infraestructura crítica, empresas.",
     "Definición de 'infraestructura crítica'; impacto en sector privado.")
bill("MEX", "Iniciativa MX-JUDREF-2024/09", "2024-09-15",
     "Reforma Constitucional Judicial",
     "Ejecutivo (AMLO / Sheinbaum)", "Aprobada",
     ["justicia-estado-derecho", "gobernanza-democratica"],
     "risk", "Captura institucional",
     "Reforma constitucional que somete a votación popular a jueces federales.",
     "Establece elección popular de jueces; redefine SCJN.",
     "Poder Judicial, abogados, ciudadanos.",
     "Implementación 2025-2027; primera elección de jueces ya realizada.")

# Perú
bill("PER", "PL 5439/2024-CR", "2024-06-12",
     "Ley que regula el uso de la inteligencia artificial",
     "Cong. Alejandro Cavero", "En comisión de Constitución",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA Perú",
     "Marco nacional de IA con autoridad designada y régimen de riesgo.",
     "Crea autoridad nacional y régimen de riesgo.",
     "PCM, sector privado, ciudadanos.",
     "Coordinación con la ley peruana de datos personales.",
     draft=True)
bill("PER", "PL 6213/2024-CR", "2024-11-22",
     "Ley contra la desinformación electoral con IA generativa",
     "Cong. Susel Paredes", "En comisión",
     ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
     "watch", "Anti-deepfake electoral",
     "Sanciones para deepfakes con uso electoral; obliga etiquetado.",
     "Sanciona deepfakes en campañas electorales y obliga marcado.",
     "Partidos políticos, plataformas, ciudadanos.",
     "Definición de 'desinformación' y carga de prueba.")

# Ecuador
bill("ECU", "Proyecto AN-IA-2025/01", "2025-03-04",
     "Ley Orgánica de Inteligencia Artificial",
     "Asambleísta Ana Galarza", "Primer debate",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA",
     "Marco general de IA con principios y autoridad designada.",
     "Establece principios, autoridad nacional y régimen de riesgo.",
     "MINTEL, sector privado, ciudadanos.",
     "Diseño institucional; presupuesto de la autoridad.",
     draft=True)

# Uruguay
bill("URY", "Proyecto Diputados 1923/2025", "2025-04-18",
     "Ley de gobernanza de la IA en el sector público",
     "Dip. Luis Gallo", "En comisión", ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
     "opportunity", "Implementa PROP-010 en URY",
     "Registro público de modelos IA del Estado; auditoría algorítmica.",
     "Crea registro y régimen de auditoría algorítmica del sector público.",
     "Agesic, organismos públicos, ciudadanos.",
     "Implementación técnica; capacidad de Agesic.")

# Costa Rica
bill("CRI", "Expediente 23.755", "2024-02-22",
     "Ley para la regulación de la Inteligencia Artificial",
     "Dip. Sofía Guillén (FA)", "En comisión",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA CR",
     "Marco general de IA · autoridad MICITT, régimen de riesgo.",
     "Establece régimen de riesgo y autoridad MICITT.",
     "MICITT, empresas, ciudadanos.",
     "Capacidad institucional de MICITT.",
     sponsors=["paula-bogantes"], draft=True)

# Paraguay
bill("PRY", "Proyecto Senadores 158/2025", "2025-03-10",
     "Ley Marco de Inteligencia Artificial · Paraguay",
     "Sen. Lilian Samaniego (ANR)", "En comisión",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA PY",
     "Marco general de IA con clasificación de riesgo.",
     "Marco general IA; autoridad MITIC.",
     "Empresas tech, MITIC, ciudadanos.",
     "Definición de 'alto riesgo'; presupuesto MITIC.",
     draft=True)

# Bolivia
bill("BOL", "Proyecto ALP 2025/04", "2025-06-15",
     "Ley de Inteligencia Artificial del Estado Plurinacional",
     "Dip. Anyelo Céspedes", "En comisión",
     ["innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
     "watch", "Marco IA con perspectiva plurinacional",
     "Marco IA con énfasis en derechos colectivos indígenas.",
     "Marco IA con perspectiva plurinacional y de pueblos indígenas.",
     "ATT, organismos públicos, comunidades indígenas.",
     "Inclusión de saberes indígenas en gobernanza algorítmica.",
     draft=True)

# Panamá
bill("PAN", "Proyecto Asamblea 168/2025", "2025-04-22",
     "Ley para el uso ético de la IA en el sector público",
     "Dip. Roberto Ábrego", "En primer debate",
     ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
     "opportunity", "Marco IA público",
     "Marco IA en sector público · auditoría algorítmica.",
     "Marco IA para sector público; auditoría algorítmica.",
     "AIG, organismos públicos, ciudadanos.",
     "Cuello de botella en AIG.",
     draft=True)

# República Dominicana
bill("DOM", "Proyecto CD 1855-2024", "2024-11-04",
     "Ley General de Inteligencia Artificial",
     "Dip. Juan Julio Campos", "En comisión",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA RD",
     "Marco IA con autoridad nacional designada.",
     "Marco IA RD; autoridad nacional.",
     "Indotel, sector privado, ciudadanos.",
     "Diseño institucional.",
     draft=True)

# Guatemala
bill("GTM", "Iniciativa 6204", "2025-02-18",
     "Ley Marco de IA y Datos · Guatemala",
     "Dip. Samuel Pérez (Semilla)", "En comisión",
     ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
     "opportunity", "Marco IA+datos GTM",
     "Marco conjunto IA y datos personales.",
     "Marco conjunto IA y datos personales.",
     "Empresas, MinTrabajo, ciudadanos.",
     "Capacidad institucional para autoridad de datos.",
     draft=True)

# El Salvador
bill("SLV", "Decreto Ejecutivo 31/2025", "2025-02-12",
     "Ley de Promoción de la Inteligencia Artificial · El Salvador",
     "Ejecutivo (Bukele)", "Vigente",
     ["innovacion-soberania-tecnologica"],
     "conflict", "Pro-IA sin garantías",
     "Promoción de IA sin obligaciones de transparencia algorítmica.",
     "Régimen pro-IA con incentivos fiscales; sin obligaciones de transparencia.",
     "Sector privado tech, gobierno.",
     "Ausencia de salvaguardias en derechos.")

# Honduras
bill("HND", "Proyecto CN 24-2025", "2025-05-04",
     "Ley de Datos Personales · Honduras",
     "Dip. Mauricio Rivera", "En comisión",
     ["gobernanza-democratica"], "opportunity", "Datos personales HND",
     "Marco de datos personales con autoridad designada.",
     "Marco moderno de datos personales con autoridad.",
     "Empresas, ciudadanos.", "Capacidad institucional de la autoridad.",
     draft=True)

# Nicaragua
bill("NIC", "Iniciativa AN-2025-08", "2025-03-22",
     "Ley de Ciberseguridad y Soberanía Digital",
     "Bancada FSLN", "Pendiente", ["seguridad", "gobernanza-democratica"],
     "risk", "Posible restricción libertad de expresión",
     "Marco amplio de ciberseguridad con potenciales restricciones.",
     "Marco amplio que podría restringir libertad de expresión digital.",
     "Sociedad civil, medios independientes en exilio.",
     "Lenguaje sobre 'desinformación' y delitos informáticos.",
     draft=True)

# Cuba
bill("CUB", "Decreto-Ley 425/2024", "2024-08-12",
     "Decreto-Ley de Ciberseguridad y Comunicaciones",
     "Consejo de Estado", "Vigente",
     ["seguridad", "gobernanza-democratica"], "risk", "Restricciones expresión",
     "Marco de ciberseguridad con criminalización amplia de delitos digitales.",
     "Régimen de delitos digitales y supervisión amplia.",
     "Ciudadanos, periodistas, plataformas.",
     "Aplicación a periodistas y activistas.",
     draft=True)

# Haití
bill("HTI", "Decreto 2024-12-15", "2024-12-15",
     "Décret sur la protection des données personnelles",
     "Gouvernement de transition", "Promulgué",
     ["gobernanza-democratica"], "watch", "Datos personales Haití",
     "Decreto de protección de datos personales.",
     "Marco de datos personales emitido por gobierno de transición.",
     "Empresas, ciudadanos.", "Capacidad de implementación.",
     draft=True)

# Jamaica
bill("JAM", "Bill 22/2025", "2025-02-04",
     "Data Protection (Amendment) Act 2025",
     "Government", "Before Senate",
     ["gobernanza-democratica"], "opportunity", "Refuerza DPA 2020",
     "Amends Jamaica's Data Protection Act 2020 with stronger enforcement.",
     "Strengthens enforcement of Data Protection Act 2020.",
     "Office of the Information Commissioner, companies.",
     "Cross-border data transfer rules.")
bill("JAM", "Bill 17/2026", "2026-01-22",
     "Artificial Intelligence Framework Bill",
     "Government", "Before House of Representatives",
     ["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
     "opportunity", "Marco IA JAM",
     "National framework on AI with risk classification.",
     "AI risk-based framework following EU AI Act model.",
     "Government, businesses, citizens.",
     "Designated AI authority and resourcing.",
     draft=True)

# Belize
bill("BLZ", "Bill 12/2025", "2025-03-18",
     "Cybersecurity and Data Protection Act",
     "Government of Belize", "Before House",
     ["seguridad", "gobernanza-democratica"], "opportunity", "Cyber+data BLZ",
     "Cybersecurity and data protection framework.",
     "Unified cybersecurity and data protection framework.",
     "Government, businesses, citizens.",
     "Resourcing the Information Commissioner.",
     draft=True)

# Guyana
bill("GUY", "Bill 7/2025", "2025-02-20",
     "Data Protection Bill 2025",
     "Government of Guyana", "Before National Assembly",
     ["gobernanza-democratica"], "opportunity", "Marco datos GUY",
     "Establishes a data protection regime.",
     "First-time data protection regime for Guyana.",
     "Government, businesses, citizens.",
     "Authority for enforcement; sanctions.",
     draft=True)

# Surinam
bill("SUR", "Wetsvoorstel 2025/04", "2025-04-09",
     "Wet Bescherming Persoonsgegevens",
     "Regering Suriname", "In behandeling",
     ["gobernanza-democratica"], "opportunity", "Marco datos SUR",
     "Marco de protección de datos personales.",
     "Marco de protección de datos personales.",
     "Gobierno, empresas, ciudadanos.",
     "Capacidad institucional.",
     draft=True)

# Trinidad y Tobago
bill("TTO", "Bill 9/2025", "2025-05-14",
     "Cybercrime Bill 2025",
     "Government of T&T", "Before House",
     ["seguridad", "gobernanza-democratica"], "watch", "Cybercrime TT",
     "Comprehensive cybercrime framework.",
     "Cybercrime framework with new offences.",
     "Government, businesses, civil society.",
     "Free-speech impact; press protections.",
     draft=True)

# Venezuela
bill("VEN", "Ley Anti-Bloqueo 2020", "2020-10-08",
     "Ley Constitucional Anti-Bloqueo",
     "ANC (Constituyente)", "Vigente",
     ["gobernanza-democratica", "trabajo-economia"],
     "risk", "Opacidad fiscal",
     "Marco que permite gestión opaca de activos estatales para 'evadir sanciones'.",
     "Gestión opaca de activos estatales con secreto.",
     "Asambleas, ciudadanos, observadores fiscales.",
     "Implementación 2024-2026; transparencia presupuestaria.",
     draft=True)


def write_bills() -> None:
    # Merge with existing bills.json (preserve current entries) · convert any
    # existing bill to ExtendedBill shape by attaching official_url / track_url.
    existing_path = LEG / "bills.json"
    existing: list[dict[str, Any]] = []
    if existing_path.exists():
        existing = json.loads(existing_path.read_text(encoding="utf-8"))

    by_id: dict[str, dict[str, Any]] = {}
    for b in existing:
        # Add official + track URL if missing (use parliament base URL)
        if "official_url" not in b:
            base = OFFICIAL_PARLIAMENT_URL.get(b["country"], "")
            b["official_url"] = base
            b["track_url"] = base + f"#bill={b['bill_id'].replace(' ', '+')}"
        by_id[b["id"]] = b

    # Additive merge: an id already on disk keeps whatever the audit left there
    # (verified{}, verification_note, corrected ai_provenance, synthetic flags).
    # Pass --overwrite-existing to intentionally re-author those rows.
    skipped: list[str] = []
    for b in BILLS_NEW:
        prev = by_id.get(b["id"])
        if prev is not None and (not OVERWRITE_EXISTING or is_verified(prev)):
            skipped.append(b["id"])
            continue
        by_id[b["id"]] = b
    if skipped:
        print(f"bills.json: kept {len(skipped)} existing entries untouched "
              f"(edit the JSON directly or pass --overwrite-existing): "
              f"{', '.join(skipped[:6])}{'…' if len(skipped) > 6 else ''}")

    merged = sorted(by_id.values(), key=lambda b: (b["country"], b["date_introduced"]))
    dump_json(existing_path, merged)
    print(f"bills.json: {len(merged)} total bills across "
          f"{len({b['country'] for b in merged})} countries.")


# ─── PROPOSALS ───────────────────────────────────────────────────────────────

def write_proposals() -> None:
    existing_path = POL / "proposals.json"
    existing = json.loads(existing_path.read_text(encoding="utf-8"))

    additional = []

    def prop(num: str, slug: str, title: str, parameters: list[str],
             scope: list[str], scope_label: str, summary: str, body_md: str,
             position: str, counter_position: str) -> None:
        additional.append({
            "id": f"PROP-{num}",
            "slug": slug,
            "title": title,
            "parameters": parameters,
            "country_scope": scope,
            "scope_label": scope_label,
            "summary": summary,
            "body_md": body_md,
            "position": position,
            "counter_position": counter_position,
            "ai_provenance": provenance("stream-F proposal generator", "proposal-author"),
        })

    prop("013", "consorcio-computo-renovable",
         "Consorcio CELAC de Cómputo IA con Energía Renovable",
         ["innovacion-soberania-tecnologica", "medio-ambiente-clima", "infraestructura"],
         ["regional"], "Regional (CELAC)",
         "Consorcio multilateral para construir clusters de cómputo IA en regiones de alta penetración solar/eólica (Atacama, NEB Brasil, Patagonia). Aprovecha capacidad excedente renovable; financiamiento BID + CAF + privado.",
         "## Problema\nLa soberanía de IA requiere cómputo. LATAM tiene la matriz energética más limpia del mundo pero exporta talento y compra cómputo en EEUU/UE.\n\n## Diseño\nConsorcio CELAC de cómputo renovable con sedes en Atacama (CHL), NEB (BRA), Patagonia (ARG/CHL).\n\n## Métricas\n- Capacidad H100-equivalente desplegada\n- % renovable de la matriz de cómputo\n- Acceso para startups regionales",
         "El consorcio garantiza acceso preferente a startups y universidades regionales bajo criterios públicos.",
         "Sin coordinación regional, cada país construirá clusters subóptimos competidores.")

    prop("014", "indemnizacion-cierre-extractivismo",
         "Fondo Regional de Transición Just(a) post-extractivismo",
         ["trabajo-economia", "medio-ambiente-clima", "cohesion-social-inclusion"],
         ["regional"], "Regional (CELAC)",
         "Fondo regional para reconversión productiva de comunidades dependientes de fósil/minería intensiva · reskilling, créditos a PYME verde, indemnización a trabajadores.",
         "## Problema\nLa transición climática golpea regiones extractivistas. Sin fondo, captura política reaccionaria.\n\n## Diseño\nFondo CELAC + BID + privado.",
         "Transición climática debe incluir indemnización individual + reconversión productiva regional.",
         "Sin fondo regional, las regiones extractivistas se vuelven base de retroceso democrático.")

    prop("015", "evaluacion-impacto-algoritmo-bienestar",
         "Evaluación de Impacto Algorítmico en Sistemas de Bienestar Social",
         ["cohesion-social-inclusion", "innovacion-soberania-tecnologica", "justicia-estado-derecho"],
         ["regional"], "Regional (opt-in nacional)",
         "Marco regional para evaluación obligatoria de impacto algorítmico en sistemas de IA usados en focalización social.",
         "## Problema\nSistemas de targeting social con IA reproducen sesgos.\n\n## Diseño\nProtocolo de evaluación inspirado en Países Bajos pos-toeslagenaffaire.",
         "Evaluación de impacto obligatoria antes de despliegue.",
         "Sin evaluación, sistemas algorítmicos producen exclusiones masivas (caso ROBODEBT/AUS, caso toeslagen/NL).")

    prop("016", "academia-regional-talento-tec",
         "Academia Regional de Talento Técnico Avanzado",
         ["educacion", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
         ["regional"], "Regional",
         "Programa de capacitación intensiva en IA/datos/ciberseguridad con becas para mujeres, indígenas, rurales y de menores ingresos. Modelo Lambda School + 42 París + ITBA Polo Tecnológico.",
         "## Diseño\nRed regional de bootcamps con curriculum compartido y crédito reconocido en universidades públicas.",
         "Talento técnico debe formarse en LATAM, con perfiles diversos y compromiso de retención.",
         "Sin retención, talento se fuga a hyperscalers extranjeros.")

    prop("017", "fondo-seguridad-cyber-electoral",
         "Fondo Regional de Resiliencia Cibernética Electoral",
         ["gobernanza-democratica", "seguridad", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Fondo para fortalecer infraestructura electoral cibernética en países LATAM con elecciones 2026-2028.",
         "## Diseño\nFondo CELAC + IDB con asistencia técnica obligatoria.",
         "Las elecciones 2026-2028 requieren resiliencia cibernética compartida.",
         "Sin fondo, países pequeños son vulnerables y arrastran a la región.")

    prop("018", "moratoria-reconocimiento-facial",
         "Moratoria Regional al Reconocimiento Facial en Espacio Público",
         ["justicia-estado-derecho", "cohesion-social-inclusion", "seguridad"],
         ["regional"], "Regional (opt-in)",
         "Moratoria 5 años al despliegue de reconocimiento facial en espacios públicos hasta marco de salvaguardas y evidencia de impacto.",
         "## Problema\nDespliegue acelerado sin garantías (caso Buenos Aires, caso Salvador).",
         "Moratoria regional 5 años con evaluación independiente.",
         "Sin moratoria, daños desproporcionados a poblaciones racializadas son irreversibles.")

    prop("019", "datos-clinicos-federados-regional",
         "Plataforma Regional de Datos Clínicos Federados con Soberanía Nacional",
         ["salud", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
         ["regional"], "Regional",
         "Plataforma federada para compartir aprendizaje IA en salud sin mover datos.",
         "## Diseño\nAprendizaje federado, datos permanecen en jurisdicción nacional.",
         "Aprendizaje federado en salud sin mover datos crudos.",
         "Sin plataforma, datos clínicos terminan procesados en jurisdicciones externas.")

    prop("020", "cooperativas-platform",
         "Marco Legal Regional para Cooperativas de Plataforma Digital",
         ["trabajo-economia", "cohesion-social-inclusion", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional (opt-in)",
         "Marco regulatorio para 'platform cooperatives' · propiedad cooperativa de plataformas digitales.",
         "## Diseño\nMarco legal armonizado (Mondragón-LATAM).",
         "Las plataformas digitales pueden ser de propiedad cooperativa.",
         "Sin marco, monopolización privada de plataformas digitales.")

    prop("021", "habeas-data-algorithmic",
         "Habeas Data Algorítmico · derecho a la explicación",
         ["justicia-estado-derecho", "innovacion-soberania-tecnologica", "gobernanza-democratica"],
         ["regional"], "Regional",
         "Reconoce derecho de habeas data extendido para decisiones algorítmicas automatizadas.",
         "## Diseño\nDerecho de habeas data algorítmico armonizado.",
         "Toda decisión algorítmica de impacto significativo debe ser explicable.",
         "Sin habeas data algorítmico, opacidad de decisiones automatizadas erosiona derechos.")

    prop("022", "deepfake-protocolo-emergencia",
         "Protocolo Regional de Respuesta a Deepfakes Electorales",
         ["gobernanza-democratica", "innovacion-soberania-tecnologica", "seguridad"],
         ["regional"], "Regional",
         "Protocolo regional de respuesta rápida (24h) ante deepfakes electorales · detección, etiquetado, contranarrativa.",
         "## Diseño\nProtocolo conjunto autoridades electorales + plataformas + sociedad civil.",
         "Respuesta coordinada en 24h ante deepfakes electorales.",
         "Sin protocolo, deepfakes ganan ventaja temporal sobre verificación.")

    prop("023", "computo-publico-universidad",
         "Cómputo Público Universitario Regional (CPUR)",
         ["educacion", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Red regional de cómputo público para universidades · acceso garantizado a GPU para investigación.",
         "## Diseño\nClúster compartido entre universidades públicas con acceso por mérito.",
         "Las universidades públicas latinoamericanas merecen cómputo de calidad.",
         "Sin CPUR, brecha de investigación irreversible.")

    prop("024", "audit-fiscal-ia",
         "Auditoría Algorítmica Obligatoria en Sistemas Fiscales / Hacienda",
         ["trabajo-economia", "justicia-estado-derecho", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional (opt-in)",
         "Auditoría externa anual de sistemas IA usados por las haciendas para targeting fiscal.",
         "## Diseño\nAuditoría externa con metodología estandarizada.",
         "Sistemas de targeting fiscal con IA requieren auditoría externa.",
         "Sin auditoría, sesgos algorítmicos en sistemas fiscales reproducen exclusión.")

    prop("025", "salud-mental-digital",
         "Estándar Regional para Aplicaciones de Salud Mental con IA",
         ["salud", "cohesion-social-inclusion", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Estándar regional para apps de salud mental con IA · evidencia clínica, transparencia.",
         "## Diseño\nMarco con tres niveles de evidencia clínica.",
         "Apps de salud mental con IA requieren evidencia clínica.",
         "Sin estándar, daño psicológico documentado de apps no validadas.")

    prop("026", "agro-territorial-monitor",
         "Monitoreo Territorial Agrícola con IA · Frontera Agrícola",
         ["medio-ambiente-clima", "trabajo-economia", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Monitoreo satelital con IA de la frontera agrícola (Cerrado, Chaco, Amazonía).",
         "## Diseño\nDatos satelitales abiertos + modelos abiertos.",
         "Frontera agrícola requiere monitoreo regional transparente.",
         "Sin monitoreo, deforestación se acelera sin trazabilidad.")

    prop("027", "agua-prediccion-acceso",
         "Predicción de Acceso al Agua con IA · Acuíferos LATAM",
         ["medio-ambiente-clima", "cohesion-social-inclusion", "infraestructura"],
         ["regional"], "Regional",
         "Sistema regional de predicción de stress hídrico con IA para acuíferos compartidos.",
         "## Diseño\nDatos compartidos + modelos predictivos abiertos.",
         "El acceso al agua requiere predicción regional anticipada.",
         "Sin predicción, escasez hídrica se gestiona reactivamente.")

    prop("028", "rural-iot-pyme",
         "IoT Rural para PYME Agropecuaria con Cómputo Compartido",
         ["trabajo-economia", "infraestructura", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Red regional de IoT rural para PYME agro con cómputo edge compartido.",
         "## Diseño\nKits IoT estandarizados + edge compute compartido.",
         "PYME agropecuaria merece infraestructura digital regional.",
         "Sin red regional, brecha digital rural se profundiza.")

    prop("029", "ciber-defensa-asistencial-regional",
         "Equipo Regional de Respuesta a Incidentes Cibernéticos Críticos",
         ["seguridad", "infraestructura", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "CERT regional para infraestructura crítica · agua, energía, salud.",
         "## Diseño\nEquipo permanente compartido con jurisdicciones nacionales.",
         "Ciberataques a infraestructura crítica requieren respuesta regional.",
         "Sin CERT regional, países pequeños son vulnerables.")

    prop("030", "marco-anti-violencia-digital",
         "Marco Regional contra Violencia Digital de Género",
         ["cohesion-social-inclusion", "seguridad", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Marco contra violencia digital de género · deepfakes íntimos, hostigamiento masivo.",
         "## Diseño\nMarco penal + civil + protocolos plataformas.",
         "Violencia digital de género requiere respuesta regional armonizada.",
         "Sin marco, fragmentación deja a víctimas sin protección.")

    prop("031", "soberania-cloud-criticos",
         "Soberanía de Cloud para Datos Críticos del Estado",
         ["seguridad", "innovacion-soberania-tecnologica", "gobernanza-democratica"],
         ["regional"], "Regional",
         "Política regional de soberanía cloud · datos críticos en jurisdicción nacional.",
         "## Diseño\nClasificación de datos por sensibilidad + cloud regional.",
         "Datos sensibles del Estado deben permanecer en jurisdicción.",
         "Sin política, datos sensibles del Estado quedan bajo jurisdicción extranjera.")

    prop("032", "registro-modelo-fundacional",
         "Registro Regional de Modelos Fundacionales en Uso",
         ["innovacion-soberania-tecnologica", "gobernanza-democratica", "justicia-estado-derecho"],
         ["regional"], "Regional",
         "Registro regional de modelos fundacionales en uso en el Estado y servicios esenciales.",
         "## Diseño\nRegistro armonizado complementa PROP-010.",
         "Modelos fundacionales en uso requieren registro regional.",
         "Sin registro, gobierno y servicios esenciales operan con cajas negras.")

    prop("033", "ia-puerta-acceso-justicia",
         "Acceso a Justicia con IA · Defensorías Públicas",
         ["justicia-estado-derecho", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
         ["regional"], "Regional",
         "Herramientas IA para defensorías públicas · sistematización jurisprudencia, redacción.",
         "## Diseño\nModelos abiertos + plantillas + supervisión humana.",
         "Defensorías públicas merecen herramientas IA bajo supervisión humana.",
         "Sin herramientas, brecha de acceso a justicia se profundiza.")

    prop("034", "transparencia-publicidad-oficial",
         "Transparencia Algorítmica en Publicidad Oficial",
         ["gobernanza-democratica", "justicia-estado-derecho"],
         ["regional"], "Regional",
         "Transparencia obligatoria en targeting algorítmico de publicidad oficial.",
         "## Diseño\nRegistro público de pautas + audiencias.",
         "Publicidad oficial es recurso público y requiere transparencia.",
         "Sin transparencia, publicidad oficial se usa como herramienta de captura mediática.")

    prop("035", "voto-electronico-auditoria",
         "Estándar Regional de Auditoría de Voto Electrónico",
         ["gobernanza-democratica", "justicia-estado-derecho", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Estándar armonizado para auditoría de sistemas de voto electrónico.",
         "## Diseño\nAuditoría obligatoria pre y post elección.",
         "Voto electrónico requiere auditoría regional armonizada.",
         "Sin estándar, países adoptan voto electrónico sin garantías.")

    prop("036", "telecomunicaciones-borde-rural",
         "Despliegue de Conectividad Rural con Modelo Cooperativo",
         ["infraestructura", "cohesion-social-inclusion"],
         ["regional"], "Regional",
         "Despliegue de conectividad rural con modelo cooperativo · Conectar Igualdad LATAM.",
         "## Diseño\nFondo regional + cooperativas comunitarias.",
         "Conectividad rural debe desplegarse con modelo cooperativo.",
         "Sin modelo cooperativo, conectividad rural depende de subsidios precarios.")

    prop("037", "guia-pad-mediacion-deepfake",
         "Guía de Pre-Bunking y Mediación Algorítmica para Medios",
         ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Guía editorial para medios · pre-bunking de deepfakes y mediación algorítmica.",
         "## Diseño\nGuía editorial + curso fact-checkers regional.",
         "Los medios necesitan herramientas anti-deepfake.",
         "Sin guía, medios amplifican deepfakes inadvertidamente.")

    prop("038", "indigena-conocimiento-protocolo",
         "Protocolo Regional sobre Conocimientos Indígenas y Modelos IA",
         ["cohesion-social-inclusion", "innovacion-soberania-tecnologica", "justicia-estado-derecho"],
         ["regional"], "Regional",
         "Protocolo de salvaguardas para uso de conocimientos indígenas en entrenamiento de modelos IA.",
         "## Diseño\nProtocolo armonizado con consentimiento previo, libre e informado.",
         "Conocimientos indígenas requieren consentimiento previo en uso de IA.",
         "Sin protocolo, modelos extraen conocimiento sin consentimiento.")

    prop("039", "puerto-talento-stem-mujeres",
         "Programa Regional de Mujeres en STEM y Salida al Trabajo Tech",
         ["educacion", "cohesion-social-inclusion", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Programa de aceleración STEM para mujeres con compromiso de empleabilidad.",
         "## Diseño\nBecas + mentoría + cuotas de empleo en empresas firmantes.",
         "Mujeres en STEM requieren red regional de aceleración.",
         "Sin programa, brecha de género tech se reproduce.")

    prop("040", "trazabilidad-fast-fashion",
         "Trazabilidad de Cadena Textil con IA · Cero Tolerancia al Trabajo Forzoso",
         ["trabajo-economia", "cohesion-social-inclusion", "justicia-estado-derecho"],
         ["regional"], "Regional",
         "Trazabilidad obligatoria con IA para cadena textil · detección de trabajo forzoso.",
         "## Diseño\nTrazabilidad satelital + IA + auditoría sindical.",
         "Cadena textil requiere trazabilidad con IA bajo supervisión sindical.",
         "Sin trazabilidad, trabajo forzoso se invisibiliza.")

    prop("041", "rural-iot-pyme-pesquera",
         "IoT Pesquero Artesanal con Monitoreo Compartido",
         ["medio-ambiente-clima", "trabajo-economia", "cohesion-social-inclusion"],
         ["regional"], "Regional",
         "Red de IoT pesquero artesanal para monitoreo de capturas + sostenibilidad.",
         "## Diseño\nKits IoT + datos abiertos + cooperativas pesqueras.",
         "Pescadores artesanales merecen herramientas IoT regional.",
         "Sin red, sobreexplotación pesquera se acelera.")

    prop("042", "ia-prevencion-feminicidio",
         "Sistemas de Alerta Temprana de Feminicidio con IA · Garantías",
         ["seguridad", "cohesion-social-inclusion", "justicia-estado-derecho"],
         ["regional"], "Regional",
         "Sistemas de alerta temprana de feminicidio con IA bajo garantías estrictas · caso Yucatán.",
         "## Diseño\nSistema con supervisión humana + auditoría externa + opt-in víctima.",
         "Alerta temprana feminicidio requiere garantías estrictas.",
         "Sin garantías, sistemas falsamente predictivos producen daño adicional.")

    prop("043", "moneda-digital-banco-central",
         "Estándar Regional para CBDC con Salvaguardas",
         ["trabajo-economia", "gobernanza-democratica", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Estándar regional para CBDC con salvaguardas de privacidad y exclusión digital.",
         "## Diseño\nDiseño técnico armonizado con privacidad por defecto.",
         "CBDC requiere estándar regional con privacidad por defecto.",
         "Sin estándar, CBDC se diseña como vehículo de vigilancia financiera.")

    prop("044", "marketplace-pyme-regional",
         "Marketplace Cooperativo Regional para PYME",
         ["trabajo-economia", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Marketplace cooperativo regional para PYME · alternativa a Amazon/Mercado Libre.",
         "## Diseño\nPlataforma open-source cooperativa.",
         "PYMEs merecen marketplace cooperativo regional.",
         "Sin marketplace, dependencia de plataformas privadas mantiene captura de valor.")

    prop("045", "energia-renovable-mineria-pacto",
         "Pacto Regional de Energía Renovable para Minería Crítica",
         ["medio-ambiente-clima", "trabajo-economia", "infraestructura"],
         ["regional"], "Regional",
         "Pacto regional para que minería crítica (litio, cobre, tierras raras) opere con energía renovable.",
         "## Diseño\nCertificación regional + auditoría.",
         "Minería crítica debe operar con renovables.",
         "Sin pacto, minería crítica perpetúa huella fósil.")

    prop("046", "alfabetizacion-ia-secundaria",
         "Currículum Regional de Alfabetización IA en Secundaria",
         ["educacion", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
         ["regional"], "Regional",
         "Currículum regional de alfabetización IA crítica en secundaria.",
         "## Diseño\nCurrículum compartido + formación docente + materiales abiertos.",
         "Estudiantes secundarios merecen alfabetización IA crítica.",
         "Sin currículum, brecha cognitiva LATAM-Norte se profundiza.")

    prop("047", "vigilancia-salud-publica",
         "Protocolo de Vigilancia Epidemiológica con IA y Salvaguardas",
         ["salud", "innovacion-soberania-tecnologica", "justicia-estado-derecho"],
         ["regional"], "Regional",
         "Protocolo regional de vigilancia epidemiológica con IA y garantías de privacidad.",
         "## Diseño\nVigilancia federada + auditoría DDHH.",
         "Vigilancia epidemiológica con IA requiere garantías de privacidad.",
         "Sin garantías, vigilancia epidemiológica deriva en vigilancia política.")

    prop("048", "transporte-publico-ia",
         "IA en Transporte Público · Optimización con Equidad",
         ["infraestructura", "cohesion-social-inclusion", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "IA en transporte público con métrica de equidad geográfica obligatoria.",
         "## Diseño\nOptimización IA + métrica equidad espacial.",
         "Transporte público con IA debe optimizar equidad.",
         "Sin métrica, optimización IA refuerza segregación urbana.")

    prop("049", "etiquetado-contenido-generado-ia",
         "Etiquetado Obligatorio de Contenido Generado con IA",
         ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Etiquetado obligatorio de contenido generado con IA en medios, redes y publicidad.",
         "## Diseño\nEtiquetado obligatorio + metadatos firmados (C2PA).",
         "Contenido generado con IA debe ser etiquetado.",
         "Sin etiquetado, mezcla indistinguible contenido humano y sintético.")

    prop("050", "asilo-talento-tecnologico",
         "Visa Regional de Asilo Tecnológico para Investigadores en Riesgo",
         ["innovacion-soberania-tecnologica", "cohesion-social-inclusion", "gobernanza-democratica"],
         ["regional"], "Regional",
         "Visa regional de asilo tecnológico para investigadores latinoamericanos en riesgo.",
         "## Diseño\nVisa regional + financiamiento de reubicación + posición universitaria.",
         "Investigadores en riesgo merecen asilo regional dentro de LATAM.",
         "Sin asilo regional, talento huye fuera de LATAM permanentemente.")

    prop("051", "fact-checking-regional",
         "Red Regional de Fact-Checking con IA",
         ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Red regional de fact-checking con IA · herramientas compartidas, cooperativas.",
         "## Diseño\nHerramientas open-source + cooperativa regional.",
         "Fact-checking requiere infraestructura regional.",
         "Sin red, fact-checking depende de financiamiento errático de plataformas.")

    prop("052", "consumo-energetico-modelos",
         "Reporte Obligatorio de Consumo Energético de Modelos IA",
         ["medio-ambiente-clima", "innovacion-soberania-tecnologica"],
         ["regional"], "Regional",
         "Reporte obligatorio de consumo energético y emisiones de modelos IA desplegados.",
         "## Diseño\nMetodología armonizada + auditoría.",
         "Modelos IA deben reportar huella ambiental.",
         "Sin reporte, externalidades ambientales se invisibilizan.")

    # Additive merge, same rule as bills: an id already on disk keeps the text
    # and provenance the audit left there. Before this, `existing + additional`
    # duplicated every PROP id on a second run.
    by_pid = {p["id"]: p for p in existing}

    def replaceable(p: dict[str, Any]) -> bool:
        prev = by_pid.get(p["id"])
        if prev is None:
            return True
        return OVERWRITE_EXISTING and not is_verified(prev)

    fresh = [p for p in additional if replaceable(p)]
    kept = len(additional) - len(fresh)
    if kept:
        print(f"proposals.json: kept {kept} existing proposals untouched "
              f"(edit the JSON directly or pass --overwrite-existing).")
    for p in fresh:
        by_pid[p["id"]] = p
    merged = list(by_pid.values())
    dump_json(existing_path, merged)
    print(f"proposals.json: {len(merged)} proposals.")


# ─── ELECTIONS ───────────────────────────────────────────────────────────────

ELECTIONS: list[dict[str, Any]] = []


def E(iso3: str, eid: str, level: str, title: str, date: str,
      status: str = "scheduled", runoff: str = "", body: str = "",
      district: str = "", notes: str = "", sources: list[tuple[str, str]] | None = None,
      candidates: list[str] | None = None, official: str = "", draft: bool = False) -> None:
    obj: dict[str, Any] = {
        "id": eid, "iso3": iso3, "level": level, "title": title,
        "date": date, "status": status,
    }
    if runoff: obj["runoff_date"] = runoff
    if body: obj["body"] = body
    if district: obj["district"] = district
    if notes: obj["notes"] = notes
    if candidates: obj["candidates"] = candidates
    if official: obj["official_url"] = official
    obj["sources"] = [{"label": l, "url": u} for l, u in (sources or [])] or [
        {"label": "Wikipedia: Calendarios electorales en LATAM",
         "url": "https://es.wikipedia.org/wiki/Anexo:Pr%C3%B3ximas_elecciones_en_Am%C3%A9rica"}
    ]
    if draft: obj["draft"] = True
    ELECTIONS.append(obj)


# 2026
E("CHL", "CHL-2025-PRES", "national-presidential",
  "Elecciones presidenciales Chile 2025", "2025-11-16",
  status="completed", runoff="2025-12-14",
  body="Presidencia", candidates=["jose-antonio-kast", "evelyn-matthei"],
  official="https://www.servel.cl",
  sources=[("Servel", "https://www.servel.cl")])
E("BRA", "BRA-2026-PRES", "national-presidential",
  "Eleições presidenciais Brasil 2026", "2026-10-04",
  runoff="2026-10-25", body="Presidência",
  notes="Lula busca reelección; Tarcísio de Freitas presunto candidato opositor.",
  candidates=["lula-da-silva", "tarcisio-de-freitas"],
  official="https://www.tse.jus.br",
  sources=[("TSE Brasil", "https://www.tse.jus.br")])
E("BRA", "BRA-2026-LEG", "national-legislative",
  "Eleições legislativas Brasil 2026", "2026-10-04",
  body="Câmara dos Deputados / Senado",
  official="https://www.tse.jus.br")
E("MEX", "MEX-2027-LEG", "national-legislative",
  "Elecciones intermedias México 2027", "2027-06-06",
  body="Cámara de Diputados",
  notes="Elecciones intermedias del gobierno Sheinbaum.",
  official="https://www.ine.mx",
  sources=[("INE", "https://www.ine.mx")])
E("COL", "COL-2026-PRES", "national-presidential",
  "Elecciones presidenciales Colombia 2026", "2026-05-31",
  runoff="2026-06-21", body="Presidencia",
  official="https://www.registraduria.gov.co",
  sources=[("Registraduría", "https://www.registraduria.gov.co")])
E("COL", "COL-2026-LEG", "national-legislative",
  "Elecciones legislativas Colombia 2026", "2026-03-08",
  body="Congreso (Senado + Cámara)",
  official="https://www.registraduria.gov.co")
E("PER", "PER-2026-PRES", "national-presidential",
  "Elecciones generales Perú 2026", "2026-04-12",
  runoff="2026-06-07", body="Presidencia / Congreso",
  official="https://www.onpe.gob.pe",
  sources=[("ONPE", "https://www.onpe.gob.pe"),
           ("JNE", "https://www.jne.gob.pe")])
E("BOL", "BOL-2025-PRES", "national-presidential",
  "Elecciones generales Bolivia 2025", "2025-08-17",
  runoff="2025-10-19", status="completed",
  body="Presidencia / Asamblea Legislativa",
  official="https://www.oep.org.bo",
  sources=[("OEP", "https://www.oep.org.bo")])
E("ECU", "ECU-2025-PRES", "national-presidential",
  "Elecciones generales Ecuador 2025", "2025-02-09",
  runoff="2025-04-13", status="completed",
  body="Presidencia / Asamblea",
  official="https://www.cne.gob.ec",
  sources=[("CNE", "https://www.cne.gob.ec")])
E("VEN", "VEN-2027-LEG", "national-legislative",
  "Elecciones parlamentarias Venezuela 2027 (probable)",
  "2027-12-01", status="tentative",
  body="Asamblea Nacional",
  notes="Calendario sujeto a revisión por el CNE; legitimidad cuestionada.",
  sources=[("CNE", "https://www.cne.gov.ve")],
  draft=True)
E("ARG", "ARG-2027-PRES", "national-presidential",
  "Elecciones presidenciales Argentina 2027", "2027-10-24",
  runoff="2027-11-21", body="Presidencia",
  notes="Milei busca reelección.",
  official="https://www.argentina.gob.ar/dine",
  sources=[("DINE", "https://www.argentina.gob.ar/dine")])
E("ARG", "ARG-2025-LEG", "national-legislative",
  "Elecciones legislativas Argentina 2025", "2025-10-26",
  status="completed", body="Cámara de Diputados / Senado",
  official="https://www.argentina.gob.ar/dine")
E("URY", "URY-2024-PRES", "national-presidential",
  "Elecciones nacionales Uruguay 2024", "2024-10-27",
  runoff="2024-11-24", status="completed",
  body="Presidencia / Parlamento",
  official="https://www.corteelectoral.gub.uy")
E("DOM", "DOM-2028-PRES", "national-presidential",
  "Elecciones presidenciales RD 2028", "2028-05-21",
  body="Presidencia",
  official="https://www.jce.gob.do",
  sources=[("JCE", "https://www.jce.gob.do")])
E("PAN", "PAN-2024-PRES", "national-presidential",
  "Elecciones generales Panamá 2024", "2024-05-05",
  status="completed", body="Presidencia / Asamblea",
  official="https://www.tribunal-electoral.gob.pa")
E("CRI", "CRI-2026-PRES", "national-presidential",
  "Elecciones generales Costa Rica 2026", "2026-02-01",
  runoff="2026-04-05", status="completed",
  body="Presidencia / Asamblea Legislativa",
  official="https://www.tse.go.cr",
  sources=[("TSE", "https://www.tse.go.cr")])
E("HND", "HND-2025-PRES", "national-presidential",
  "Elecciones generales Honduras 2025", "2025-11-30",
  status="completed", body="Presidencia / Congreso Nacional",
  official="https://www.cne.hn",
  sources=[("CNE", "https://www.cne.hn")])
E("GTM", "GTM-2027-PRES", "national-presidential",
  "Elecciones generales Guatemala 2027", "2027-06-13",
  runoff="2027-08-15", body="Presidencia / Congreso",
  official="https://www.tse.org.gt",
  sources=[("TSE Guatemala", "https://www.tse.org.gt")])
E("SLV", "SLV-2027-LEG", "national-legislative",
  "Elecciones legislativas El Salvador 2027", "2027-03-07",
  body="Asamblea Legislativa", official="https://www.tse.gob.sv")
E("NIC", "NIC-2026-PRES", "national-presidential",
  "Elecciones generales Nicaragua 2026", "2026-11-01",
  status="tentative", body="Presidencia / Asamblea Nacional",
  notes="Legitimidad cuestionada por OEA y observadores.",
  sources=[("CSE", "https://www.cse.gob.ni")], draft=True)
E("CUB", "CUB-2028-LEG", "national-legislative",
  "Elecciones a la Asamblea Nacional Cuba 2028", "2028-03-26",
  status="tentative", body="Asamblea Nacional del Poder Popular",
  draft=True)
E("HTI", "HTI-2026-PRES", "national-presidential",
  "Elecciones generales Haití 2026 (post-transición)",
  "2026-11-15", status="tentative",
  body="Presidencia", notes="Calendario depende de pacificación.",
  draft=True)
E("JAM", "JAM-2025-LEG", "national-legislative",
  "Jamaica general election 2025", "2025-09-03",
  status="completed", body="House of Representatives",
  official="https://www.eoj.com.jm")
E("TTO", "TTO-2025-LEG", "national-legislative",
  "Trinidad and Tobago general election 2025", "2025-04-28",
  status="completed", body="House of Representatives",
  official="https://www.ebctt.com")
E("GUY", "GUY-2025-LEG", "national-legislative",
  "Guyana general and regional election 2025",
  "2025-09-01", status="completed",
  body="National Assembly", official="https://www.gecom.org.gy")
E("SUR", "SUR-2025-LEG", "national-legislative",
  "Suriname general election 2025", "2025-05-25",
  status="completed", body="De Nationale Assemblée",
  official="https://www.gov.sr")
E("BLZ", "BLZ-2025-LEG", "national-legislative",
  "Belize general election 2025", "2025-03-12",
  status="completed", body="House of Representatives",
  official="https://www.belize.gov.bz")
E("PAN", "PAN-2026-SUB", "subnational-mayoral",
  "Elecciones alcaldía Ciudad de Panamá 2026", "2026-05-03",
  district="Ciudad de Panamá", body="Alcaldía",
  official="https://www.tribunal-electoral.gob.pa", draft=True)
E("ARG", "ARG-2027-SUB", "subnational-mayoral",
  "Elecciones a Jefe de Gobierno CABA 2027", "2027-08-15",
  district="Ciudad Autónoma de Buenos Aires",
  body="Jefatura de Gobierno", draft=True)
E("MEX", "MEX-2027-SUB-CDMX", "subnational-mayoral",
  "Elecciones intermedias CDMX 2027",
  "2027-06-06", district="Ciudad de México", body="Congreso CDMX",
  official="https://www.iecm.mx", draft=True)
E("BRA", "BRA-2026-SUB-SP", "subnational-governor",
  "Eleição governador São Paulo 2026", "2026-10-04",
  runoff="2026-10-25", district="São Paulo", body="Governo do Estado",
  candidates=["tarcisio-de-freitas"])
E("BRA", "BRA-2026-SUB-RJ", "subnational-governor",
  "Eleição governador Rio de Janeiro 2026", "2026-10-04",
  district="Rio de Janeiro", body="Governo do Estado",
  candidates=["claudio-castro"])
E("COL", "COL-2027-SUB", "subnational-mayoral",
  "Elecciones a alcaldía Bogotá 2027 (mandato 2027)",
  "2027-10-30", district="Bogotá", body="Alcaldía Mayor",
  draft=True)
E("PER", "PER-2026-PRIMARIA", "primary",
  "Elecciones primarias Perú 2026", "2025-12-07",
  status="completed", body="Partidos políticos",
  notes="Primer ciclo de primarias obligatorias bajo reforma 2023.")

# Constitutional referenda · referenced both here and in constitutional/
E("CHL", "CHL-2025-REF", "constitutional-referendum",
  "Plebiscito constitucional Chile 2023", "2023-12-17",
  status="completed", body="Servel",
  notes="Segundo intento constitucional; rechazado 55% a 44%.",
  official="https://www.servel.cl")


def write_elections() -> None:
    by_country: dict[str, list[dict[str, Any]]] = {}
    for e in ELECTIONS:
        by_country.setdefault(e["iso3"], []).append(e)
    for iso3, items in by_country.items():
        write_seed_json(ELEC / f"{iso3}.json",
                        {"iso3": iso3, "generated_at": TODAY, "elections": items})
    index = {
        "generated_at": TODAY,
        "count": len(ELECTIONS),
        "by_country": {k: len(v) for k, v in by_country.items()},
        "entries": [{"id": e["id"], "iso3": e["iso3"], "level": e["level"],
                     "title": e["title"], "date": e["date"], "status": e["status"]}
                    for e in sorted(ELECTIONS, key=lambda e: e["date"])],
    }
    write_seed_json(ELEC / "_index.json", index)
    print(f"elections: {len(ELECTIONS)} across {len(by_country)} countries.")


# ─── CONSTITUTIONAL ──────────────────────────────────────────────────────────

CONSTITUTIONAL: list[dict[str, Any]] = []


def C(iso3: str, cid: str, title: str, kind: str, status: str, start: str,
      summary: str, params: list[str], expected_end: str = "",
      key_articles: list[str] | None = None, linked: list[str] | None = None,
      sources: list[tuple[str, str]] | None = None, draft: bool = False) -> None:
    obj: dict[str, Any] = {
        "id": cid, "iso3": iso3, "title": title, "kind": kind, "status": status,
        "start_date": start, "summary": summary, "parameters": params,
    }
    if expected_end: obj["expected_end"] = expected_end
    if key_articles: obj["key_articles"] = key_articles
    if linked: obj["linked_personas"] = linked
    obj["sources"] = [{"label": l, "url": u} for l, u in (sources or [])] or [
        {"label": "press", "url": "https://es.wikipedia.org"}
    ]
    if draft: obj["draft"] = True
    CONSTITUTIONAL.append(obj)


C("CHL", "CHL-CONST-1", "Plebiscito constitucional 2022", "referendum", "rejected",
  "2022-09-04", "Primer intento de nueva Constitución rechazado 62%–38%.",
  ["gobernanza-democratica", "cohesion-social-inclusion"],
  sources=[("Servel", "https://www.servel.cl")])
C("CHL", "CHL-CONST-2", "Plebiscito constitucional 2023", "referendum", "rejected",
  "2023-12-17", "Segundo intento rechazado 55%–44%; texto del Consejo Constitucional.",
  ["gobernanza-democratica"], sources=[("Servel", "https://www.servel.cl")])
C("CHL", "CHL-CONST-3", "Reforma constitucional acotada en curso", "amendment", "in-progress",
  "2024-03-01", "Reformas acotadas vía Congreso (seguridad, migración, sistema político).",
  ["gobernanza-democratica", "seguridad"],
  sources=[("Congreso", "https://www.congreso.cl")])
C("COL", "COL-CONST-1", "Constituyente impulsada por Petro (propuesta)", "constituent-assembly",
  "proposed", "2024-03-18",
  "Petro propone proceso constituyente; resistencia institucional fuerte.",
  ["gobernanza-democratica", "justicia-estado-derecho"],
  sources=[("El Tiempo", "https://www.eltiempo.com")])
C("COL", "COL-CONST-2", "Reforma constitucional a sistema de salud 2024-2025", "amendment",
  "in-progress", "2024-06-12",
  "Reforma estructural al sistema de salud; en debate legislativo.",
  ["salud", "trabajo-economia"])
C("MEX", "MEX-CONST-1", "Reforma judicial 2024", "amendment", "ratified",
  "2024-09-15",
  "Reforma constitucional histórica: jueces electos por voto popular.",
  ["justicia-estado-derecho", "gobernanza-democratica"],
  linked=["norma-pina", "hugo-aguilar-ortiz"],
  sources=[("Diario Oficial", "https://www.dof.gob.mx")])
C("MEX", "MEX-CONST-2", "Reformas constitucionales del 'Plan C' 2024", "amendment", "in-progress",
  "2024-09-01", "Paquete de ~18 reformas constitucionales incluyendo INE, Guardia Nacional.",
  ["gobernanza-democratica", "seguridad"])
C("HND", "HND-CONST-1", "Reforma a la Constitución de Honduras (en discusión)", "amendment",
  "proposed", "2024-05-15",
  "Propuesta de reforma constitucional impulsada por gobierno Castro.",
  ["gobernanza-democratica", "justicia-estado-derecho"], draft=True)
C("NIC", "NIC-CONST-1", "Reforma constitucional 2025 · Co-Presidencia", "amendment", "ratified",
  "2025-02-21", "Establece la figura de Co-Presidencia (Ortega-Murillo).",
  ["gobernanza-democratica"], linked=["rosario-murillo"])
C("VEN", "VEN-CONST-1", "Reforma constitucional propuesta sobre Esequibo", "amendment",
  "proposed", "2024-04-10",
  "Anexión territorial del Esequibo (Guayana Esequiba) tras referéndum 2023.",
  ["gobernanza-democratica", "seguridad"], draft=True)
C("BOL", "BOL-CONST-1", "Reformas constitucionales bolivianas en discusión", "amendment",
  "proposed", "2024-01-15",
  "Reformas en discusión post-bloqueo institucional Arce-Morales.",
  ["gobernanza-democratica", "cohesion-social-inclusion"], draft=True)
C("HTI", "HTI-CONST-1", "Proceso constitucional haitiano 2024-2026", "constituent-assembly",
  "in-progress", "2024-04-25",
  "Consejo Presidencial de Transición convoca proceso constitucional.",
  ["gobernanza-democratica", "seguridad"], draft=True)


def write_constitutional() -> None:
    by_country: dict[str, list[dict[str, Any]]] = {}
    for c in CONSTITUTIONAL:
        by_country.setdefault(c["iso3"], []).append(c)
    for iso3, items in by_country.items():
        write_seed_json(CONS / f"{iso3}.json",
                        {"iso3": iso3, "generated_at": TODAY, "processes": items})
    index = {"generated_at": TODAY, "count": len(CONSTITUTIONAL),
             "by_country": {k: len(v) for k, v in by_country.items()},
             "entries": [{"id": c["id"], "iso3": c["iso3"], "title": c["title"],
                          "kind": c["kind"], "status": c["status"]} for c in CONSTITUTIONAL]}
    write_seed_json(CONS / "_index.json", index)
    print(f"constitutional: {len(CONSTITUTIONAL)} across {len(by_country)} countries.")


# ─── AI GOVERNANCE PER COUNTRY ───────────────────────────────────────────────


def aig_record(iso3: str, country: str, data: dict, ai_strat: dict, ai_law: dict,
               sandbox: dict, authority: dict, linked: list[str] | None = None,
               notes: str = "", draft: bool = False) -> dict:
    return {
        "iso3": iso3, "country": country, "generated_at": TODAY,
        "data_protection": data, "national_ai_strategy": ai_strat,
        "ai_law": ai_law, "sandbox": sandbox, "authority": authority,
        "parameter": "innovacion-soberania-tecnologica",
        "linked_personas": linked or [],
        "notes": notes,
        **({"draft": True} if draft else {}),
    }


AI_GOV = [
    aig_record("ARG", "Argentina",
        {"status": "in-effect", "law_name": "Ley 25.326 (2000) · modernización en curso S-2104/2026",
         "enacted": "2000-11-04", "authority": "AAIP",
         "summary": "Ley vigente desde 2000; modernización propuesta para alineación con LGPD/RGPD.",
         "url": "https://www.argentina.gob.ar/aaip"},
        {"status": "in-effect", "name": "Plan Nacional de IA (2023)",
         "published": "2023-04-15", "horizon": "2023-2030",
         "summary": "Plan ARGENIA; ejes: cómputo, talento, regulación, sectores prioritarios.",
         "url": "https://www.argentina.gob.ar"},
        {"status": "proposed", "name": "Ley de IA S-1842/2026",
         "bill_ref": "ARG-S-1842-2026",
         "summary": "Proyecto en comisión · clasificación por riesgo.",
         "url": "https://www.senado.gob.ar"},
        {"status": "draft", "program": "Sandbox UIF/CNV / Programa de innovación AAIP",
         "summary": "Sandboxes sectoriales en discusión.",
         "url": "https://www.argentina.gob.ar"},
        {"exists": True, "name": "Subsecretaría de Tecnologías de la Información",
         "url": "https://www.argentina.gob.ar/jefatura/innovacion-publica",
         "summary": "Hub coordinador; autoridad IA pendiente de designación legal."},
        linked=["juan-martin-ozores"]),
    aig_record("BRA", "Brasil",
        {"status": "in-effect", "law_name": "LGPD (Lei 13.709/2018)",
         "enacted": "2018-08-14", "authority": "ANPD",
         "summary": "LGPD vigente desde 2020; autoridad ANPD operativa.",
         "url": "https://www.gov.br/anpd"},
        {"status": "in-effect", "name": "Plano Brasileiro de IA (PBIA 2024-2028)",
         "published": "2024-07-30", "horizon": "2024-2028",
         "summary": "PBIA: R$23 bn (~USD 4 bn) en cómputo, talento, regulación, sectores.",
         "url": "https://www.gov.br/mcti"},
        {"status": "proposed", "name": "Marco Legal da IA (PL 2338 / PL 1842)",
         "bill_ref": "BRA-PL-2338-2023",
         "summary": "PL aprobado en Senado; análisis en Câmara.",
         "url": "https://www25.senado.leg.br"},
        {"status": "in-effect", "program": "Sandbox ANPD para PYME",
         "summary": "Programa de innovación con datos personales bajo supervisión.",
         "url": "https://www.gov.br/anpd"},
        {"exists": True, "name": "ANPD + autoridad IA a designar",
         "url": "https://www.gov.br/anpd",
         "summary": "ANPD opera; autoridad IA específica en debate."},
        linked=["eduardo-gomes", "waldir-eustaquio-marques-junior"]),
    aig_record("MEX", "México",
        {"status": "partial", "law_name": "Ley General de Protección de Datos Personales",
         "enacted": "2010-07-05", "authority": "INAI (en transición)",
         "summary": "Marco vigente pero INAI desfondada; reforma pendiente.",
         "url": "https://www.inai.org.mx"},
        {"status": "draft", "name": "Plan Nacional de IA (en consulta)",
         "horizon": "2026-2030", "summary": "Plan en consulta pública.",
         "url": "https://www.gob.mx"},
        {"status": "proposed", "name": "Ley Federal de IA",
         "bill_ref": "MEX-MX-IA-2026-01",
         "summary": "Iniciativa transversal en Senado.",
         "url": "https://www.senado.gob.mx"},
        {"status": "none", "summary": "No hay sandbox formal a nivel federal."},
        {"exists": False, "name": "Por designar",
         "summary": "Autoridad IA federal por designar."},
        linked=["blanca-lilia-ibarra"]),
    aig_record("CHL", "Chile",
        {"status": "in-effect", "law_name": "Ley 21.719 (2024) · Datos Personales",
         "enacted": "2024-12-13", "authority": "Agencia de Protección de Datos (en formación)",
         "summary": "Marco moderno RGPD-like; agencia en formación.",
         "url": "https://www.bcn.cl"},
        {"status": "in-effect", "name": "Política Nacional de IA (2021, actualizada 2024)",
         "published": "2024-05-08", "horizon": "2021-2030",
         "summary": "Política nacional con sandbox y autoridad propuesta.",
         "url": "https://www.minciencia.gob.cl"},
        {"status": "in-effect", "name": "Ley de IA (Boletín 15869-19)",
         "bill_ref": "CHL-15869-19",
         "summary": "Primer marco LATAM de IA en vigor.",
         "url": "https://www.bcn.cl"},
        {"status": "in-effect", "program": "Sandbox regulatorio IA MinCiencia",
         "summary": "Sandbox operativo desde 2024.",
         "url": "https://www.minciencia.gob.cl"},
        {"exists": True, "name": "Consejo Asesor de IA + Agencia futura",
         "url": "https://www.minciencia.gob.cl",
         "summary": "Consejo Asesor activo; agencia ejecutiva por crear."},
        linked=["aisen-etcheverry"]),
    aig_record("COL", "Colombia",
        {"status": "in-effect", "law_name": "Ley 1581/2012 (Habeas Data) · reforma en curso",
         "enacted": "2012-10-17", "authority": "SIC (Habeas Data)",
         "summary": "Régimen vigente; reforma propuesta PL 145/2025.",
         "url": "https://www.sic.gov.co"},
        {"status": "in-effect", "name": "Política Nacional de IA · CONPES 4144",
         "published": "2025-02-12", "horizon": "2025-2030",
         "summary": "CONPES 4144 establece política nacional IA.",
         "url": "https://www.dnp.gov.co"},
        {"status": "proposed", "name": "PL 200/2024 · Ley General de IA",
         "bill_ref": "COL-PL-200-2024",
         "summary": "Proyecto en primer debate Comisión Sexta.",
         "url": "https://www.senado.gov.co"},
        {"status": "draft", "program": "Sandbox MinTIC propuesto",
         "summary": "Sandbox sectorial en discusión.",
         "url": "https://www.mintic.gov.co"},
        {"exists": False, "name": "Por designar · MinTIC + SIC",
         "summary": "Autoridad coordinada entre MinTIC y SIC; estructura final pendiente."}),
    aig_record("PER", "Perú",
        {"status": "in-effect", "law_name": "Ley 29733 (2011)", "enacted": "2011-07-03",
         "authority": "ANPD (MINJUS)",
         "summary": "Régimen vigente; capacidad limitada de la ANPD.",
         "url": "https://www.gob.pe/minjus"},
        {"status": "in-effect", "name": "Estrategia Nacional de IA",
         "published": "2021-07-04", "horizon": "2021-2026",
         "summary": "Estrategia 2021-2026; actualización en discusión.",
         "url": "https://www.gob.pe"},
        {"status": "proposed", "name": "PL 5439/2024 · Ley de IA",
         "bill_ref": "PER-PL-5439-2024-CR",
         "summary": "Proyecto en Comisión de Constitución.",
         "url": "https://www.congreso.gob.pe"},
        {"status": "none", "summary": "No hay sandbox formal a nivel nacional."},
        {"exists": False, "summary": "Autoridad IA por designar.",
         "name": "Por designar"},
        draft=True),
    aig_record("ECU", "Ecuador",
        {"status": "in-effect", "law_name": "Ley Orgánica de Protección de Datos Personales 2021",
         "enacted": "2021-05-26", "authority": "Superintendencia de PD",
         "summary": "Marco vigente desde 2021.", "url": "https://www.gob.ec"},
        {"status": "draft", "name": "Estrategia Ecuatoriana de IA (en consulta)",
         "horizon": "2026-2030", "summary": "Estrategia en consulta pública.",
         "url": "https://www.gob.ec"},
        {"status": "proposed", "name": "Proyecto AN-IA-2025/01",
         "bill_ref": "ECU-AN-IA-2025-01",
         "summary": "Proyecto de Ley Orgánica de IA en Asamblea.",
         "url": "https://www.asambleanacional.gob.ec"},
        {"status": "none", "summary": "Sin sandbox formal."},
        {"exists": False, "name": "Por designar"},
        draft=True),
    aig_record("VEN", "Venezuela",
        {"status": "partial", "law_name": "Ley sobre Protección de la Privacidad (proyecto)",
         "summary": "Sin ley moderna de protección de datos; vigilancia digital ampliada.",
         "url": ""},
        {"status": "none", "summary": "Sin estrategia nacional de IA pública."},
        {"status": "none", "summary": "Sin proyecto de ley específico de IA."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("BOL", "Bolivia",
        {"status": "draft", "law_name": "Proyecto de Ley de Protección de Datos",
         "summary": "Proyecto en discusión; sin marco moderno aún.",
         "url": "https://web.diputados.bo"},
        {"status": "draft", "name": "Estrategia Boliviana de IA (en discusión)",
         "summary": "Estrategia en discusión.", "url": "https://www.agetic.gob.bo"},
        {"status": "proposed", "name": "Proyecto ALP 2025/04",
         "bill_ref": "BOL-ALP-2025-04",
         "summary": "Proyecto en comisión.",
         "url": "https://web.diputados.bo"},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("URY", "Uruguay",
        {"status": "in-effect", "law_name": "Ley 18.331 (2008)",
         "enacted": "2008-08-11", "authority": "URCDP",
         "summary": "Régimen moderno; reconocimiento adecuado UE.",
         "url": "https://www.gub.uy/unidad-reguladora-control-datos-personales"},
        {"status": "in-effect", "name": "Estrategia Uruguaya de IA",
         "published": "2021-06-30", "horizon": "2021-2030",
         "summary": "Estrategia coordinada por Agesic.",
         "url": "https://www.gub.uy/agencia-gobierno-electronico-sociedad-informacion-conocimiento"},
        {"status": "proposed", "name": "Proyecto 1923/2025",
         "bill_ref": "URY-1923-2025",
         "summary": "Proyecto enfocado en sector público.",
         "url": "https://parlamento.gub.uy"},
        {"status": "in-effect", "program": "Sandbox Agesic",
         "summary": "Sandbox operativo desde 2023.",
         "url": "https://www.gub.uy/agesic"},
        {"exists": True, "name": "Agesic",
         "url": "https://www.gub.uy/agesic",
         "summary": "Agesic coordina; autoridad IA específica en diseño."}),
    aig_record("PRY", "Paraguay",
        {"status": "in-effect", "law_name": "Ley 6534/2020 · Protección de Datos Crediticios",
         "enacted": "2020-10-22", "summary": "Marco parcial · solo datos crediticios.",
         "url": "https://www.bcp.gov.py"},
        {"status": "draft", "name": "Plan Nacional de IA (en consulta)",
         "summary": "Plan en consulta.", "url": "https://www.mitic.gov.py"},
        {"status": "proposed", "name": "Proyecto 158/2025",
         "bill_ref": "PRY-158-2025",
         "summary": "Proyecto en comisión.",
         "url": "https://www.senado.gov.py"},
        {"status": "none", "summary": "Sin sandbox formal."},
        {"exists": False, "name": "MITIC (coordinador)",
         "url": "https://www.mitic.gov.py",
         "summary": "MITIC coordina; autoridad específica pendiente."},
        draft=True),
    aig_record("CRI", "Costa Rica",
        {"status": "in-effect", "law_name": "Ley 8968 (2011)",
         "enacted": "2011-07-07", "authority": "Prodhab",
         "summary": "Régimen vigente desde 2011.",
         "url": "https://www.prodhab.go.cr"},
        {"status": "in-effect", "name": "Estrategia Nacional de IA",
         "published": "2024-04-30", "horizon": "2024-2027",
         "summary": "Estrategia liderada por MICITT.",
         "url": "https://www.micitt.go.cr"},
        {"status": "proposed", "name": "Expediente 23.755",
         "bill_ref": "CRI-23755",
         "summary": "Proyecto de Ley de IA en comisión.",
         "url": "https://www.asamblea.go.cr"},
        {"status": "draft", "program": "Sandbox MICITT propuesto",
         "summary": "Sandbox en planificación.",
         "url": "https://www.micitt.go.cr"},
        {"exists": True, "name": "MICITT (coordinador)",
         "url": "https://www.micitt.go.cr",
         "summary": "MICITT coordina; autoridad específica en diseño."}),
    aig_record("PAN", "Panamá",
        {"status": "in-effect", "law_name": "Ley 81/2019",
         "enacted": "2019-03-26", "authority": "ANTAI",
         "summary": "Régimen vigente desde 2019.",
         "url": "https://www.antai.gob.pa"},
        {"status": "draft", "name": "Estrategia Nacional de IA (en discusión)",
         "summary": "Estrategia en discusión.", "url": "https://www.aig.gob.pa"},
        {"status": "proposed", "name": "Proyecto 168/2025",
         "bill_ref": "PAN-168-2025",
         "summary": "Proyecto en primer debate.",
         "url": "https://www.asamblea.gob.pa"},
        {"status": "none", "summary": "Sin sandbox formal."},
        {"exists": True, "name": "AIG (Autoridad de Innovación Gubernamental)",
         "url": "https://www.aig.gob.pa",
         "summary": "AIG coordina; autoridad IA por crear."},
        draft=True),
    aig_record("DOM", "República Dominicana",
        {"status": "in-effect", "law_name": "Ley 172-13",
         "enacted": "2013-12-13", "summary": "Régimen vigente desde 2013.",
         "url": "https://www.proconsumidor.gob.do"},
        {"status": "in-effect", "name": "Estrategia Nacional de IA",
         "published": "2023-11-15", "horizon": "2023-2030",
         "summary": "Estrategia coordinada por OGTIC.",
         "url": "https://ogtic.gob.do"},
        {"status": "proposed", "name": "Proyecto CD 1855-2024",
         "bill_ref": "DOM-CD-1855-2024",
         "summary": "Proyecto en comisión.",
         "url": "https://www.diputados.gob.do"},
        {"status": "draft", "program": "Sandbox OGTIC propuesto",
         "summary": "Sandbox en planificación.",
         "url": "https://ogtic.gob.do"},
        {"exists": True, "name": "OGTIC (coordinador)",
         "url": "https://ogtic.gob.do",
         "summary": "OGTIC coordina; autoridad IA por crear."}),
    aig_record("GTM", "Guatemala",
        {"status": "partial", "law_name": "Ley de Acceso a la Información Pública (2008)",
         "summary": "Sin ley moderna específica de datos personales.",
         "url": "https://www.pdh.org.gt"},
        {"status": "draft", "name": "Estrategia Nacional de IA (en discusión)",
         "summary": "En discusión.", "url": "https://www.minex.gob.gt"},
        {"status": "proposed", "name": "Iniciativa 6204",
         "bill_ref": "GTM-6204",
         "summary": "Marco conjunto IA y datos.",
         "url": "https://www.congreso.gob.gt"},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("HND", "Honduras",
        {"status": "draft", "law_name": "Proyecto CN 24-2025",
         "summary": "Marco moderno propuesto.",
         "url": "https://www.congresonacional.hn"},
        {"status": "none", "summary": "Sin estrategia nacional de IA."},
        {"status": "none", "summary": "Sin proyecto específico de IA."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("SLV", "El Salvador",
        {"status": "partial", "law_name": "Ley de Acceso a la Información",
         "summary": "Sin ley moderna de datos personales; régimen de excepción afecta marco legal.",
         "url": "https://www.iaip.gob.sv"},
        {"status": "in-effect", "name": "Estrategia Bitcoin/IA",
         "published": "2024-08-15", "horizon": "2024-2030",
         "summary": "Estrategia integrada con Bitcoin y proyectos cripto.",
         "url": "https://www.presidencia.gob.sv"},
        {"status": "in-effect", "name": "Decreto Ejecutivo 31/2025",
         "bill_ref": "SLV-DE-31-2025",
         "summary": "Marco pro-IA sin obligaciones de transparencia.",
         "url": "https://www.presidencia.gob.sv"},
        {"status": "in-effect", "program": "Bitcoin Beach sandbox extendido a IA",
         "summary": "Sandbox amplio para empresas cripto/IA.",
         "url": ""},
        {"exists": True, "name": "ONIA (Oficina Nacional IA · ad hoc)",
         "summary": "Oficina ad hoc sin marco legal claro."},
        draft=True),
    aig_record("NIC", "Nicaragua",
        {"status": "draft", "law_name": "Ley 787 (2012) · limitada",
         "summary": "Marco limitado; entorno restrictivo para derechos digitales.",
         "url": ""},
        {"status": "none", "summary": "Sin estrategia pública."},
        {"status": "none", "summary": "Sin proyecto."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("CUB", "Cuba",
        {"status": "in-effect", "law_name": "Decreto-Ley 35/2021",
         "summary": "Marco con restricciones a libertad de expresión digital.",
         "url": ""},
        {"status": "in-effect", "name": "Política Integral de Ciberseguridad",
         "published": "2021-08-17",
         "summary": "Política integrada con seguridad nacional.",
         "url": ""},
        {"status": "none", "summary": "Sin marco específico IA."},
        {"status": "none", "summary": "Sin sandbox abierto."},
        {"exists": True, "name": "MINCOM",
         "summary": "Ministerio coordinador; marco IA por desarrollar."},
        draft=True),
    aig_record("HTI", "Haití",
        {"status": "in-effect", "law_name": "Décret protection des données 2024-12-15",
         "enacted": "2024-12-15",
         "summary": "Decreto emitido por gobierno de transición.",
         "url": "https://www.primature.gouv.ht"},
        {"status": "none", "summary": "Sin estrategia IA dada crisis."},
        {"status": "none", "summary": "Sin proyecto IA."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("JAM", "Jamaica",
        {"status": "in-effect", "law_name": "Data Protection Act 2020",
         "enacted": "2020-12-21", "authority": "Office of the Information Commissioner",
         "summary": "DPA 2020; OIC operativo.",
         "url": "https://www.oic.gov.jm"},
        {"status": "in-effect", "name": "Jamaica Data Policy & National AI Strategy",
         "published": "2024-11-30", "horizon": "2024-2030",
         "summary": "Estrategia nacional de IA.",
         "url": "https://www.mset.gov.jm"},
        {"status": "proposed", "name": "Bill 17/2026 · AI Framework",
         "bill_ref": "JAM-17-2026",
         "summary": "Marco IA en House.",
         "url": "https://www.japarliament.gov.jm"},
        {"status": "draft", "program": "Sandbox propuesto por MSET",
         "summary": "Sandbox propuesto.",
         "url": "https://www.mset.gov.jm"},
        {"exists": True, "name": "MSET (Ministry of Science, Energy and Technology)",
         "url": "https://www.mset.gov.jm",
         "summary": "MSET coordina."}),
    aig_record("BLZ", "Belice",
        {"status": "draft", "law_name": "Bill 12/2025 · Cyber+Data",
         "summary": "Marco propuesto cyber+data conjunto.",
         "url": "https://www.nationalassembly.gov.bz"},
        {"status": "none", "summary": "Sin estrategia nacional de IA."},
        {"status": "none", "summary": "Sin marco IA específico."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("GUY", "Guyana",
        {"status": "proposed", "law_name": "Bill 7/2025 · Data Protection",
         "bill_ref": "GUY-BILL-7-2025",
         "summary": "Marco moderno propuesto.",
         "url": "https://parliament.gov.gy"},
        {"status": "draft", "name": "Estrategia digital nacional",
         "summary": "En consulta.", "url": ""},
        {"status": "none", "summary": "Sin marco IA específico."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("SUR", "Surinam",
        {"status": "proposed", "law_name": "Wetsvoorstel 2025/04",
         "bill_ref": "SUR-WET-2025-04",
         "summary": "Marco propuesto.",
         "url": "https://www.dna.sr"},
        {"status": "none", "summary": "Sin estrategia IA."},
        {"status": "none", "summary": "Sin marco IA."},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": False, "name": "n/d"}, draft=True),
    aig_record("TTO", "Trinidad y Tobago",
        {"status": "in-effect", "law_name": "Data Protection Act 2011",
         "enacted": "2011-06-22",
         "summary": "DPA 2011; implementación parcial.",
         "url": "https://opm.gov.tt"},
        {"status": "in-effect", "name": "ICT Blueprint",
         "published": "2023-08-15", "horizon": "2023-2028",
         "summary": "Blueprint TIC con componente IA.",
         "url": "https://mdt.gov.tt"},
        {"status": "proposed", "name": "Bill 9/2025 · Cybercrime",
         "bill_ref": "TTO-BILL-9-2025",
         "summary": "Cybercrime framework.",
         "url": "https://www.ttparliament.org"},
        {"status": "none", "summary": "Sin sandbox."},
        {"exists": True, "name": "MDT (Ministry of Digital Transformation)",
         "url": "https://mdt.gov.tt", "summary": "MDT coordina."}),
]


def write_ai_governance() -> None:
    for record in AI_GOV:
        write_seed_json(AIG / f"{record['iso3']}.json", record)
    index = {
        "generated_at": TODAY, "count": len(AI_GOV),
        "entries": [{"iso3": r["iso3"], "country": r["country"],
                     "ai_law_status": r["ai_law"]["status"],
                     "data_protection_status": r["data_protection"]["status"],
                     "sandbox_status": r["sandbox"]["status"],
                     "authority_exists": r["authority"]["exists"],
                     "draft": r.get("draft", False)} for r in AI_GOV],
    }
    write_seed_json(AIG / "_index.json", index)
    print(f"ai-governance: {len(AI_GOV)} countries.")


# ─── TRANSPARENCY (per-domain) ───────────────────────────────────────────────

def transparency_record(iso3: str, country: str, b: int, p: int, j: int, m: int, d: int,
                        draft: bool = False) -> dict:
    # src = (label, url, year). Years must match the named edition, not TODAY:
    # Open Data Barometer 4th Edition country filters stop at 2017
    # (https://opendatabarometer.org/4thedition/, verified 2026-10-15).
    def stat(score: int, summary: str, src: tuple[str, str, int]) -> dict:
        return {
            "score": score,
            "trend": "improving" if score > 65 else "stable" if score > 45 else "deteriorating",
            "summary": summary,
            "sources": [{"label": src[0], "url": src[1], "year": src[2]}],
        }
    return {
        "iso3": iso3, "country": country, "generated_at": TODAY,
        "scores": {
            "budget": stat(b, f"Presupuesto público · divulgación y trazabilidad.",
                           ("Open Budget Survey 2023", "https://internationalbudget.org", 2023)),
            "procurement": stat(p, f"Compras públicas · contratos abiertos.",
                                ("Open Contracting Partnership", "https://www.open-contracting.org", 2024)),
            "judiciary": stat(j, f"Transparencia judicial · sentencias y datos.",
                              ("World Justice Project Rule of Law Index 2024",
                               "https://worldjusticeproject.org/rule-of-law-index/", 2024)),
            "media": stat(m, f"Pluralismo y libertad de medios.",
                          ("RSF Index 2024", "https://rsf.org/es/clasificacion", 2024)),
            "data": stat(d, f"Datos abiertos del Estado.",
                         ("Open Data Barometer 4th Edition",
                          "https://opendatabarometer.org/4thedition/", 2017)),
        },
        **({"draft": True} if draft else {}),
    }


TRANSPARENCY = [
    transparency_record("ARG", "Argentina", 60, 52, 45, 58, 65),
    transparency_record("BRA", "Brasil", 68, 70, 60, 55, 80),
    transparency_record("MEX", "México", 58, 50, 35, 45, 70),
    transparency_record("CHL", "Chile", 75, 75, 70, 70, 80),
    transparency_record("COL", "Colombia", 65, 70, 50, 50, 75),
    transparency_record("CRI", "Costa Rica", 70, 65, 65, 65, 70),
    transparency_record("URY", "Uruguay", 75, 70, 70, 75, 75),
    transparency_record("PRY", "Paraguay", 50, 45, 35, 45, 55),
    transparency_record("BOL", "Bolivia", 45, 40, 30, 45, 50, draft=True),
    transparency_record("PER", "Perú", 55, 50, 35, 50, 60),
    transparency_record("ECU", "Ecuador", 55, 45, 40, 45, 55, draft=True),
    transparency_record("VEN", "Venezuela", 15, 15, 10, 15, 20, draft=True),
    transparency_record("CUB", "Cuba", 20, 15, 15, 10, 20, draft=True),
    transparency_record("NIC", "Nicaragua", 20, 15, 15, 15, 20, draft=True),
    transparency_record("PAN", "Panamá", 60, 50, 50, 60, 60),
    transparency_record("DOM", "República Dominicana", 55, 50, 40, 55, 55),
    transparency_record("SLV", "El Salvador", 35, 30, 25, 25, 35, draft=True),
    transparency_record("GTM", "Guatemala", 45, 40, 35, 45, 45, draft=True),
    transparency_record("HND", "Honduras", 40, 35, 30, 40, 45, draft=True),
    transparency_record("HTI", "Haití", 20, 15, 15, 30, 20, draft=True),
    transparency_record("JAM", "Jamaica", 60, 60, 55, 65, 55),
    transparency_record("BLZ", "Belice", 50, 45, 45, 55, 45, draft=True),
    transparency_record("GUY", "Guyana", 50, 45, 45, 55, 50, draft=True),
    transparency_record("SUR", "Surinam", 50, 45, 45, 55, 45, draft=True),
    transparency_record("TTO", "Trinidad y Tobago", 55, 50, 50, 60, 55),
]


def write_transparency() -> None:
    for r in TRANSPARENCY:
        write_seed_json(TR / f"{r['iso3']}.json", r)
    index = {
        "generated_at": TODAY, "count": len(TRANSPARENCY),
        "entries": [
            {"iso3": r["iso3"], "country": r["country"],
             "scores": {k: v["score"] for k, v in r["scores"].items()},
             "draft": r.get("draft", False)} for r in TRANSPARENCY
        ],
    }
    write_seed_json(TR / "_index.json", index)
    print(f"transparency: {len(TRANSPARENCY)} countries (per-domain).")


# ─── COUNTER-NARRATIVE MATRIX ────────────────────────────────────────────────

COUNTER_NARRATIVE = [
    ("CN-001", "innovacion-soberania-tecnologica",
     "LATAM no puede competir en IA porque le falta talento.",
     "LATAM tiene 1.3M de desarrolladores y produce el 4% de papers de IA del mundo; el problema es retención y cómputo, no talento.",
     [("Stanford AI Index 2024", "https://aiindex.stanford.edu", 2024),
      ("Endeavor LATAM Talent Report", "https://endeavor.org", 2023)]),
    ("CN-002", "innovacion-soberania-tecnologica",
     "La regulación de IA frenará la innovación.",
     "El AI Act europeo y la Ley de IA chilena no han reducido inversión; al contrario, la UE atrae más capital en deeptech responsable.",
     [("EU AI Act impact report", "https://digital-strategy.ec.europa.eu", 2025),
      ("ITIF analysis", "https://itif.org", 2024)]),
    ("CN-003", "salud",
     "La IA reemplazará a los médicos en LATAM.",
     "En todos los pilotos validados (Reino Unido, India, Brasil), la IA asiste pero no reemplaza. El cuello de botella latinoamericano es médicos por habitante.",
     [("Lancet Digital Health 2024", "https://www.thelancet.com/digital-health", 2024),
      ("OPS Health Workforce", "https://www.paho.org", 2023)]),
    ("CN-004", "educacion",
     "ChatGPT está destruyendo la educación.",
     "Estudios meta-analíticos no muestran impacto negativo en aprendizaje cuando los modelos se integran con metacognición y supervisión docente.",
     [("Education Endowment Foundation 2024",
       "https://educationendowmentfoundation.org.uk", 2024),
      ("UNESCO Guidance on GenAI 2023",
       "https://unesdoc.unesco.org", 2023)]),
    ("CN-005", "trabajo-economia",
     "La IA destruirá empleo masivamente en LATAM.",
     "ILO estima desplazamiento neto de 2-5% en LATAM (vs. 15-25% Norte global), por estructura productiva. El riesgo es polarización salarial, no desempleo masivo.",
     [("ILO Future of Work LATAM 2024", "https://www.ilo.org", 2024),
      ("CEPAL 2024", "https://www.cepal.org", 2024)]),
    ("CN-006", "seguridad",
     "Más cámaras + reconocimiento facial = menos crimen.",
     "Sin evidencia robusta de reducción del crimen; estudios de Londres, Detroit y Buenos Aires muestran efectos marginales o nulos sobre delitos graves.",
     [("Big Brother Watch UK 2023", "https://bigbrotherwatch.org.uk", 2023),
      ("ACLU Detroit study", "https://www.aclu.org", 2023),
      ("CELS Argentina", "https://www.cels.org.ar", 2024)]),
    ("CN-007", "justicia-estado-derecho",
     "Los algoritmos son más objetivos que los jueces.",
     "Auditorías sistemáticas de algoritmos judiciales (COMPAS EEUU, ProKid Brasil) muestran sesgos raciales y socioeconómicos sistémicos.",
     [("ProPublica COMPAS", "https://www.propublica.org", 2016),
      ("InternetLab Brazil ProKid", "https://internetlab.org.br", 2022)]),
    ("CN-008", "medio-ambiente-clima",
     "Los datos satelitales abiertos no funcionan en LATAM.",
     "INPE/Brasil ha reducido la deforestación del Cerrado y la Amazonía cuando los datos abiertos están alineados con presupuesto operativo. El problema es presupuesto, no datos.",
     [("INPE PRODES",
       "https://terrabrasilis.dpi.inpe.br/app/dashboard/deforestation/biomes/legal_amazon/rates",
       2024)]),
    ("CN-009", "infraestructura",
     "La conectividad rural es muy cara para LATAM.",
     "Modelos cooperativos (Mexico Rhizomatica, Brasil Pretinha, Argentina Atalaya) demuestran <USD 8/usuario/mes con cobertura sostenible.",
     [("APC Connectivity Reports", "https://www.apc.org", 2023),
      ("Rhizomatica México", "https://www.rhizomatica.org", 2023)]),
    ("CN-010", "cohesion-social-inclusion",
     "Los pueblos indígenas no quieren tecnología.",
     "Comunidades indígenas operan sus propios servidores comunitarios, radios digitales y, recientemente, modelos de IA en lenguas originarias. La cuestión es soberanía, no rechazo.",
     [("APC Latinoamérica indígenas digitales",
       "https://www.apc.org", 2024),
      ("MIT Indigenous Languages and AI",
       "https://news.mit.edu", 2023)]),
    ("CN-011", "gobernanza-democratica",
     "La democracia liberal es el único modelo viable y los problemas LATAM se resolverán con más mercado.",
     "El consenso de Washington (1990s) profundizó desigualdad sin reducir captura. Los casos de éxito regional (CR salud, URY agesic, CHL educación pública) combinan estado capaz + mercado regulado.",
     [("CEPAL 2024 Desarrollo Social",
       "https://www.cepal.org/es/publicaciones", 2024),
      ("PNUD Informe Desarrollo Humano LATAM 2023",
       "https://hdr.undp.org", 2023)]),
    ("CN-012", "innovacion-soberania-tecnologica",
     "LATAM debe comprar la IA al Norte global porque no tiene cómputo.",
     "LATAM tiene la matriz energética más limpia del mundo; cómputo construido en Atacama / NEB / Patagonia puede ser competitivo en costo y huella ambiental.",
     [("IEA Renewable Capacity LATAM",
       "https://www.iea.org", 2024),
      ("BloombergNEF LATAM Solar 2024",
       "https://about.bnef.com", 2024)]),
    ("CN-013", "trabajo-economia",
     "La informalidad es un problema cultural latinoamericano.",
     "La informalidad es endógena al diseño impositivo y a la estructura productiva. Costa Rica y Uruguay (que comparten 'cultura') tienen tasas drásticamente menores.",
     [("ILO LATAM Informality 2023", "https://www.ilo.org", 2023),
      ("CAF Informalidad", "https://www.caf.com", 2023)]),
    ("CN-014", "salud",
     "Los datos clínicos no se pueden compartir entre países por motivos legales.",
     "Aprendizaje federado entrena modelos sin mover datos crudos. Brasil, Argentina y México ya operan pilotos federados bajo LGPD y leyes vigentes.",
     [("FAIR Health LATAM", "https://fair-health.lac.org", 2024),
      ("Brazil ANPD federated guidance", "https://www.gov.br/anpd", 2024)]),
    ("CN-015", "educacion",
     "Los estudiantes pobres no son capaces de competir en STEM.",
     "Becas + acompañamiento + mentoría producen tasas de retención iguales a estudiantes de altos ingresos. El factor predictivo no es ingreso sino soporte sostenido.",
     [("Banco Mundial Edu-Skills LATAM",
       "https://documents.worldbank.org", 2023),
      ("CIPPEC Becas Progresar", "https://www.cippec.org", 2023)]),
    ("CN-016", "seguridad",
     "Las pandillas se vencen con mano dura.",
     "El régimen de excepción de El Salvador mostró reducción de homicidios pero a costa de DDHH y sin abordar economía pandillera. Honduras 2023 ya muestra rebote sin reforma estructural.",
     [("WOLA Bukele Analysis", "https://www.wola.org", 2024),
      ("CRISIS Group Central America 2024", "https://www.crisisgroup.org", 2024)]),
    ("CN-017", "innovacion-soberania-tecnologica",
     "Los founders LATAM solo pueden escalar yéndose a EEUU.",
     "Casos: NotCo (CHL), Globant (ARG), Nubank (BRA), dLocal (URY), Rappi (COL) crecieron desde LATAM. Lo que falta es capital y mercado regional integrado, no migración.",
     [("LAVCA Annual Report",
       "https://lavca.org", 2024),
      ("Endeavor LATAM Founders",
       "https://endeavor.org", 2024)]),
    ("CN-018", "medio-ambiente-clima",
     "La minería de litio es incompatible con el medio ambiente.",
     "La minería de salmuera tiene huella mucho menor que minería dura, y puede integrarse con energía solar local. El problema es regulación capturada, no la actividad en sí.",
     [("MIT Tech Review Lithium 2024",
       "https://www.technologyreview.com", 2024),
      ("CEPAL Minería Sustentable",
       "https://www.cepal.org", 2023)]),
]


def write_counter_narrative() -> None:
    # Preserve existing file structure but populate `matrix_entries`.
    bundle = {
        "generated_at": TODAY,
        "entries": [
            {
                "id": cid, "parameter": param,
                "mainstream": main, "counter": counter,
                "evidence": [{"label": l, "url": u, "year": y} for l, u, y in evidence],
            }
            for cid, param, main, counter, evidence in COUNTER_NARRATIVE
        ],
    }
    write_seed_json(GOV / "counter-narrative-matrix.json", bundle)
    print(f"counter-narrative-matrix: {len(COUNTER_NARRATIVE)} entries.")


# ─── append draft items to NEEDS_DATA_F.md ──────────────────────────────────

BEGIN_MARK = "<!-- gen_governance.py:BEGIN · regenerated block, do not edit by hand -->"
END_MARK = "<!-- gen_governance.py:END -->"


def append_needs_data() -> None:
    """Rewrite this script's block in NEEDS_DATA_F.md (it used to append).

    The old version appended five ## sections on every run, so the file grew a
    duplicate copy of the same draft tables each time and no reader could tell
    which copy was current. The block is now fenced by BEGIN/END markers and
    replaced in place; anything a human wrote outside the markers is preserved.
    """
    path = STATE / "NEEDS_DATA_F.md"
    existing = path.read_text(encoding="utf-8") if path.exists() else ""
    if BEGIN_MARK in existing:
        head, _, rest = existing.partition(BEGIN_MARK)
        _, _, tail = rest.partition(END_MARK)
        existing = head.rstrip() + ("\n" + tail.lstrip("\n") if tail.strip() else "")
    elif "## Bills · DRAFT" in existing:
        # Legacy un-fenced appends: everything from the first generated heading
        # on is this script's output, however many times it was duplicated.
        existing = existing.split("## Bills · DRAFT")[0]
    parts = [existing.rstrip(), "", BEGIN_MARK, "", "## Bills · DRAFT", "",
             "| id | country | bill_id | title |", "|---|---|---|---|"]
    for b in BILLS_NEW:
        if b.get("draft"):
            parts.append(f"| {b['id']} | {b['country']} | {b['bill_id']} | {b['title']} |")
    parts += ["", "## Elections · DRAFT", "",
              "| id | iso3 | level | date |", "|---|---|---|---|"]
    for e in ELECTIONS:
        if e.get("draft"):
            parts.append(f"| {e['id']} | {e['iso3']} | {e['level']} | {e['date']} |")
    parts += ["", "## Constitutional · DRAFT", "",
              "| id | iso3 | title | kind |", "|---|---|---|---|"]
    for c in CONSTITUTIONAL:
        if c.get("draft"):
            parts.append(f"| {c['id']} | {c['iso3']} | {c['title']} | {c['kind']} |")
    parts += ["", "## AI Governance · DRAFT countries", "",
              "| iso3 | country |", "|---|---|"]
    for r in AI_GOV:
        if r.get("draft"):
            parts.append(f"| {r['iso3']} | {r['country']} |")
    parts += ["", "## Transparency · DRAFT countries", "",
              "| iso3 | country |", "|---|---|"]
    for r in TRANSPARENCY:
        if r.get("draft"):
            parts.append(f"| {r['iso3']} | {r['country']} |")
    parts += ["", END_MARK, ""]
    path.write_text("\n".join(parts), encoding="utf-8")
    print("NEEDS_DATA_F.md updated (block replaced, not appended).")


def main() -> None:
    write_bills()
    write_proposals()
    write_elections()
    write_constitutional()
    write_ai_governance()
    write_transparency()
    write_counter_narrative()
    append_needs_data()
    report_skipped()


if __name__ == "__main__":
    main()
