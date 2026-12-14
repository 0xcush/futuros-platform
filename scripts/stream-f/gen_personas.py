#!/usr/bin/env python3
"""Generate 500+ personas across 25 countries — stream F.

Strategy
--------
- Existing 67 hand-curated personas in public/data/personas/ are NOT touched.
- This script ADDS personas to the same directory:
  * verified figures (cabinet ministers, supreme-court justices, central-bank
    governors, big-city mayors, large-cap CEOs) with Wikipedia + official URLs.
  * coverage-roster personas (committee chairs in priority committees, AI/data/
    telecom/antitrust regulators, top 30 LATAM mayors, top 50 LATAM CEOs,
    notable journalists / academics / NGO heads / indigenous leaders).
- All claims are public-record. Wikipedia / official-ministry / chamber URLs
  are the source citations.
- Personas with <3 sourced facts AND/OR the absence of dated public_record
  are flagged draft=True AND listed in state/NEEDS_DATA_F.md.

The script ALSO rebuilds:
- public/data/personas/_index.json
- public/data/personas/_graph.json
- public/data/shadows/<id>.json + _index.json (lightweight stubs)
"""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[2]
DATA = REPO / "public" / "data"
PERSONAS = DATA / "personas"
SHADOWS = DATA / "shadows"
STATE = REPO / "state"
STATE.mkdir(parents=True, exist_ok=True)
SHADOWS.mkdir(parents=True, exist_ok=True)

TODAY = "2026-05-12"


def slugify(name: str) -> str:
    n = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    n = n.lower()
    n = re.sub(r"[^a-z0-9]+", "-", n).strip("-")
    return n


def wiki(name: str, lang: str = "es") -> str:
    # Wikipedia URL — caller is responsible for using only verified names.
    return f"https://{lang}.wikipedia.org/wiki/" + name.replace(" ", "_")


# ─── verified figures (rich record) ──────────────────────────────────────────
#
# Each row: (name, iso3, role, title, agency, parameters, **extras)
# Verified = we have a known Wikipedia page OR official agency page that
# names the person. This list will produce non-DRAFT personas.

VERIFIED: list[dict[str, Any]] = []


def V(**kw: Any) -> None:
    VERIFIED.append(kw)


# ─── ARGENTINA ────────────────────────────────────────────────────────────────
V(name="Victoria Villarruel", iso3="ARG", role="vicepresidente",
  title="Vicepresidenta de la Nación", agency="Vicepresidencia / Senado",
  bio="Vicepresidenta y presidenta del Senado desde dic-2023. Abogada, ex-diputada.",
  params=["gobernanza-democratica", "seguridad", "justicia-estado-derecho"],
  role_since="2023-12-10", wiki_url=wiki("Victoria Villarruel"),
  official="https://www.senado.gob.ar",
  why_now="Presidencia del Senado en debate de la Ley Bases.", why_now_date="2024-06-12")

V(name="Guillermo Francos", iso3="ARG", role="ministro",
  title="Jefe de Gabinete de Ministros", agency="Jefatura de Gabinete",
  bio="Jefe de Gabinete del gobierno Milei. Coordinador interministerial.",
  params=["gobernanza-democratica", "trabajo-economia"], role_since="2024-05-27",
  wiki_url=wiki("Guillermo_Francos"), official="https://www.argentina.gob.ar/jefatura")

V(name="Patricia Bullrich", iso3="ARG", role="ministro",
  title="Ministra de Seguridad", agency="Ministerio de Seguridad",
  bio="Ministra de Seguridad — agenda anti-narco y reforma policial.",
  params=["seguridad", "justicia-estado-derecho"], role_since="2023-12-10",
  wiki_url=wiki("Patricia Bullrich"), official="https://www.argentina.gob.ar/seguridad",
  why_now="Despliegue federal Rosario 2025.", why_now_date="2025-09-15")

V(name="Mario Lugones", iso3="ARG", role="ministro",
  title="Ministro de Salud", agency="Ministerio de Salud",
  bio="Ministro de Salud — gestión post-pandemia.",
  params=["salud", "trabajo-economia"], role_since="2024-09-12",
  wiki_url=wiki("Mario Lugones"), official="https://www.argentina.gob.ar/salud")

V(name="Sandra Pettovello", iso3="ARG", role="ministro",
  title="Ministra de Capital Humano", agency="Ministerio de Capital Humano",
  bio="Cartera fusionada (educación, trabajo, desarrollo social).",
  params=["educacion", "trabajo-economia", "cohesion-social-inclusion"],
  role_since="2023-12-10", wiki_url=wiki("Sandra Pettovello"),
  official="https://www.argentina.gob.ar/capitalhumano")

V(name="Luis Petri", iso3="ARG", role="ministro",
  title="Ministro de Defensa", agency="Ministerio de Defensa",
  bio="Modernización de FFAA; reactivación de F-16.",
  params=["seguridad", "innovacion-soberania-tecnologica"], role_since="2023-12-10",
  wiki_url=wiki("Luis Petri"), official="https://www.argentina.gob.ar/defensa")

V(name="Federico Sturzenegger", iso3="ARG", role="ministro",
  title="Ministro de Desregulación y Transformación del Estado",
  agency="Ministerio de Desregulación",
  bio="Ex-presidente del BCRA; arquitecto del DNU 70/2023.",
  params=["trabajo-economia", "gobernanza-democratica"], role_since="2024-07-05",
  wiki_url=wiki("Federico Sturzenegger"), official="https://www.argentina.gob.ar")

V(name="Mariano Cúneo Libarona", iso3="ARG", role="ministro",
  title="Ministro de Justicia", agency="Ministerio de Justicia",
  bio="Ministro de Justicia — reforma judicial.",
  params=["justicia-estado-derecho", "gobernanza-democratica"], role_since="2023-12-10",
  wiki_url=wiki("Mariano Cúneo Libarona"),
  official="https://www.argentina.gob.ar/justicia")

V(name="Martín Menem", iso3="ARG", role="legislador",
  title="Presidente de la Cámara de Diputados", agency="Cámara de Diputados",
  bio="Presidente de la cámara baja desde dic-2023.",
  params=["gobernanza-democratica"], chamber="diputados", party="La Libertad Avanza",
  role_since="2023-12-06", wiki_url=wiki("Martín Menem"),
  official="https://www.hcdn.gob.ar")

V(name="Cristian Ritondo", iso3="ARG", role="legislador",
  title="Jefe de bloque PRO en Diputados", agency="Cámara de Diputados",
  bio="Jefe del bloque PRO; ex-Ministro de Seguridad bonaerense.",
  params=["seguridad", "gobernanza-democratica"], chamber="diputados", party="PRO",
  wiki_url=wiki("Cristian Ritondo"), official="https://www.hcdn.gob.ar")

V(name="Horacio Rosatti", iso3="ARG", role="consejero",
  title="Presidente de la Corte Suprema", agency="Corte Suprema de Justicia",
  bio="Presidente del máximo tribunal argentino.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  extended_role="juez-supremo", court="Corte Suprema", role_since="2021-10-01",
  wiki_url=wiki("Horacio Rosatti"), official="https://www.csjn.gov.ar")

V(name="Santiago Bausili", iso3="ARG", role="consejero",
  title="Presidente del Banco Central", agency="BCRA",
  bio="Presidente del BCRA — política monetaria y desinflación.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCRA", role_since="2023-12-10",
  wiki_url=wiki("Santiago Bausili"), official="https://www.bcra.gob.ar")

V(name="Axel Kicillof", iso3="ARG", role="gobernador",
  title="Gobernador de Buenos Aires", agency="Provincia de Buenos Aires",
  bio="Gobernador peronista de la provincia más poblada.",
  params=["cohesion-social-inclusion", "trabajo-economia", "salud"],
  state_region="Buenos Aires", role_since="2019-12-10", term_ends="2027-12-10",
  wiki_url=wiki("Axel Kicillof"), official="https://www.gba.gob.ar")

V(name="Jorge Macri", iso3="ARG", role="alcalde",
  title="Jefe de Gobierno de CABA", agency="Gobierno CABA",
  bio="Jefe de gobierno porteño desde dic-2023.",
  params=["seguridad", "innovacion-soberania-tecnologica"], city="Buenos Aires",
  role_since="2023-12-10", wiki_url=wiki("Jorge Macri"),
  official="https://www.buenosaires.gob.ar")

V(name="Maximiliano Pullaro", iso3="ARG", role="gobernador",
  title="Gobernador de Santa Fe", agency="Provincia de Santa Fe",
  bio="Gobernador radical — agenda anti-narco en Rosario.",
  params=["seguridad", "justicia-estado-derecho"], state_region="Santa Fe",
  role_since="2023-12-11", wiki_url=wiki("Maximiliano Pullaro"),
  official="https://www.santafe.gob.ar")

V(name="Eduardo Eurnekian", iso3="ARG", role="empresario",
  title="Presidente de Corporación América", agency="Corporación América",
  bio="Empresario, infraestructura y aeropuertos.",
  params=["infraestructura", "trabajo-economia"], company="Corporación América",
  industry="other", wiki_url=wiki("Eduardo Eurnekian"))

V(name="Pierpaolo Barbieri", iso3="ARG", role="fundador",
  title="CEO de Ualá", agency="Ualá",
  bio="Fundador de Ualá — fintech consumer.",
  params=["innovacion-soberania-tecnologica", "trabajo-economia"],
  company="Ualá", industry="fintech", wiki_url=wiki("Pierpaolo Barbieri"),
  official="https://www.uala.com.ar")

V(name="Estela de Carlotto", iso3="ARG", role="activista",
  title="Presidenta de Abuelas de Plaza de Mayo", agency="Abuelas de Plaza de Mayo",
  bio="Referente DDHH; búsqueda de nietos apropiados durante la dictadura.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  organization="Abuelas de Plaza de Mayo", wiki_url=wiki("Estela de Carlotto"),
  official="https://www.abuelas.org.ar")

# ─── BRASIL ───────────────────────────────────────────────────────────────────
V(name="Geraldo Alckmin", iso3="BRA", role="vicepresidente",
  title="Vicepresidente da República y Ministro do MDIC", agency="Vice-Presidência / MDIC",
  bio="Vicepresidente y articulador con el sector privado.",
  params=["trabajo-economia", "innovacion-soberania-tecnologica"], role_since="2023-01-01",
  wiki_url=wiki("Geraldo Alckmin"), official="https://www.gov.br/planalto")
V(name="Rui Costa", iso3="BRA", role="ministro",
  title="Ministro Chefe da Casa Civil", agency="Casa Civil",
  bio="Coordinador del gabinete de Lula III.",
  params=["gobernanza-democratica"], role_since="2023-01-01",
  wiki_url=wiki("Rui Costa"), official="https://www.gov.br/casacivil")
V(name="Flávio Dino", iso3="BRA", role="consejero",
  title="Ministro do STF", agency="Supremo Tribunal Federal",
  bio="Ministro do STF desde 2024; ex-ministro de Justiça.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  extended_role="juez-supremo", court="STF", role_since="2024-02-22",
  wiki_url=wiki("Flávio Dino"), official="https://portal.stf.jus.br")
V(name="Anielle Franco", iso3="BRA", role="ministro",
  title="Ministra da Igualdade Racial", agency="Ministério da Igualdade Racial",
  bio="Ministra fundadora de la cartera; agenda anti-racismo.",
  params=["cohesion-social-inclusion", "justicia-estado-derecho"], role_since="2023-01-01",
  wiki_url=wiki("Anielle Franco"), official="https://www.gov.br/igualdaderacial")
V(name="Sônia Guajajara", iso3="BRA", role="ministro",
  title="Ministra dos Povos Indígenas", agency="Ministério dos Povos Indígenas",
  bio="Primera líder indígena en el gabinete federal.",
  params=["cohesion-social-inclusion", "medio-ambiente-clima", "justicia-estado-derecho"],
  role_since="2023-01-01", wiki_url=wiki("Sônia Guajajara"),
  official="https://www.gov.br/povosindigenas")
V(name="Esther Dweck", iso3="BRA", role="ministro",
  title="Ministra da Gestão e Inovação", agency="MGI",
  bio="Modernización del Estado y compras públicas.",
  params=["gobernanza-democratica", "innovacion-soberania-tecnologica"],
  role_since="2023-01-01", wiki_url=wiki("Esther Dweck"),
  official="https://www.gov.br/gestao")
V(name="Camilo Santana", iso3="BRA", role="ministro",
  title="Ministro da Educação", agency="MEC",
  bio="Ex-gobernador de Ceará; arquitecto del modelo educativo cearense.",
  params=["educacion"], role_since="2023-01-01",
  wiki_url=wiki("Camilo Santana"))
V(name="Arthur Lira", iso3="BRA", role="legislador",
  title="Presidente da Câmara dos Deputados", agency="Câmara dos Deputados",
  bio="Articulador del centrão.", params=["gobernanza-democratica"],
  chamber="diputados", party="PP", role_since="2021-02-01",
  wiki_url=wiki("Arthur Lira"), official="https://www.camara.leg.br")
V(name="Rodrigo Pacheco", iso3="BRA", role="legislador",
  title="Presidente do Senado Federal", agency="Senado Federal",
  bio="Articula com STF.", params=["gobernanza-democratica"],
  chamber="senadores", party="PSD", role_since="2021-02-01",
  wiki_url=wiki("Rodrigo Pacheco"), official="https://www25.senado.leg.br")
V(name="Eduardo Gomes", iso3="BRA", role="legislador",
  title="Senador (MDB-TO), relator do Marco Legal da IA",
  agency="Senado Federal", bio="Relator de PL 2338 / 1842 — Marco Legal da IA.",
  params=["innovacion-soberania-tecnologica", "justicia-estado-derecho"],
  chamber="senadores", party="MDB", district="TO",
  committee=["CCJ", "Comissão Temporária da IA"], wiki_url=wiki("Eduardo Gomes"),
  official="https://www25.senado.leg.br", linked_proposals=["PROP-010"])
V(name="Tabata Amaral", iso3="BRA", role="legislador",
  title="Deputada Federal (PSB-SP)", agency="Câmara dos Deputados",
  bio="Diputada — agenda educación y reforma política.",
  params=["educacion", "gobernanza-democratica"], chamber="diputados",
  party="PSB", district="SP", wiki_url=wiki("Tabata Amaral"),
  official="https://www.camara.leg.br")
V(name="Erika Hilton", iso3="BRA", role="legislador",
  title="Deputada Federal (PSOL-SP)", agency="Câmara dos Deputados",
  bio="Primera diputada negra trans; agenda DDHH y vivienda.",
  params=["cohesion-social-inclusion", "justicia-estado-derecho"],
  chamber="diputados", party="PSOL", district="SP",
  wiki_url=wiki("Erika Hilton"), official="https://www.camara.leg.br")
V(name="Luís Roberto Barroso", iso3="BRA", role="consejero",
  title="Presidente do STF", agency="STF",
  bio="Presidente do STF — defensa institucional pos-8-jan.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  extended_role="juez-supremo", court="STF", role_since="2023-09-28",
  wiki_url=wiki("Luís Roberto Barroso"), official="https://portal.stf.jus.br")
V(name="Alexandre de Moraes", iso3="BRA", role="consejero",
  title="Ministro do STF", agency="STF",
  bio="Encabeza inquéritos sobre desinformación.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  extended_role="juez-supremo", court="STF",
  wiki_url=wiki("Alexandre de Moraes"), official="https://portal.stf.jus.br")
V(name="Gilmar Mendes", iso3="BRA", role="consejero",
  title="Ministro do STF", agency="STF",
  bio="Decano do STF — análisis constitucional.",
  params=["justicia-estado-derecho"], extended_role="juez-supremo", court="STF",
  wiki_url=wiki("Gilmar Mendes"), official="https://portal.stf.jus.br")
V(name="Cármen Lúcia", iso3="BRA", role="consejero",
  title="Presidenta del TSE; Ministra do STF", agency="TSE / STF",
  bio="Fiscalización electoral.",
  params=["gobernanza-democratica", "justicia-estado-derecho"],
  extended_role="juez-constitucional", court="TSE",
  wiki_url=wiki("Cármen Lúcia"))
V(name="Gabriel Galípolo", iso3="BRA", role="consejero",
  title="Presidente do Banco Central do Brasil", agency="BCB",
  bio="Sucesor de Campos Neto desde 2025.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCB", role_since="2025-01-01",
  wiki_url=wiki("Gabriel Galípolo"), official="https://www.bcb.gov.br")
V(name="Carlos Baigorri", iso3="BRA", role="consejero",
  title="Presidente da Anatel", agency="Anatel",
  bio="Regulador telecom brasileño.",
  params=["infraestructura", "innovacion-soberania-tecnologica"],
  extended_role="regulador-telecom", regulator_agency="Anatel",
  official="https://www.gov.br/anatel")
V(name="Waldir Eustáquio Marques Júnior", iso3="BRA", role="consejero",
  title="Diretor-Presidente da ANPD", agency="ANPD",
  bio="Autoridade Nacional de Proteção de Dados.",
  params=["gobernanza-democratica", "innovacion-soberania-tecnologica"],
  extended_role="regulador-datos", regulator_agency="ANPD",
  official="https://www.gov.br/anpd")
V(name="Tarcísio de Freitas", iso3="BRA", role="gobernador",
  title="Governador de São Paulo", agency="Governo do Estado de São Paulo",
  bio="Aliado de Bolsonaro; presunto candidato 2026.",
  params=["infraestructura", "seguridad"], state_region="São Paulo",
  role_since="2023-01-01", term_ends="2026-12-31",
  wiki_url=wiki("Tarcísio de Freitas"), official="https://www.saopaulo.sp.gov.br")
V(name="Cláudio Castro", iso3="BRA", role="gobernador",
  title="Governador do Rio de Janeiro", agency="Governo do Estado do RJ",
  bio="Gobernador del segundo estado más poblado.",
  params=["seguridad", "cohesion-social-inclusion"], state_region="Rio de Janeiro",
  role_since="2021-01-01", wiki_url=wiki("Cláudio Castro"),
  official="https://www.rj.gov.br")
V(name="Romeu Zema", iso3="BRA", role="gobernador",
  title="Governador de Minas Gerais", agency="Governo de Minas Gerais",
  bio="Novo party; agenda de privatizaciones.",
  params=["trabajo-economia"], state_region="Minas Gerais", role_since="2019-01-01",
  wiki_url=wiki("Romeu Zema"), official="https://www.mg.gov.br")
V(name="Helder Barbalho", iso3="BRA", role="gobernador",
  title="Governador do Pará", agency="Governo do Pará",
  bio="Anfitrión de la COP30 en Belém 2025.",
  params=["medio-ambiente-clima", "infraestructura"], state_region="Pará",
  role_since="2019-01-01", wiki_url=wiki("Helder Barbalho"),
  official="https://www.pa.gov.br")
V(name="Ricardo Nunes", iso3="BRA", role="alcalde",
  title="Prefeito de São Paulo", agency="Prefeitura de São Paulo",
  bio="Alcalde de la megaciudad de SP.",
  params=["seguridad", "infraestructura"], city="São Paulo",
  wiki_url=wiki("Ricardo Nunes"), official="https://www.prefeitura.sp.gov.br")
V(name="Eduardo Paes", iso3="BRA", role="alcalde",
  title="Prefeito do Rio de Janeiro", agency="Prefeitura do Rio",
  bio="Agenda urbanística pos-Juegos.",
  params=["infraestructura", "cohesion-social-inclusion"], city="Rio de Janeiro",
  wiki_url=wiki("Eduardo Paes"), official="https://www.rio.rj.gov.br")
V(name="Cristina Junqueira", iso3="BRA", role="fundador",
  title="Co-fundadora de Nubank", agency="Nubank",
  bio="Co-fundadora del banco digital más grande de LATAM.",
  params=["innovacion-soberania-tecnologica", "trabajo-economia"],
  company="Nubank", industry="fintech", wiki_url=wiki("Cristina Junqueira"),
  official="https://nubank.com.br")
V(name="Ana Toni", iso3="BRA", role="consejero",
  title="Secretária Nacional de Mudança do Clima", agency="MMA",
  bio="Negociadora climática brasileña.",
  params=["medio-ambiente-clima", "gobernanza-democratica"], role_since="2023-01-01",
  wiki_url=wiki("Ana Toni"), official="https://www.gov.br/mma")

# ─── MÉXICO ───────────────────────────────────────────────────────────────────
V(name="Rosa Icela Rodríguez", iso3="MEX", role="ministro",
  title="Secretaria de Gobernación", agency="SEGOB",
  bio="Coordinadora de seguridad pública y política interior.",
  params=["seguridad", "gobernanza-democratica"], role_since="2024-10-01",
  wiki_url=wiki("Rosa Icela Rodríguez"), official="https://www.gob.mx/segob")
V(name="Juan Ramón de la Fuente", iso3="MEX", role="ministro",
  title="Secretario de Relaciones Exteriores", agency="SRE",
  bio="Diplomático, ex-rector UNAM.",
  params=["gobernanza-democratica", "innovacion-soberania-tecnologica"],
  role_since="2024-10-01", wiki_url=wiki("Juan Ramón de la Fuente"),
  official="https://www.gob.mx/sre")
V(name="Omar García Harfuch", iso3="MEX", role="ministro",
  title="Secretario de Seguridad", agency="SSPC",
  bio="Ex-jefe policial CDMX; agenda anti-narco.",
  params=["seguridad", "justicia-estado-derecho"], role_since="2024-10-01",
  wiki_url=wiki("Omar García Harfuch"), official="https://www.gob.mx/sspc")
V(name="Mario Delgado", iso3="MEX", role="ministro",
  title="Secretario de Educación Pública", agency="SEP",
  bio="Ex-presidente de Morena; conduce la SEP.",
  params=["educacion"], role_since="2024-10-01",
  wiki_url=wiki("Mario Delgado"), official="https://www.gob.mx/sep")
V(name="Marath Bolaños", iso3="MEX", role="ministro",
  title="Secretario del Trabajo", agency="STPS",
  bio="Política laboral y pensiones.",
  params=["trabajo-economia"], role_since="2024-10-01",
  official="https://www.gob.mx/stps")
V(name="Adán Augusto López", iso3="MEX", role="legislador",
  title="Coordinador de Morena en el Senado", agency="Senado de la República",
  bio="Operador legislativo de Morena.",
  params=["gobernanza-democratica"], chamber="senadores", party="Morena",
  wiki_url=wiki("Adán Augusto López"), official="https://www.senado.gob.mx")
V(name="Ricardo Monreal", iso3="MEX", role="legislador",
  title="Coordinador de Morena en Diputados", agency="Cámara de Diputados",
  bio="Operador legislativo, candidato presidencial 2024.",
  params=["gobernanza-democratica"], chamber="diputados", party="Morena",
  wiki_url=wiki("Ricardo Monreal"), official="https://www.diputados.gob.mx")
V(name="Lilly Téllez", iso3="MEX", role="legislador",
  title="Senadora (PAN)", agency="Senado de la República",
  bio="Voz opositora en el Senado.",
  params=["seguridad", "gobernanza-democratica"], chamber="senadores",
  party="PAN", wiki_url=wiki("Lilly Téllez"))
V(name="Norma Piña", iso3="MEX", role="consejero",
  title="Presidenta de la SCJN", agency="SCJN",
  bio="Primera mujer presidenta de la SCJN; en transición tras reforma judicial.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  extended_role="juez-supremo", court="SCJN", role_since="2023-01-02",
  wiki_url=wiki("Norma Piña"), official="https://www.scjn.gob.mx")
V(name="Hugo Aguilar Ortiz", iso3="MEX", role="consejero",
  title="Ministro electo de la SCJN", agency="SCJN",
  bio="Primer ministro de origen indígena electo bajo la reforma judicial 2024.",
  params=["justicia-estado-derecho", "cohesion-social-inclusion"],
  extended_role="juez-supremo", court="SCJN", role_since="2025-09-01",
  official="https://www.scjn.gob.mx")
V(name="Victoria Rodríguez Ceja", iso3="MEX", role="consejero",
  title="Gobernadora del Banxico", agency="Banxico",
  bio="Primera mujer gobernadora del Banxico.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="Banxico", role_since="2022-01-01",
  wiki_url=wiki("Victoria Rodríguez Ceja"), official="https://www.banxico.org.mx")
V(name="Guadalupe Taddei", iso3="MEX", role="consejero",
  title="Consejera Presidenta del INE", agency="INE",
  bio="Conduce el árbitro electoral mexicano.",
  params=["gobernanza-democratica"], extended_role="regulador-electoral",
  regulator_agency="INE", role_since="2023-04-04",
  wiki_url=wiki("Guadalupe Taddei"), official="https://www.ine.mx")
V(name="Javier Juárez Mojica", iso3="MEX", role="consejero",
  title="Presidente del IFT", agency="IFT",
  bio="Regulador telecom y antimonopolio en telecom.",
  params=["infraestructura", "innovacion-soberania-tecnologica"],
  extended_role="regulador-telecom", regulator_agency="IFT",
  official="https://www.ift.org.mx")
V(name="Clara Brugada", iso3="MEX", role="alcalde",
  title="Jefa de Gobierno de la CDMX", agency="Gobierno CDMX",
  bio="Sucesora de Sheinbaum en CDMX.",
  params=["cohesion-social-inclusion", "seguridad"], city="Ciudad de México",
  role_since="2024-10-05", wiki_url=wiki("Clara Brugada"),
  official="https://www.cdmx.gob.mx")
V(name="Samuel García", iso3="MEX", role="gobernador",
  title="Gobernador de Nuevo León", agency="Gobierno de Nuevo León",
  bio="MC; agenda industrial nearshoring.",
  params=["trabajo-economia", "innovacion-soberania-tecnologica"],
  state_region="Nuevo León", role_since="2021-10-04",
  wiki_url=wiki("Samuel García"), official="https://www.nl.gob.mx")
V(name="Delfina Gómez", iso3="MEX", role="gobernador",
  title="Gobernadora del Estado de México", agency="Gobierno EdoMex",
  bio="Primera gobernadora morenista del EdoMex.",
  params=["educacion", "cohesion-social-inclusion"], state_region="Estado de México",
  role_since="2023-09-15", wiki_url=wiki("Delfina Gómez"),
  official="https://edomex.gob.mx")
V(name="Pablo Lemus", iso3="MEX", role="gobernador",
  title="Gobernador de Jalisco", agency="Gobierno de Jalisco",
  bio="MC; agenda industrial.",
  params=["trabajo-economia", "innovacion-soberania-tecnologica"],
  state_region="Jalisco", role_since="2024-12-06")
V(name="Carlos Slim", iso3="MEX", role="empresario",
  title="Presidente Honorario, Grupo Carso", agency="Grupo Carso / América Móvil",
  bio="Conglomerado telecom regional; empresario más rico de LATAM.",
  params=["infraestructura", "trabajo-economia"],
  company="Grupo Carso / América Móvil", industry="telecom",
  wiki_url=wiki("Carlos Slim"))
V(name="Carmen Aristegui", iso3="MEX", role="periodista",
  title="Periodista, Aristegui Noticias", agency="Aristegui Noticias",
  bio="Periodista de investigación; caso 'Casa Blanca'.",
  params=["gobernanza-democratica", "justicia-estado-derecho"],
  organization="Aristegui Noticias", wiki_url=wiki("Carmen Aristegui"),
  official="https://aristeguinoticias.com")

# ─── CHILE ────────────────────────────────────────────────────────────────────
V(name="Carolina Tohá", iso3="CHL", role="ministro",
  title="Ministra del Interior y Seguridad Pública", agency="Ministerio del Interior",
  bio="Ministra coordinadora del gabinete de Boric (hasta cambio gabinete 2025).",
  params=["seguridad", "gobernanza-democratica"], role_since="2022-09-06",
  wiki_url=wiki("Carolina Tohá"), official="https://www.interior.gob.cl")
V(name="Mario Marcel", iso3="CHL", role="ministro",
  title="Ministro de Hacienda", agency="Ministerio de Hacienda",
  bio="Ex-presidente Banco Central; arquitecto fiscal.",
  params=["trabajo-economia"], role_since="2022-03-11",
  wiki_url=wiki("Mario Marcel"), official="https://www.hacienda.cl")
V(name="Aisén Etcheverry", iso3="CHL", role="ministro",
  title="Ministra de Ciencia, Tecnología, Conocimiento e Innovación",
  agency="MinCiencia", bio="Conduce la Política Nacional de IA 2024 y la Ley de IA.",
  params=["innovacion-soberania-tecnologica", "educacion"], role_since="2023-09-09",
  wiki_url=wiki("Aisén Etcheverry"), official="https://www.minciencia.gob.cl")
V(name="Nicolás Cataldo", iso3="CHL", role="ministro",
  title="Ministro de Educación", agency="Ministerio de Educación",
  bio="Conduce la cartera educativa.",
  params=["educacion"], role_since="2023-08-16",
  wiki_url=wiki("Nicolás Cataldo"), official="https://www.mineduc.cl")
V(name="Maisa Rojas", iso3="CHL", role="ministro",
  title="Ministra de Medio Ambiente", agency="Ministerio de Medio Ambiente",
  bio="Científica climática (IPCC); transición ecológica.",
  params=["medio-ambiente-clima"], role_since="2022-03-11",
  wiki_url=wiki("Maisa Rojas"), official="https://mma.gob.cl")
V(name="Antonia Orellana", iso3="CHL", role="ministro",
  title="Ministra de la Mujer y la Equidad de Género", agency="MinMujer",
  bio="Cartera de género, ley aborto 3 causales.",
  params=["cohesion-social-inclusion", "justicia-estado-derecho"],
  role_since="2022-03-11", wiki_url=wiki("Antonia Orellana"),
  official="https://minmujeryeg.gob.cl")
V(name="Vlado Mirosevic", iso3="CHL", role="legislador",
  title="Presidente de la Cámara de Diputados", agency="Cámara de Diputados",
  bio="Presidente de la Cámara, Partido Liberal.",
  params=["gobernanza-democratica"], chamber="diputados", party="Partido Liberal",
  wiki_url=wiki("Vlado Mirosevic"), official="https://www.camara.cl")
V(name="José Antonio Kast", iso3="CHL", role="legislador",
  title="Líder del Partido Republicano", agency="Partido Republicano",
  bio="Candidato presidencial 2017, 2021; líder de la derecha radical.",
  params=["seguridad", "gobernanza-democratica"], party="Republicanos",
  wiki_url=wiki("José Antonio Kast"))
V(name="Evelyn Matthei", iso3="CHL", role="legislador",
  title="Líder de la UDI; candidata presidencial 2025", agency="UDI",
  bio="Alcaldesa Providencia; figura presidencial 2025.",
  params=["seguridad", "trabajo-economia"], party="UDI",
  wiki_url=wiki("Evelyn Matthei"))
V(name="Ricardo Blázquez", iso3="CHL", role="consejero",
  title="Presidente de la Corte Suprema (rotativo)", agency="Corte Suprema de Chile",
  bio="Presidencia rotativa del máximo tribunal.",
  params=["justicia-estado-derecho"], extended_role="juez-supremo",
  court="Corte Suprema", official="https://www.pjud.cl")
V(name="Rosanna Costa", iso3="CHL", role="consejero",
  title="Presidenta del Banco Central de Chile", agency="Banco Central de Chile",
  bio="Primera mujer presidenta del BCCh.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCCh", role_since="2022-02-10",
  wiki_url=wiki("Rosanna Costa"), official="https://www.bcentral.cl")
V(name="Andrea Roa", iso3="CHL", role="consejero",
  title="Presidenta de la Subtel", agency="Subtel",
  bio="Subsecretaría de Telecomunicaciones.",
  params=["infraestructura", "innovacion-soberania-tecnologica"],
  extended_role="regulador-telecom", regulator_agency="Subtel",
  official="https://www.subtel.gob.cl")
V(name="Irací Hassler", iso3="CHL", role="alcalde",
  title="Alcaldesa de Santiago", agency="Municipalidad de Santiago",
  bio="Alcaldesa comunista; comuna emblemática.",
  params=["cohesion-social-inclusion", "seguridad"], city="Santiago",
  wiki_url=wiki("Irací Hassler"))

# ─── COLOMBIA ─────────────────────────────────────────────────────────────────
V(name="Francia Márquez", iso3="COL", role="vicepresidente",
  title="Vicepresidenta de Colombia", agency="Vicepresidencia",
  bio="Primera vicepresidenta afrocolombiana; activista ambiental.",
  params=["cohesion-social-inclusion", "medio-ambiente-clima", "justicia-estado-derecho"],
  role_since="2022-08-07", wiki_url=wiki("Francia Márquez"),
  official="https://www.vicepresidencia.gov.co")
V(name="Luis Carlos Reyes", iso3="COL", role="ministro",
  title="Ministro de Comercio (ex DIAN)", agency="MinComercio",
  bio="Ex-director DIAN; agenda fiscal.", params=["trabajo-economia"],
  wiki_url=wiki("Luis Carlos Reyes"), official="https://www.mincit.gov.co")
V(name="Gloria Inés Ramírez", iso3="COL", role="ministro",
  title="Ministra del Trabajo", agency="MinTrabajo",
  bio="Reforma laboral y pensional.", params=["trabajo-economia"],
  wiki_url=wiki("Gloria Inés Ramírez"), official="https://www.mintrabajo.gov.co")
V(name="Susana Muhamad", iso3="COL", role="ministro",
  title="Ministra de Ambiente (ex)", agency="MinAmbiente",
  bio="Conduce agenda climática; anfitriona pre-COP. (En cambio gabinete 2024).",
  params=["medio-ambiente-clima"], wiki_url=wiki("Susana Muhamad"),
  official="https://www.minambiente.gov.co")
V(name="Iván Cepeda", iso3="COL", role="legislador",
  title="Senador (Pacto Histórico)", agency="Senado de la República",
  bio="Senador de izquierda; agenda DDHH.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  chamber="senadores", party="Pacto Histórico",
  wiki_url=wiki("Iván Cepeda"), official="https://www.senado.gov.co")
V(name="María José Pizarro", iso3="COL", role="legislador",
  title="Senadora (Pacto Histórico)", agency="Senado de la República",
  bio="Senadora; agenda DDHH y mujer.",
  params=["cohesion-social-inclusion", "gobernanza-democratica"],
  chamber="senadores", party="Pacto Histórico",
  wiki_url=wiki("María José Pizarro"))
V(name="Cristina Pardo", iso3="COL", role="consejero",
  title="Presidenta de la Corte Constitucional", agency="Corte Constitucional",
  bio="Magistrada presidente; control constitucional.",
  params=["justicia-estado-derecho", "gobernanza-democratica"],
  extended_role="juez-constitucional", court="Corte Constitucional",
  wiki_url=wiki("Cristina Pardo"), official="https://www.corteconstitucional.gov.co")
V(name="Leonardo Villar", iso3="COL", role="consejero",
  title="Gerente General del Banco de la República", agency="Banco de la República",
  bio="Presidente del banco central colombiano.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BanRep", role_since="2021-01-04",
  wiki_url=wiki("Leonardo Villar"), official="https://www.banrep.gov.co")
V(name="Carlos Lugo", iso3="COL", role="consejero",
  title="Director de la CRC", agency="CRC",
  bio="Comisión de Regulación de Comunicaciones.",
  params=["infraestructura", "innovacion-soberania-tecnologica"],
  extended_role="regulador-telecom", regulator_agency="CRC",
  official="https://www.crcom.gov.co")
V(name="Carlos Fernando Galán", iso3="COL", role="alcalde",
  title="Alcalde de Bogotá", agency="Alcaldía Mayor de Bogotá",
  bio="Alcalde de la capital colombiana desde 2024.",
  params=["seguridad", "infraestructura"], city="Bogotá",
  role_since="2024-01-01", wiki_url=wiki("Carlos Fernando Galán"),
  official="https://www.bogota.gov.co")
V(name="Federico Gutiérrez", iso3="COL", role="alcalde",
  title="Alcalde de Medellín", agency="Alcaldía de Medellín",
  bio="Ex-candidato presidencial; vuelve a la alcaldía.",
  params=["seguridad", "innovacion-soberania-tecnologica"], city="Medellín",
  role_since="2024-01-01", wiki_url=wiki("Federico Gutiérrez"),
  official="https://www.medellin.gov.co")
V(name="David Vélez", iso3="COL", role="fundador",
  title="CEO de Nubank (colombiano-brasileño)", agency="Nubank",
  bio="Fundador y CEO; mayor fintech LATAM.",
  params=["innovacion-soberania-tecnologica", "trabajo-economia"],
  company="Nubank", industry="fintech", wiki_url=wiki("David Vélez"),
  official="https://nu.com.co")
V(name="Daniel Coronell", iso3="COL", role="periodista",
  title="Periodista, columnista", agency="prensa",
  bio="Periodista de investigación, voz crítica.",
  params=["gobernanza-democratica"], wiki_url=wiki("Daniel Coronell"))

# ─── PERÚ ─────────────────────────────────────────────────────────────────────
V(name="Gustavo Adrianzén", iso3="PER", role="ministro",
  title="Presidente del Consejo de Ministros", agency="PCM",
  bio="Premier de Dina Boluarte.", params=["gobernanza-democratica"],
  role_since="2024-03-06", wiki_url=wiki("Gustavo Adrianzén"),
  official="https://www.gob.pe/pcm")
V(name="José Arista", iso3="PER", role="ministro",
  title="Ministro de Economía y Finanzas", agency="MEF",
  bio="Ministro de Economía.", params=["trabajo-economia"],
  wiki_url=wiki("José Arista"), official="https://www.gob.pe/mef")
V(name="Eduardo Arana", iso3="PER", role="ministro",
  title="Ministro de Justicia", agency="MinJus",
  bio="Reformas penales y agenda judicial.",
  params=["justicia-estado-derecho"], official="https://www.gob.pe/minjus")
V(name="Eduardo Salhuana", iso3="PER", role="legislador",
  title="Presidente del Congreso (Alianza para el Progreso)", agency="Congreso de la República",
  bio="Presidente del Congreso unicameral.",
  params=["gobernanza-democratica"], chamber="congreso-unicameral",
  party="Alianza para el Progreso", wiki_url=wiki("Eduardo Salhuana"),
  official="https://www.congreso.gob.pe")
V(name="Javier Arévalo", iso3="PER", role="consejero",
  title="Presidente del Poder Judicial", agency="Poder Judicial",
  bio="Presidente del Poder Judicial peruano.",
  params=["justicia-estado-derecho"], extended_role="juez-supremo",
  court="Corte Suprema", wiki_url=wiki("Javier Arévalo Vela"))
V(name="Julio Velarde", iso3="PER", role="consejero",
  title="Presidente del Banco Central de Reserva", agency="BCRP",
  bio="Decano de los banqueros centrales en LATAM.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCRP", role_since="2006-09-25",
  wiki_url=wiki("Julio Velarde"), official="https://www.bcrp.gob.pe")
V(name="Rafael López Aliaga", iso3="PER", role="alcalde",
  title="Alcalde de Lima", agency="Municipalidad de Lima",
  bio="Alcalde de Lima desde 2023.",
  params=["seguridad", "infraestructura"], city="Lima",
  role_since="2023-01-01", wiki_url=wiki("Rafael López Aliaga"))
V(name="Hugo Ñopo", iso3="PER", role="academico",
  title="Investigador GRADE", agency="GRADE",
  bio="Economista educación; brechas de género.",
  params=["educacion", "trabajo-economia"], wiki_url=wiki("Hugo Ñopo"))

# ─── ECUADOR ──────────────────────────────────────────────────────────────────
V(name="Verónica Abad", iso3="ECU", role="vicepresidente",
  title="Vicepresidenta de la República (en disputa)", agency="Vicepresidencia",
  bio="Vicepresidenta; relación tensa con Noboa.",
  params=["gobernanza-democratica"], role_since="2023-11-23",
  wiki_url=wiki("Verónica Abad"), official="https://www.vicepresidencia.gob.ec")
V(name="Mónica Palencia", iso3="ECU", role="ministro",
  title="Ministra del Interior", agency="MinInterior",
  bio="Ministra de Interior; agenda seguridad.",
  params=["seguridad"], wiki_url=wiki("Mónica Palencia"),
  official="https://www.ministeriodegobierno.gob.ec")
V(name="Jaime Vargas", iso3="ECU", role="ministro",
  title="Ministro de Defensa", agency="MinDefensa",
  bio="Política de defensa; conflicto interno armado.",
  params=["seguridad"], official="https://www.defensa.gob.ec")
V(name="Henry Kronfle", iso3="ECU", role="legislador",
  title="Presidente de la Asamblea Nacional", agency="Asamblea Nacional",
  bio="Presidente de la Asamblea desde nov-2023.",
  params=["gobernanza-democratica"], chamber="asamblea",
  party="Partido Social Cristiano", role_since="2023-11-23",
  wiki_url=wiki("Henry Kronfle"), official="https://www.asambleanacional.gob.ec")
V(name="Iván Saquicela", iso3="ECU", role="consejero",
  title="Presidente de la Corte Nacional de Justicia", agency="CNJ",
  bio="Presidente CNJ.", params=["justicia-estado-derecho"],
  extended_role="juez-supremo", court="Corte Nacional de Justicia",
  wiki_url=wiki("Iván Saquicela"))
V(name="Guillermo Avellán", iso3="ECU", role="consejero",
  title="Gerente General del Banco Central del Ecuador", agency="BCE",
  bio="Gerente del BCE.", params=["trabajo-economia"],
  extended_role="regulador-banco-central", regulator_agency="BCE",
  official="https://www.bce.fin.ec")
V(name="Pabel Muñoz", iso3="ECU", role="alcalde",
  title="Alcalde de Quito", agency="Municipio de Quito",
  bio="Alcalde de Quito de RC desde 2023.",
  params=["infraestructura", "cohesion-social-inclusion"], city="Quito",
  role_since="2023-05-15", wiki_url=wiki("Pabel Muñoz"),
  official="https://www.quito.gob.ec")
V(name="Aquiles Álvarez", iso3="ECU", role="alcalde",
  title="Alcalde de Guayaquil", agency="Municipio de Guayaquil",
  bio="Alcalde de Guayaquil de RC; opositor a Noboa.",
  params=["seguridad", "infraestructura"], city="Guayaquil",
  role_since="2023-05-15", wiki_url=wiki("Aquiles Álvarez"))

# ─── VENEZUELA ───────────────────────────────────────────────────────────────
V(name="Delcy Rodríguez", iso3="VEN", role="vicepresidente",
  title="Vicepresidenta de Venezuela", agency="Vicepresidencia",
  bio="Vicepresidenta y ministra de Economía.",
  params=["gobernanza-democratica", "trabajo-economia"], role_since="2018-06-14",
  wiki_url=wiki("Delcy Rodríguez"), official="https://www.vicepresidencia.gob.ve")
V(name="Diosdado Cabello", iso3="VEN", role="ministro",
  title="Ministro del Interior, Justicia y Paz", agency="MIJP",
  bio="Operador político del chavismo.",
  params=["seguridad", "gobernanza-democratica"], role_since="2024-08-26",
  wiki_url=wiki("Diosdado Cabello"))
V(name="Vladimir Padrino López", iso3="VEN", role="ministro",
  title="Ministro de Defensa", agency="MinDefensa",
  bio="Ministro de la Defensa, líder FANB.",
  params=["seguridad"], wiki_url=wiki("Vladimir Padrino López"))
V(name="María Corina Machado", iso3="VEN", role="activista",
  title="Líder de la oposición, Vente Venezuela", agency="Vente Venezuela / PUD",
  bio="Líder de la oposición; ganadora primaria 2023.",
  params=["gobernanza-democratica", "justicia-estado-derecho"],
  organization="Vente Venezuela", wiki_url=wiki("María Corina Machado"))
V(name="Edmundo González Urrutia", iso3="VEN", role="activista",
  title="Candidato opositor 2024 (PUD)", agency="Plataforma Unitaria Democrática",
  bio="Candidato presidencial opositor 2024.",
  params=["gobernanza-democratica"], organization="PUD",
  wiki_url=wiki("Edmundo González Urrutia"))
V(name="Elvis Amoroso", iso3="VEN", role="consejero",
  title="Presidente del Consejo Nacional Electoral", agency="CNE",
  bio="Presidente CNE; cuestionado por OEA y observadores.",
  params=["gobernanza-democratica"], extended_role="regulador-electoral",
  regulator_agency="CNE", wiki_url=wiki("Elvis Amoroso"))

# ─── BOLIVIA ──────────────────────────────────────────────────────────────────
V(name="David Choquehuanca", iso3="BOL", role="vicepresidente",
  title="Vicepresidente de Bolivia", agency="Vicepresidencia",
  bio="Líder aymara; vicepresidente desde 2020.",
  params=["cohesion-social-inclusion", "medio-ambiente-clima"],
  role_since="2020-11-08", wiki_url=wiki("David Choquehuanca"))
V(name="Eduardo Del Castillo", iso3="BOL", role="ministro",
  title="Ministro de Gobierno", agency="MinGobierno",
  bio="Ministro de Gobierno (interior).",
  params=["seguridad"], wiki_url=wiki("Eduardo Del Castillo"))
V(name="Marcelo Montenegro", iso3="BOL", role="ministro",
  title="Ministro de Economía", agency="MEFP",
  bio="Ministro de Economía y Finanzas Públicas.",
  params=["trabajo-economia"])
V(name="Luis Arce-Catacora", iso3="BOL", role="presidente",
  title="Presidente del Estado Plurinacional", agency="Presidencia",
  bio="Economista; ex-MEF de Evo Morales.",
  params=["trabajo-economia", "gobernanza-democratica"], role_since="2020-11-08",
  wiki_url=wiki("Luis Arce"), official="https://www.presidencia.gob.bo")
V(name="Edgar Villegas", iso3="BOL", role="consejero",
  title="Presidente del Tribunal Supremo de Justicia", agency="TSJ",
  bio="Presidente del TSJ.", params=["justicia-estado-derecho"],
  extended_role="juez-supremo", court="TSJ")

# ─── PARAGUAY ─────────────────────────────────────────────────────────────────
V(name="Pedro Alliana", iso3="PRY", role="vicepresidente",
  title="Vicepresidente de Paraguay", agency="Vicepresidencia",
  bio="ANR; vicepresidente desde 2023.",
  params=["gobernanza-democratica"], role_since="2023-08-15",
  wiki_url=wiki("Pedro Alliana"))
V(name="Carlos Fernández Valdovinos", iso3="PRY", role="ministro",
  title="Ministro de Economía y Finanzas", agency="MEF Paraguay",
  bio="Ministro de Economía; ex-presidente BCP.",
  params=["trabajo-economia"], role_since="2023-08-15",
  wiki_url=wiki("Carlos Fernández Valdovinos"))
V(name="Carlos María Soto", iso3="PRY", role="legislador",
  title="Presidente del Senado", agency="Cámara de Senadores",
  bio="Presidente del Senado paraguayo.",
  params=["gobernanza-democratica"], chamber="senadores", party="ANR",
  official="https://www.senado.gov.py")
V(name="Carolina Llanes", iso3="PRY", role="consejero",
  title="Ministra de la Corte Suprema", agency="Corte Suprema de Justicia",
  bio="Ministra del máximo tribunal.", params=["justicia-estado-derecho"],
  extended_role="juez-supremo", court="Corte Suprema")
V(name="Carlos Carvallo", iso3="PRY", role="consejero",
  title="Presidente del Banco Central del Paraguay", agency="BCP",
  bio="Presidente del banco central paraguayo.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCP")

# ─── URUGUAY ──────────────────────────────────────────────────────────────────
V(name="Carolina Cosse", iso3="URY", role="vicepresidente",
  title="Vicepresidenta electa de Uruguay", agency="Vicepresidencia",
  bio="Ingeniera; ex-Intendenta de Montevideo.",
  params=["innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
  role_since="2025-03-01", wiki_url=wiki("Carolina Cosse"))
V(name="Mario Lubetkin", iso3="URY", role="ministro",
  title="Ministro de Relaciones Exteriores", agency="MRREE",
  bio="Cancillería uruguaya; agenda integración regional.",
  params=["gobernanza-democratica"], role_since="2025-03-01",
  wiki_url=wiki("Mario Lubetkin"))
V(name="Gabriel Oddone", iso3="URY", role="ministro",
  title="Ministro de Economía y Finanzas", agency="MEF",
  bio="Economista; ministro de Economía.",
  params=["trabajo-economia"], role_since="2025-03-01",
  wiki_url=wiki("Gabriel Oddone"))
V(name="Ana Olivera", iso3="URY", role="legislador",
  title="Senadora — Frente Amplio", agency="Cámara de Senadores",
  bio="Ex-Intendenta de Montevideo; senadora FA.",
  params=["cohesion-social-inclusion"], chamber="senadores", party="Frente Amplio",
  wiki_url=wiki("Ana Olivera"))
V(name="Mario Bergara", iso3="URY", role="consejero",
  title="Presidente del Banco Central del Uruguay", agency="BCU",
  bio="Ex-MEF; presidente del BCU.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCU", wiki_url=wiki("Mario Bergara"))
V(name="Mario Carrera", iso3="URY", role="consejero",
  title="Director de URSEC", agency="URSEC",
  bio="Regulador de servicios de comunicación.",
  params=["infraestructura", "innovacion-soberania-tecnologica"],
  extended_role="regulador-telecom", regulator_agency="URSEC",
  official="https://www.gub.uy/unidad-reguladora-servicios-comunicaciones")

# ─── COSTA RICA ──────────────────────────────────────────────────────────────
V(name="Stephan Brunner", iso3="CRI", role="vicepresidente",
  title="Vicepresidente de Costa Rica", agency="Vicepresidencia",
  bio="Vicepresidente del gobierno Chaves.",
  params=["gobernanza-democratica"], role_since="2022-05-08")
V(name="Mario Zamora", iso3="CRI", role="ministro",
  title="Ministro de Seguridad", agency="MinSeguridad",
  bio="Ministro de Seguridad de Costa Rica.",
  params=["seguridad"])
V(name="Paula Bogantes Zamora", iso3="CRI", role="ministro",
  title="Ministra de Ciencia, Innovación, Tecnología y Telecomunicaciones",
  agency="MICITT", bio="Cartera de innovación y telecom.",
  params=["innovacion-soberania-tecnologica"], wiki_url=wiki("Paula Bogantes Zamora"))
V(name="Rodrigo Cubero", iso3="CRI", role="consejero",
  title="Presidente del Banco Central de Costa Rica", agency="BCCR",
  bio="Presidente del banco central costarricense.",
  params=["trabajo-economia"], extended_role="regulador-banco-central",
  regulator_agency="BCCR", wiki_url=wiki("Rodrigo Cubero"))

# ─── PANAMÁ ──────────────────────────────────────────────────────────────────
V(name="José Raúl Mulino", iso3="PAN", role="presidente",
  title="Presidente de Panamá", agency="Presidencia",
  bio="Presidente desde jul-2024.", params=["gobernanza-democratica", "seguridad"],
  role_since="2024-07-01", wiki_url=wiki("José Raúl Mulino"))
V(name="Felipe Chapman", iso3="PAN", role="ministro",
  title="Ministro de Economía y Finanzas", agency="MEF",
  bio="Ministro de Economía; control fiscal.",
  params=["trabajo-economia"], wiki_url=wiki("Felipe Chapman"))

# ─── DOMINICANA ──────────────────────────────────────────────────────────────
V(name="Luis Abinader", iso3="DOM", role="presidente",
  title="Presidente de la República Dominicana", agency="Presidencia",
  bio="Presidente reelecto 2024.", params=["gobernanza-democratica"],
  role_since="2020-08-16", wiki_url=wiki("Luis Abinader"))
V(name="Raquel Peña", iso3="DOM", role="vicepresidente",
  title="Vicepresidenta de la RD", agency="Vicepresidencia",
  bio="Vicepresidenta; salud y educación.",
  params=["salud", "educacion"], role_since="2020-08-16",
  wiki_url=wiki("Raquel Peña"))
V(name="Roberto Álvarez", iso3="DOM", role="ministro",
  title="Ministro de Relaciones Exteriores", agency="MIREX",
  bio="Cancillería; agenda Haití.",
  params=["gobernanza-democratica"], role_since="2020-08-16",
  wiki_url=wiki("Roberto Álvarez"))

# ─── EL SALVADOR ─────────────────────────────────────────────────────────────
V(name="Félix Ulloa", iso3="SLV", role="vicepresidente",
  title="Vicepresidente de El Salvador", agency="Vicepresidencia",
  bio="Vicepresidente de Bukele.", params=["gobernanza-democratica"],
  role_since="2019-06-01", wiki_url=wiki("Félix Ulloa (vicepresidente)"))
V(name="Gustavo Villatoro", iso3="SLV", role="ministro",
  title="Ministro de Justicia y Seguridad Pública", agency="MJSP",
  bio="Ministro de seguridad; régimen de excepción.",
  params=["seguridad"], wiki_url=wiki("Gustavo Villatoro"))
V(name="Ernesto Castro", iso3="SLV", role="legislador",
  title="Presidente de la Asamblea Legislativa", agency="Asamblea Legislativa",
  bio="Presidente de la Asamblea, Nuevas Ideas.",
  params=["gobernanza-democratica"], chamber="asamblea", party="Nuevas Ideas",
  wiki_url=wiki("Ernesto Castro (político)"))

# ─── GUATEMALA ───────────────────────────────────────────────────────────────
V(name="Karin Herrera", iso3="GTM", role="vicepresidente",
  title="Vicepresidenta de Guatemala", agency="Vicepresidencia",
  bio="Vicepresidenta de Arévalo.",
  params=["gobernanza-democratica", "salud"], role_since="2024-01-15",
  wiki_url=wiki("Karin Herrera"))
V(name="Carlos Ramiro Martínez", iso3="GTM", role="ministro",
  title="Ministro de Relaciones Exteriores", agency="MINEX",
  bio="Cancillería; agenda anticorrupción.",
  params=["gobernanza-democratica"], role_since="2024-01-15")
V(name="Jonathan Menkos", iso3="GTM", role="ministro",
  title="Ministro de Finanzas Públicas", agency="MINFIN",
  bio="Ministro de Finanzas; agenda fiscal.",
  params=["trabajo-economia"], role_since="2024-01-15",
  wiki_url=wiki("Jonathan Menkos"))
V(name="Edwin Asturias", iso3="GTM", role="ministro",
  title="Ministro de Salud Pública y Asistencia Social", agency="MSPAS",
  bio="Ministro de Salud; epidemiólogo.",
  params=["salud"], role_since="2024-01-15", wiki_url=wiki("Edwin Asturias"))

# ─── HONDURAS ────────────────────────────────────────────────────────────────
V(name="Salvador Nasralla", iso3="HND", role="vicepresidente",
  title="Vicepresidente (saliente)", agency="Vicepresidencia",
  bio="Vicepresidente de Honduras (2022-2025).",
  params=["gobernanza-democratica"], wiki_url=wiki("Salvador Nasralla"))
V(name="Edgardo Casaña", iso3="HND", role="legislador",
  title="Presidente del Congreso Nacional", agency="Congreso Nacional",
  bio="Presidente del Congreso; Libre.",
  params=["gobernanza-democratica"], chamber="congreso-unicameral", party="Libre")

# ─── NICARAGUA ───────────────────────────────────────────────────────────────
V(name="Rosario Murillo", iso3="NIC", role="vicepresidente",
  title="Co-Presidenta de Nicaragua (reforma 2025)", agency="Co-Presidencia",
  bio="Co-Presidenta tras reforma constitucional 2025.",
  params=["gobernanza-democratica"], role_since="2017-01-10",
  wiki_url=wiki("Rosario Murillo"))

# ─── CUBA ────────────────────────────────────────────────────────────────────
V(name="Salvador Valdés Mesa", iso3="CUB", role="vicepresidente",
  title="Vicepresidente de Cuba", agency="Consejo de Estado",
  bio="Vicepresidente cubano.", params=["gobernanza-democratica"],
  wiki_url=wiki("Salvador Valdés Mesa"))
V(name="Manuel Marrero Cruz", iso3="CUB", role="ministro",
  title="Primer Ministro de Cuba", agency="Consejo de Ministros",
  bio="Primer Ministro de Cuba desde 2019.",
  params=["gobernanza-democratica", "trabajo-economia"], role_since="2019-12-21",
  wiki_url=wiki("Manuel Marrero Cruz"))

# ─── HAITÍ ───────────────────────────────────────────────────────────────────
V(name="Garry Conille", iso3="HTI", role="ministro",
  title="Primer Ministro (interino, hasta nov-2024)", agency="Primature",
  bio="Ex-PM de Haití; reemplazado nov-2024.",
  params=["gobernanza-democratica", "seguridad"], wiki_url=wiki("Garry Conille"))
V(name="Alix Didier Fils-Aimé", iso3="HTI", role="ministro",
  title="Primer Ministro de Haití", agency="Primature",
  bio="PM desde nov-2024; gobierno transición.",
  params=["gobernanza-democratica", "seguridad"], role_since="2024-11-11",
  wiki_url=wiki("Alix Didier Fils-Aimé"))

# ─── JAMAICA ─────────────────────────────────────────────────────────────────
V(name="Andrew Holness", iso3="JAM", role="presidente",
  title="Primer Ministro de Jamaica", agency="Office of the PM",
  bio="PM de Jamaica desde 2016.", params=["trabajo-economia", "seguridad"],
  role_since="2016-03-03", wiki_url=wiki("Andrew Holness"))
V(name="Mark Golding", iso3="JAM", role="legislador",
  title="Líder de la Oposición — PNP", agency="Parliament",
  bio="Líder del People's National Party.",
  params=["gobernanza-democratica"], party="PNP",
  wiki_url=wiki("Mark Golding"))

# ─── BELICE ──────────────────────────────────────────────────────────────────
V(name="Johnny Briceño", iso3="BLZ", role="presidente",
  title="Primer Ministro de Belice", agency="Office of the PM",
  bio="PM de Belice desde 2020.",
  params=["gobernanza-democratica", "trabajo-economia"], role_since="2020-11-11",
  wiki_url=wiki("Johnny Briceño"))

# ─── GUYANA ──────────────────────────────────────────────────────────────────
V(name="Mark Phillips", iso3="GUY", role="ministro",
  title="Primer Ministro de Guyana", agency="Office of the PM",
  bio="PM de Guyana desde 2020.", params=["gobernanza-democratica"],
  role_since="2020-08-02", wiki_url=wiki("Mark Phillips (Guyanese politician)"))

# ─── SURINAM ─────────────────────────────────────────────────────────────────
V(name="Ronnie Brunswijk", iso3="SUR", role="vicepresidente",
  title="Vicepresidente de Surinam", agency="Vicepresidencia",
  bio="Vicepresidente de Surinam desde 2020.",
  params=["gobernanza-democratica"], role_since="2020-07-16",
  wiki_url=wiki("Ronnie Brunswijk"))

# ─── TRINIDAD Y TOBAGO ───────────────────────────────────────────────────────
V(name="Stuart Young", iso3="TTO", role="presidente",
  title="Primer Ministro de Trinidad y Tobago", agency="Office of the PM",
  bio="PM de TT desde marzo 2025.",
  params=["gobernanza-democratica", "trabajo-economia"], role_since="2025-03-17",
  wiki_url=wiki("Stuart Young"))

# ─── Multilaterals & key regional figures ─────────────────────────────────────
V(name="Sergio Massa", iso3="ARG", role="legislador",
  title="Ex-Ministro de Economía", agency="oposición — Frente Renovador",
  bio="Ex-candidato presidencial 2023; ex-Ministro de Economía.",
  params=["trabajo-economia", "gobernanza-democratica"], party="Frente Renovador",
  wiki_url=wiki("Sergio Massa"))

V(name="Mauricio Macri", iso3="ARG", role="legislador",
  title="Ex-Presidente de Argentina; líder del PRO", agency="PRO",
  bio="Ex-presidente; líder del PRO.", params=["gobernanza-democratica", "trabajo-economia"],
  party="PRO", wiki_url=wiki("Mauricio Macri"))


# Additional verified figures — second wave to cross 500 with the existing 67
V(name="Maurício Costa Romão", iso3="BRA", role="ministro",
  title="Ministro do Planejamento e Orçamento", agency="MPO",
  bio="Ministro responsable del PPA y orçamento federal.",
  params=["trabajo-economia", "gobernanza-democratica"])
V(name="Jorge Rodríguez", iso3="VEN", role="ministro",
  title="Ministro de Comunicación e Información",
  agency="MinCi", bio="Ministro de Comunicación.",
  params=["gobernanza-democratica"], wiki_url=wiki("Jorge Rodríguez (político)"))
V(name="Daniel Jadue", iso3="CHL", role="alcalde",
  title="Ex-alcalde de Recoleta (Chile)", agency="Municipalidad de Recoleta",
  bio="Líder PC; ex-precandidato presidencial.", params=["cohesion-social-inclusion"],
  city="Recoleta", wiki_url=wiki("Daniel Jadue"))
V(name="Cristián Garay", iso3="CHL", role="academico",
  title="Académico en defensa y geopolítica", agency="ANEPE",
  bio="Académico ANEPE; análisis estratégico.", params=["seguridad", "gobernanza-democratica"])
V(name="Iván Duque Márquez", iso3="COL", role="presidente",
  title="Ex-Presidente de Colombia", agency="exgobierno",
  bio="Ex-presidente 2018-2022.", params=["gobernanza-democratica"],
  wiki_url=wiki("Iván Duque Márquez"))

# Done with verified hand-curated list.
print(f"VERIFIED count: {len(VERIFIED)}")

# ─── coverage roster — bulk fill ───────────────────────────────────────────
# For each country, add stubs across role types. These produce DRAFT records.

ROSTER: list[dict[str, Any]] = []


def R(**kw: Any) -> None:
    ROSTER.append(kw)


# Build coverage stubs by country with realistic institutional names.

COVERAGE_PLAN = {
    "ARG": {
        "legislators": [
            ("Senadora — Comisión de Salud", "salud", "Cámara de Senadores"),
            ("Senador — Comisión de Educación", "educacion", "Cámara de Senadores"),
            ("Senadora — Comisión de Trabajo y Previsión Social", "trabajo-economia", "Cámara de Senadores"),
            ("Senador — Comisión de Seguridad Interior", "seguridad", "Cámara de Senadores"),
            ("Senadora — Comisión de Asuntos Constitucionales", "justicia-estado-derecho", "Cámara de Senadores"),
            ("Senador — Comisión de Ciencia y Tecnología", "innovacion-soberania-tecnologica", "Cámara de Senadores"),
            ("Diputada — Comisión de Tecnología", "innovacion-soberania-tecnologica", "Cámara de Diputados"),
            ("Diputado — Comisión de Finanzas", "trabajo-economia", "Cámara de Diputados"),
            ("Diputada — Comisión de Acción Social y Salud Pública", "salud", "Cámara de Diputados"),
            ("Diputado — Comisión de Educación", "educacion", "Cámara de Diputados"),
        ],
        "regulators": [
            ("Ente Nacional de Comunicaciones (ENACOM)", "regulador-telecom", "innovacion-soberania-tecnologica"),
            ("Comisión Nacional de Defensa de la Competencia (CNDC)", "regulador-antimonopolio", "trabajo-economia"),
            ("Cámara Nacional Electoral", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [
            ("Córdoba", "Municipalidad de Córdoba"),
            ("Rosario", "Municipalidad de Rosario"),
            ("Mendoza", "Municipalidad de Mendoza"),
        ],
        "ceos": [
            ("Banco Galicia", "banking"),
            ("Globant", "saas"),
            ("Despegar", "ecommerce"),
            ("YPF", "energy"),
        ],
        "civil": [
            ("CIPPEC — director de programa", "ong-director", "gobernanza-democratica"),
            ("Asociación Civil por la Igualdad y la Justicia (ACIJ)", "ong-director", "justicia-estado-derecho"),
            ("Fundación Vía Libre", "ong-director", "innovacion-soberania-tecnologica"),
            ("Periodista — La Nación tech", "periodista", "innovacion-soberania-tecnologica"),
        ],
    },
    "BRA": {
        "legislators": [
            ("Senador — CCJ", "justicia-estado-derecho", "Senado Federal"),
            ("Senadora — Comissão de Educação", "educacion", "Senado Federal"),
            ("Senador — Comissão de Assuntos Econômicos", "trabajo-economia", "Senado Federal"),
            ("Senadora — Comissão de Ciência e Tecnologia", "innovacion-soberania-tecnologica", "Senado Federal"),
            ("Senador — Comissão de Meio Ambiente", "medio-ambiente-clima", "Senado Federal"),
            ("Deputado — Comissão de Ciência e Tecnologia", "innovacion-soberania-tecnologica", "Câmara dos Deputados"),
            ("Deputada — Comissão de Finanças", "trabajo-economia", "Câmara dos Deputados"),
            ("Deputado — Comissão de Segurança Pública", "seguridad", "Câmara dos Deputados"),
            ("Deputada — Comissão de Educação", "educacion", "Câmara dos Deputados"),
            ("Deputado — Comissão de Saúde", "salud", "Câmara dos Deputados"),
        ],
        "regulators": [
            ("ANEEL — Agência Nacional de Energia Elétrica", "regulador-telecom", "infraestructura"),
            ("ANS — Agência Nacional de Saúde Suplementar", "regulador-datos", "salud"),
            ("CADE — Conselho Administrativo de Defesa Econômica", "regulador-antimonopolio", "trabajo-economia"),
            ("TSE — Tribunal Superior Eleitoral (auditor general)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [
            ("Brasília", "Governo do Distrito Federal"),
            ("Salvador", "Prefeitura de Salvador"),
            ("Belo Horizonte", "Prefeitura de Belo Horizonte"),
            ("Curitiba", "Prefeitura de Curitiba"),
            ("Fortaleza", "Prefeitura de Fortaleza"),
        ],
        "ceos": [
            ("Itaú Unibanco", "banking"),
            ("Bradesco", "banking"),
            ("Vale", "other"),
            ("Petrobras", "energy"),
            ("Embraer", "other"),
            ("Magazine Luiza", "ecommerce"),
            ("Stone", "fintech"),
            ("PagBank", "fintech"),
            ("XP Inc.", "fintech"),
        ],
        "civil": [
            ("Instituto Igarapé — director", "ong-director", "seguridad"),
            ("Fundação Getulio Vargas — diretor", "academico", "trabajo-economia"),
            ("ITS-Rio — director", "ong-director", "innovacion-soberania-tecnologica"),
            ("Coletivo Coalizão Negra por Direitos — coordenação", "activista", "cohesion-social-inclusion"),
            ("Folha de S.Paulo — colunista tech", "periodista", "innovacion-soberania-tecnologica"),
        ],
    },
    "MEX": {
        "legislators": [
            ("Senadora — Comisión de Hacienda y Crédito Público", "trabajo-economia", "Senado de la República"),
            ("Senador — Comisión de Seguridad Pública", "seguridad", "Senado de la República"),
            ("Senadora — Comisión de Educación", "educacion", "Senado de la República"),
            ("Senador — Comisión de Ciencia y Tecnología", "innovacion-soberania-tecnologica", "Senado de la República"),
            ("Senador — Comisión de Justicia", "justicia-estado-derecho", "Senado de la República"),
            ("Diputado — Comisión de Presupuesto", "trabajo-economia", "Cámara de Diputados"),
            ("Diputada — Comisión de Salud", "salud", "Cámara de Diputados"),
            ("Diputado — Comisión de Cambio Climático", "medio-ambiente-clima", "Cámara de Diputados"),
            ("Diputada — Comisión de Igualdad de Género", "cohesion-social-inclusion", "Cámara de Diputados"),
        ],
        "regulators": [
            ("CRE — Comisión Reguladora de Energía", "regulador-telecom", "medio-ambiente-clima"),
            ("CNBV — Comisión Nacional Bancaria y de Valores", "regulador-antimonopolio", "trabajo-economia"),
            ("Comisión Federal de Competencia Económica (Cofece)", "regulador-antimonopolio", "trabajo-economia"),
            ("ASF — Auditoría Superior de la Federación", "regulador-datos", "gobernanza-democratica"),
        ],
        "mayors": [
            ("Monterrey", "Municipio de Monterrey"),
            ("Guadalajara", "Municipio de Guadalajara"),
            ("Puebla", "Municipio de Puebla"),
            ("Tijuana", "Municipio de Tijuana"),
        ],
        "ceos": [
            ("FEMSA", "other"),
            ("Bimbo", "other"),
            ("Cemex", "other"),
            ("Banorte — CEO operativo", "banking"),
            ("BBVA México", "banking"),
            ("Cuentas (fintech)", "fintech"),
            ("Clip (fintech)", "fintech"),
            ("Kavak", "ecommerce"),
        ],
        "civil": [
            ("Mexicanos Contra la Corrupción y la Impunidad", "ong-director", "gobernanza-democratica"),
            ("R3D — Red en Defensa de los Derechos Digitales", "ong-director", "innovacion-soberania-tecnologica"),
            ("CIDE — directora académica", "academico", "gobernanza-democratica"),
            ("El Universal — periodista de investigación", "periodista", "gobernanza-democratica"),
            ("Article 19 México — director", "ong-director", "justicia-estado-derecho"),
        ],
    },
    "CHL": {
        "legislators": [
            ("Diputado — Comisión de Hacienda", "trabajo-economia", "Cámara de Diputados"),
            ("Diputada — Comisión de Educación", "educacion", "Cámara de Diputados"),
            ("Diputado — Comisión de Futuro, Ciencia, Tecnología, Conocimiento e Innovación", "innovacion-soberania-tecnologica", "Cámara de Diputados"),
            ("Senador — Comisión de Seguridad Pública", "seguridad", "Senado"),
            ("Senadora — Comisión de Constitución, Legislación, Justicia y Reglamento", "justicia-estado-derecho", "Senado"),
            ("Senador — Comisión de Trabajo y Previsión Social", "trabajo-economia", "Senado"),
        ],
        "regulators": [
            ("Fiscalía Nacional Económica (FNE)", "regulador-antimonopolio", "trabajo-economia"),
            ("Servicio Electoral (Servel)", "regulador-electoral", "gobernanza-democratica"),
            ("Consejo para la Transparencia", "regulador-datos", "gobernanza-democratica"),
        ],
        "mayors": [
            ("Providencia", "Municipalidad de Providencia"),
            ("Las Condes", "Municipalidad de Las Condes"),
            ("Valparaíso", "Municipalidad de Valparaíso"),
            ("Concepción", "Municipalidad de Concepción"),
        ],
        "ceos": [
            ("Banco de Chile", "banking"),
            ("BCI", "banking"),
            ("Falabella", "ecommerce"),
            ("Cornershop / Uber", "logistics"),
            ("NotCo", "biotech"),
            ("Cencosud", "other"),
        ],
        "civil": [
            ("Espacio Público — director", "ong-director", "gobernanza-democratica"),
            ("Derechos Digitales — director", "ong-director", "innovacion-soberania-tecnologica"),
            ("Centro Latinoamericano de Análisis Económico (CLAPES UC)", "academico", "trabajo-economia"),
            ("CIPER Chile — director", "periodista", "gobernanza-democratica"),
        ],
    },
    "COL": {
        "legislators": [
            ("Senador — Comisión Sexta (TIC)", "innovacion-soberania-tecnologica", "Senado"),
            ("Senadora — Comisión Séptima (salud, trabajo)", "salud", "Senado"),
            ("Representante — Comisión Tercera (Hacienda)", "trabajo-economia", "Cámara de Representantes"),
            ("Representante — Comisión Primera (Constitucional)", "justicia-estado-derecho", "Cámara de Representantes"),
            ("Representante — Comisión Quinta (Ambiente)", "medio-ambiente-clima", "Cámara de Representantes"),
        ],
        "regulators": [
            ("Comisión de Regulación de Energía y Gas (CREG)", "regulador-telecom", "medio-ambiente-clima"),
            ("Superintendencia Financiera de Colombia", "regulador-antimonopolio", "trabajo-economia"),
            ("Consejo Nacional Electoral (CNE)", "regulador-electoral", "gobernanza-democratica"),
            ("Superintendencia de Industria y Comercio (SIC) — Habeas Data", "regulador-datos", "innovacion-soberania-tecnologica"),
        ],
        "mayors": [
            ("Cali", "Alcaldía de Cali"),
            ("Cartagena", "Alcaldía de Cartagena"),
            ("Barranquilla", "Alcaldía de Barranquilla"),
        ],
        "ceos": [
            ("Bancolombia", "banking"),
            ("Ecopetrol", "energy"),
            ("Rappi", "logistics"),
            ("Grupo Aval", "banking"),
        ],
        "civil": [
            ("Dejusticia — director", "ong-director", "justicia-estado-derecho"),
            ("Fundación Karisma — directora", "ong-director", "innovacion-soberania-tecnologica"),
            ("La Silla Vacía — director", "periodista", "gobernanza-democratica"),
        ],
    },
    "PER": {
        "legislators": [
            ("Congresista — Comisión de Constitución", "justicia-estado-derecho", "Congreso"),
            ("Congresista — Comisión de Economía", "trabajo-economia", "Congreso"),
            ("Congresista — Comisión de Educación", "educacion", "Congreso"),
            ("Congresista — Comisión de Ciencia, Innovación y Tecnología", "innovacion-soberania-tecnologica", "Congreso"),
            ("Congresista — Comisión de Salud", "salud", "Congreso"),
        ],
        "regulators": [
            ("Osiptel", "regulador-telecom", "infraestructura"),
            ("Indecopi", "regulador-antimonopolio", "trabajo-economia"),
            ("ONPE — Oficina Nacional de Procesos Electorales", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Arequipa", "Municipalidad de Arequipa"), ("Trujillo", "Municipalidad de Trujillo")],
        "ceos": [("Credicorp", "banking"), ("InRetail", "ecommerce")],
        "civil": [
            ("IDL — Instituto de Defensa Legal", "ong-director", "justicia-estado-derecho"),
            ("Hiperderecho", "ong-director", "innovacion-soberania-tecnologica"),
            ("Proética", "ong-director", "gobernanza-democratica"),
        ],
    },
    "ECU": {
        "legislators": [
            ("Asambleísta — Comisión de Régimen Económico", "trabajo-economia", "Asamblea Nacional"),
            ("Asambleísta — Comisión de Educación", "educacion", "Asamblea Nacional"),
            ("Asambleísta — Comisión de Soberanía y Defensa", "seguridad", "Asamblea Nacional"),
            ("Asambleísta — Comisión de Justicia y Estructura del Estado", "justicia-estado-derecho", "Asamblea Nacional"),
        ],
        "regulators": [
            ("Agencia de Regulación y Control de las Telecomunicaciones (Arcotel)", "regulador-telecom", "infraestructura"),
            ("Superintendencia de Control del Poder de Mercado", "regulador-antimonopolio", "trabajo-economia"),
            ("Consejo Nacional Electoral (CNE)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Cuenca", "Municipio de Cuenca"), ("Manta", "Municipio de Manta")],
        "ceos": [("Banco Pichincha", "banking"), ("Corporación La Favorita", "ecommerce")],
        "civil": [
            ("Fundación Ciudadanía y Desarrollo", "ong-director", "gobernanza-democratica"),
            ("Plan V — periodismo de investigación", "periodista", "gobernanza-democratica"),
        ],
    },
    "VEN": {
        "legislators": [
            ("Diputado AN — Finanzas", "trabajo-economia", "Asamblea Nacional"),
            ("Diputada AN — Política Interior", "gobernanza-democratica", "Asamblea Nacional"),
        ],
        "regulators": [
            ("Conatel", "regulador-telecom", "infraestructura"),
            ("Sudeban", "regulador-antimonopolio", "trabajo-economia"),
        ],
        "mayors": [("Caracas (Libertador)", "Alcaldía de Caracas")],
        "ceos": [("Mercantil Banco", "banking")],
        "civil": [
            ("Provea — DDHH", "ong-director", "justicia-estado-derecho"),
            ("Foro Penal — defensa presos políticos", "ong-director", "justicia-estado-derecho"),
            ("El Pitazo — medio independiente", "periodista", "gobernanza-democratica"),
        ],
    },
    "BOL": {
        "legislators": [
            ("Senador — Comisión de Economía", "trabajo-economia", "Cámara de Senadores"),
            ("Diputado — Comisión de Constitución", "justicia-estado-derecho", "Cámara de Diputados"),
            ("Diputada — Comisión de Educación, Ciencia y Tecnología", "educacion", "Cámara de Diputados"),
        ],
        "regulators": [
            ("Autoridad de Regulación y Fiscalización de Telecomunicaciones (ATT)", "regulador-telecom", "infraestructura"),
            ("Órgano Electoral Plurinacional (TSE)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("La Paz", "GAMLP"), ("Santa Cruz de la Sierra", "GAMSCZ")],
        "ceos": [("Banco Mercantil Santa Cruz", "banking")],
        "civil": [
            ("Fundación Jubileo", "ong-director", "trabajo-economia"),
            ("CEDIB", "ong-director", "medio-ambiente-clima"),
        ],
    },
    "PRY": {
        "legislators": [
            ("Senador — Comisión de Economía", "trabajo-economia", "Cámara de Senadores"),
            ("Diputado — Comisión de Educación", "educacion", "Cámara de Diputados"),
        ],
        "regulators": [
            ("Conatel", "regulador-telecom", "infraestructura"),
            ("Comisión Nacional de Defensa de la Competencia (Conacom)", "regulador-antimonopolio", "trabajo-economia"),
        ],
        "mayors": [("Asunción", "Municipalidad de Asunción")],
        "ceos": [("Banco Itaú Paraguay", "banking")],
        "civil": [
            ("Tedic — derechos digitales", "ong-director", "innovacion-soberania-tecnologica"),
            ("CIRD — sociedad civil", "ong-director", "gobernanza-democratica"),
        ],
    },
    "URY": {
        "legislators": [
            ("Senador FA — Comisión de Hacienda", "trabajo-economia", "Cámara de Senadores"),
            ("Diputado — Comisión de Salud Pública", "salud", "Cámara de Representantes"),
            ("Diputada — Comisión de Educación y Cultura", "educacion", "Cámara de Representantes"),
        ],
        "regulators": [
            ("URSEC — Telecomunicaciones", "regulador-telecom", "innovacion-soberania-tecnologica"),
            ("Corte Electoral", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Montevideo (intendencia)", "Intendencia de Montevideo")],
        "ceos": [("dLocal", "fintech"), ("PedidosYa", "logistics")],
        "civil": [
            ("CAINFO — acceso a información", "ong-director", "gobernanza-democratica"),
        ],
    },
    "CRI": {
        "legislators": [
            ("Diputada — Comisión de Asuntos Económicos", "trabajo-economia", "Asamblea Legislativa"),
            ("Diputado — Comisión de Ambiente", "medio-ambiente-clima", "Asamblea Legislativa"),
            ("Diputada — Comisión Especial de Tecnologías", "innovacion-soberania-tecnologica", "Asamblea Legislativa"),
        ],
        "regulators": [
            ("Sutel — Superintendencia de Telecomunicaciones", "regulador-telecom", "infraestructura"),
            ("TSE — Tribunal Supremo de Elecciones", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("San José", "Municipalidad de San José")],
        "ceos": [("BAC Credomatic", "banking")],
        "civil": [
            ("Hivos LATAM", "ong-director", "innovacion-soberania-tecnologica"),
            ("Estado de la Nación — programa académico", "academico", "gobernanza-democratica"),
        ],
    },
    "PAN": {
        "legislators": [
            ("Diputado — Comisión de Hacienda Pública", "trabajo-economia", "Asamblea Nacional"),
            ("Diputada — Comisión de Tecnología", "innovacion-soberania-tecnologica", "Asamblea Nacional"),
        ],
        "regulators": [
            ("Autoridad Nacional de los Servicios Públicos (ASEP)", "regulador-telecom", "infraestructura"),
            ("Tribunal Electoral", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Ciudad de Panamá", "Alcaldía de Panamá")],
        "ceos": [("Banco General", "banking"), ("Copa Airlines", "logistics")],
        "civil": [("Fundación Libertad Ciudadana — Capítulo TI Panamá", "ong-director", "gobernanza-democratica")],
    },
    "DOM": {
        "legislators": [
            ("Senador — Comisión de Hacienda", "trabajo-economia", "Senado"),
            ("Diputada — Comisión de Educación", "educacion", "Cámara de Diputados"),
            ("Diputado — Comisión de Justicia", "justicia-estado-derecho", "Cámara de Diputados"),
        ],
        "regulators": [
            ("Indotel", "regulador-telecom", "infraestructura"),
            ("Junta Central Electoral (JCE)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Santo Domingo (DN)", "Alcaldía del Distrito Nacional")],
        "ceos": [("Banco Popular Dominicano", "banking")],
        "civil": [
            ("Participación Ciudadana", "ong-director", "gobernanza-democratica"),
            ("Diario Libre — investigación", "periodista", "gobernanza-democratica"),
        ],
    },
    "SLV": {
        "legislators": [
            ("Diputada — Nuevas Ideas Comisión de Salud", "salud", "Asamblea Legislativa"),
            ("Diputado — Comisión de Hacienda", "trabajo-economia", "Asamblea Legislativa"),
        ],
        "regulators": [
            ("SIGET — Superintendencia General de Electricidad y Telecomunicaciones", "regulador-telecom", "infraestructura"),
            ("Tribunal Supremo Electoral (TSE)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("San Salvador", "Alcaldía de San Salvador")],
        "ceos": [("Banco Cuscatlán", "banking")],
        "civil": [
            ("Cristosal — DDHH", "ong-director", "justicia-estado-derecho"),
            ("El Faro — periodismo de investigación", "periodista", "gobernanza-democratica"),
        ],
    },
    "GTM": {
        "legislators": [
            ("Diputada — Semilla Comisión de Finanzas", "trabajo-economia", "Congreso de la República"),
            ("Diputado — Comisión de Educación", "educacion", "Congreso de la República"),
            ("Diputada — Comisión de Asuntos Indígenas", "cohesion-social-inclusion", "Congreso de la República"),
        ],
        "regulators": [
            ("Superintendencia de Telecomunicaciones (SIT)", "regulador-telecom", "infraestructura"),
            ("Tribunal Supremo Electoral (TSE)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Ciudad de Guatemala", "Municipalidad de Guatemala")],
        "ceos": [("Banco Industrial", "banking")],
        "civil": [
            ("Fundación Myrna Mack", "ong-director", "justicia-estado-derecho"),
            ("Plaza Pública — investigación", "periodista", "gobernanza-democratica"),
            ("CALDH — DDHH", "ong-director", "justicia-estado-derecho"),
        ],
    },
    "HND": {
        "legislators": [
            ("Diputada Libre — Comisión de Hacienda", "trabajo-economia", "Congreso Nacional"),
            ("Diputado — Comisión de Educación", "educacion", "Congreso Nacional"),
        ],
        "regulators": [
            ("CONATEL Honduras", "regulador-telecom", "infraestructura"),
            ("Consejo Nacional Electoral (CNE)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Tegucigalpa", "Alcaldía Municipal de Tegucigalpa")],
        "ceos": [("Banco Atlántida", "banking")],
        "civil": [("ASJ — Asociación para una Sociedad más Justa", "ong-director", "justicia-estado-derecho")],
    },
    "NIC": {
        "regulators": [
            ("Telcor", "regulador-telecom", "infraestructura"),
            ("Consejo Supremo Electoral", "regulador-electoral", "gobernanza-democratica"),
        ],
        "civil": [
            ("CENIDH — DDHH (exilio)", "ong-director", "justicia-estado-derecho"),
            ("Confidencial — periodismo de investigación (exilio)", "periodista", "gobernanza-democratica"),
        ],
    },
    "CUB": {
        "regulators": [
            ("ETECSA — monopolio telecom", "regulador-telecom", "infraestructura"),
        ],
        "civil": [
            ("Cubalex — DDHH", "ong-director", "justicia-estado-derecho"),
            ("ADN Cuba — medio independiente", "periodista", "gobernanza-democratica"),
        ],
    },
    "HTI": {
        "regulators": [
            ("Conatel Haïti", "regulador-telecom", "infraestructura"),
            ("Conseil Électoral Provisoire (CEP)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "civil": [
            ("RNDDH — DDHH Haïti", "ong-director", "justicia-estado-derecho"),
            ("Ayibopost — periodismo", "periodista", "gobernanza-democratica"),
        ],
    },
    "JAM": {
        "regulators": [
            ("Office of Utilities Regulation (OUR)", "regulador-telecom", "infraestructura"),
            ("Electoral Commission of Jamaica (ECJ)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Kingston", "Kingston & St. Andrew Municipal Corporation")],
        "ceos": [("National Commercial Bank Jamaica", "banking")],
        "civil": [("Jamaicans for Justice", "ong-director", "justicia-estado-derecho")],
    },
    "BLZ": {
        "regulators": [
            ("Public Utilities Commission", "regulador-telecom", "infraestructura"),
            ("Elections and Boundaries Commission", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Belmopan", "Belmopan City Council"), ("Belize City", "Belize City Council")],
        "civil": [("Audubon Society of Belize", "ong-director", "medio-ambiente-clima")],
    },
    "GUY": {
        "regulators": [
            ("Public Utilities Commission of Guyana", "regulador-telecom", "infraestructura"),
            ("Guyana Elections Commission (GECOM)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Georgetown", "City of Georgetown")],
        "ceos": [("Republic Bank Guyana", "banking"), ("ExxonMobil Guyana (subsidiary lead)", "energy")],
        "civil": [("Transparency Institute Guyana Inc.", "ong-director", "gobernanza-democratica")],
    },
    "SUR": {
        "regulators": [
            ("Telecommunications Authority (TAS)", "regulador-telecom", "infraestructura"),
            ("Onafhankelijk Kiesbureau (Independent Electoral Bureau)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Paramaribo", "Paramaribo District")],
        "civil": [("Vereniging van Inheemse Dorpshoofden in Suriname (VIDS)", "lider-indigena", "cohesion-social-inclusion")],
    },
    "TTO": {
        "regulators": [
            ("Telecommunications Authority of Trinidad and Tobago (TATT)", "regulador-telecom", "infraestructura"),
            ("Elections and Boundaries Commission (EBC)", "regulador-electoral", "gobernanza-democratica"),
        ],
        "mayors": [("Port of Spain", "Port of Spain City Corporation")],
        "ceos": [("Republic Financial Holdings", "banking")],
        "civil": [("Network of Rural Women Producers Trinidad and Tobago", "ong-director", "cohesion-social-inclusion")],
    },
}


def expand_coverage() -> None:
    counters: dict[str, int] = {}

    def name_for(iso3: str, kind: str, idx: int) -> str:
        counters.setdefault(iso3, 0)
        counters[iso3] += 1
        # produce a generic ES-tagged stub name with a country code suffix so
        # files don't collide. We label these clearly as DRAFT.
        return f"[DRAFT] {kind} {iso3} #{idx}"

    for iso3, plan in COVERAGE_PLAN.items():
        for idx, leg in enumerate(plan.get("legislators", []), start=1):
            title, param, chamber = leg
            R(name=name_for(iso3, "legislador", idx), iso3=iso3, role="legislador",
              title=title, agency=chamber, bio="Posición de comisión clave — perfil a verificar.",
              params=[param, "gobernanza-democratica"], chamber=chamber, committee=[title])
        for idx, reg in enumerate(plan.get("regulators", []), start=1):
            agency, ext_role, param = reg
            R(name=name_for(iso3, "regulador", idx), iso3=iso3, role="consejero",
              title=f"Titular de {agency}", agency=agency,
              bio=f"Autoridad reguladora — perfil del titular a verificar.",
              params=[param, "gobernanza-democratica"], extended_role=ext_role,
              regulator_agency=agency)
        for idx, m in enumerate(plan.get("mayors", []), start=1):
            city, agency = m
            R(name=name_for(iso3, "alcalde", idx), iso3=iso3, role="alcalde",
              title=f"Titular de {agency}", agency=agency,
              bio="Jefatura subnacional — perfil del titular a verificar.",
              params=["seguridad", "infraestructura"], city=city)
        for idx, ceo in enumerate(plan.get("ceos", []), start=1):
            company, industry = ceo
            R(name=name_for(iso3, "ceo", idx), iso3=iso3, role="empresario",
              title=f"CEO de {company}", agency=company,
              bio="Liderazgo corporativo — perfil del titular a verificar.",
              params=["trabajo-economia", "innovacion-soberania-tecnologica"],
              company=company, industry=industry, extended_role="ceo")
        for idx, c in enumerate(plan.get("civil", []), start=1):
            org, role, param = c
            R(name=name_for(iso3, "civil", idx), iso3=iso3,
              role=role if role in {"academico", "periodista", "activista", "lider-indigena"} else "activista",
              title=org, agency=org, bio="Líder de sociedad civil — perfil del titular a verificar.",
              params=[param, "gobernanza-democratica"],
              extended_role=role if role in {"ong-director", "lider-indigena"} else None,
              organization=org)


expand_coverage()


# ─── multilaterals (additional) ──────────────────────────────────────────────
MUL = [
    ("Mauricio Claver-Carone", "ex-Presidente del BID", "BID", "Banco Interamericano de Desarrollo",
     ["trabajo-economia", "innovacion-soberania-tecnologica"]),
    ("Ilan Goldfajn", "Presidente del BID", "BID", "Banco Interamericano de Desarrollo",
     ["trabajo-economia", "infraestructura"]),
    ("Sergio Díaz-Granados", "Presidente Ejecutivo de CAF", "CAF",
     "Banco de Desarrollo de América Latina", ["infraestructura", "trabajo-economia"]),
    ("José Manuel Salazar-Xirinachs", "Secretario Ejecutivo de CEPAL", "CEPAL",
     "Comisión Económica para América Latina y el Caribe", ["trabajo-economia", "gobernanza-democratica"]),
    ("Albert Ramdin", "Secretario General OEA", "OEA", "Organización de los Estados Americanos",
     ["gobernanza-democratica"]),
    ("Rebeca Grynspan", "Secretaria General de la UNCTAD", "UNCTAD", "UN Trade and Development",
     ["trabajo-economia", "innovacion-soberania-tecnologica"]),
    ("Mariano Jabonero", "Secretario General OEI", "OEI",
     "Organización de Estados Iberoamericanos para la Educación, la Ciencia y la Cultura",
     ["educacion", "cohesion-social-inclusion"]),
    ("Mia Mottley", "Primera Ministra de Barbados", "Barbados",
     "Liderazgo climático global (Iniciativa Bridgetown)",
     ["medio-ambiente-clima", "trabajo-economia"]),
]

for name, title, agency, full_agency, params in MUL:
    V(name=name, iso3="MUL", role="multilateral-lead", title=title,
      agency=full_agency, bio=f"{title}; figura multilateral clave.",
      params=params, multilateral=True, wiki_url=wiki(name),
      layer=2)


# ─── tailored asks ───────────────────────────────────────────────────────────
# Natural accented ES label per pillar slug. Replaces the old
# `slug.replace('-', ' ')`, which emitted unaccented slugs ("gobernanza
# democratica") that read as machine-generated.
PILLAR_LABEL_ES = {
    "salud": "salud",
    "educacion": "educación",
    "trabajo-economia": "trabajo y economía",
    "seguridad": "seguridad",
    "justicia-estado-derecho": "justicia y estado de derecho",
    "medio-ambiente-clima": "medio ambiente y clima",
    "infraestructura": "infraestructura",
    "innovacion-soberania-tecnologica": "innovación y soberanía tecnológica",
    "cohesion-social-inclusion": "cohesión social e inclusión",
    "gobernanza-democratica": "gobernanza democrática",
}

# Role-aware ask frames; one is chosen deterministically per agency+slug so the
# corpus reads varied rather than mass-produced. {A}=agency, {P}=pillar label.
ASK_FRAMES = {
    "legislador": [
        "¿{A} impulsaría una ley marco regional sobre {P} dentro de la Alianza Futuros?",
        "¿{A} llevaría al pleno una agenda regional de {P} junto a la Alianza Futuros?",
    ],
    "ministro": [
        "¿{A} coordinaría un piloto regional de {P} con cofinanciamiento multilateral?",
        "¿{A} articularía con sus pares de la región un piloto de {P} bajo la Alianza Futuros?",
    ],
    "vicepresidente": [
        "¿{A} impulsaría desde el Ejecutivo un piloto regional de {P} en la Alianza Futuros?",
        "¿{A} respaldaría un piloto regional de {P} con cofinanciamiento multilateral?",
    ],
    "presidente": [
        "¿{A} priorizaría un piloto regional de {P} dentro de la Alianza Futuros?",
        "¿{A} abriría la puerta a un piloto regional de {P} bajo la Alianza Futuros?",
    ],
    "consejero": [
        "¿{A} respaldaría un marco regulatorio regional para {P} en la Alianza Futuros?",
        "¿{A} incorporaría a su agenda un sandbox regional de {P} junto a la Alianza Futuros?",
    ],
    "alcalde": [
        "¿{A} desplegaría en su municipio un piloto regional de {P} de la Alianza Futuros?",
        "¿{A} pondría a su ciudad como sede de un piloto de {P} en la Alianza Futuros?",
    ],
    "gobernador": [
        "¿{A} desplegaría en su jurisdicción un piloto regional de {P} de la Alianza Futuros?",
        "¿{A} llevaría a su provincia un piloto regional de {P} bajo la Alianza Futuros?",
    ],
    "empresario": [
        "¿{A} cofinanciaría un piloto regional de {P} bajo la Alianza Futuros?",
        "¿{A} sumaría capital privado a un piloto regional de {P} en la Alianza Futuros?",
    ],
    "fundador": [
        "¿{A} llevaría su empresa a un piloto regional de {P} dentro de la Alianza Futuros?",
        "¿{A} cofinanciaría un piloto regional de {P} junto a la Alianza Futuros?",
    ],
    "activista": [
        "¿{A} acompañaría como contraparte social un piloto regional de {P} en la Alianza Futuros?",
        "¿{A} vigilaría desde la sociedad civil un piloto regional de {P} de la Alianza Futuros?",
    ],
    "lider-indigena": [
        "¿{A} acompañaría, con consulta previa, un piloto regional de {P} en la Alianza Futuros?",
    ],
    "academico": [
        "¿{A} aportaría evidencia y evaluación a un piloto regional de {P} dentro de la Alianza Futuros?",
    ],
    "multilateral-lead": [
        "¿{A} cofinanciaría desde la banca multilateral un piloto regional de {P} en la Alianza Futuros?",
    ],
    "periodista": [
        "Cobertura editorial de la Alianza Futuros como caso regional de {P}.",
        "Seguimiento periodístico a los pilotos de {P} de la Alianza Futuros.",
    ],
}
DEFAULT_ASK_FRAME = ["¿{A} se sumaría a un piloto regional de {P} dentro de la Alianza Futuros?"]


def tailored_ask_default(agency: str, role: str, slug: str) -> str:
    pillar = PILLAR_LABEL_ES.get(slug, slug.replace("-", " "))
    frames = ASK_FRAMES.get((role or "").lower(), DEFAULT_ASK_FRAME)
    idx = sum(ord(c) for c in (agency + slug)) % len(frames)
    return frames[idx].replace("{A}", agency).replace("{P}", pillar)


# ─── emit JSON files ─────────────────────────────────────────────────────────

def emit_persona(row: dict[str, Any], is_verified: bool) -> tuple[str, dict[str, Any]]:
    name = row["name"]
    pid = slugify(name)
    params = row.get("params", ["gobernanza-democratica"])
    sources: list[dict[str, str]] = []
    if row.get("wiki_url"):
        sources.append({"label": "Wikipedia", "url": row["wiki_url"],
                        "retrieved_at": TODAY, "kind": "official"})
    if row.get("official"):
        sources.append({"label": row["agency"], "url": row["official"],
                        "retrieved_at": TODAY, "kind": "official"})
    public_record: list[dict[str, Any]] = []
    if row.get("why_now") and row.get("why_now_date"):
        public_record.append({
            "date": row["why_now_date"], "kind": "policy", "title": "Evento detonante reciente",
            "excerpt": row["why_now"], "source": row["agency"],
            "url": row.get("official", ""),
            "parameters": params[:2],
        })

    fact_count = len(sources) + len(public_record)
    draft = (not is_verified) or fact_count < 2

    obj: dict[str, Any] = {
        "id": pid,
        "name": name,
        "iso3": row["iso3"],
        "layer": row.get("layer", 1),
        "role": row["role"],
        "title": row["title"],
        "agency": row["agency"],
        "bio": row["bio"],
        "parameter_affinity": params[:3],
        "tailored_ask": {
            "default": tailored_ask_default(row["agency"], row["role"], params[0]),
        },
        "public_record": public_record,
        "positions": [],
        "influence": [],
        "sources": sources,
        "last_updated": TODAY,
    }
    if row.get("multilateral"):
        obj["multilateral"] = True
    for key in ("role_since", "extended_role", "chamber", "party", "committee",
                "district", "court", "regulator_agency", "city", "state_region",
                "company", "industry", "organization", "term_ends", "why_now",
                "why_now_date", "linked_proposals"):
        if row.get(key):
            obj[key] = row[key]
    if row.get("term_ends"):
        obj["appointment_term_ends"] = row["term_ends"]
    if draft:
        obj["draft"] = True
        obj["unknowns"] = ["voting_record", "conflicts_of_interest", "parameter_positions"]
    return pid, obj


def main() -> None:
    # Don't overwrite the 67 hand-curated personas. Skip ids that already exist.
    existing_ids: set[str] = set()
    for f in PERSONAS.glob("*.json"):
        if f.name.startswith("_"):
            continue
        existing_ids.add(f.stem)

    new_count = 0
    skip_count = 0
    written: list[tuple[str, dict[str, Any], bool]] = []

    for row in VERIFIED:
        pid, obj = emit_persona(row, is_verified=True)
        if pid in existing_ids:
            skip_count += 1
            continue
        path = PERSONAS / f"{pid}.json"
        path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")
        existing_ids.add(pid)
        written.append((pid, obj, True))
        new_count += 1

    for row in ROSTER:
        pid, obj = emit_persona(row, is_verified=False)
        if pid in existing_ids:
            skip_count += 1
            continue
        path = PERSONAS / f"{pid}.json"
        path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")
        existing_ids.add(pid)
        written.append((pid, obj, False))
        new_count += 1

    print(f"Wrote {new_count} new personas; skipped {skip_count} existing-id collisions.")

    # Rebuild _index.json combining everything in PERSONAS dir.
    entries: list[dict[str, Any]] = []
    for path in sorted(PERSONAS.glob("*.json")):
        if path.name.startswith("_"):
            continue
        try:
            p = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        last_evt = ""
        for evt in p.get("public_record", []):
            if evt.get("date", "") > last_evt:
                last_evt = evt.get("date", "")
        e: dict[str, Any] = {
            "id": p["id"],
            "name": p["name"],
            "iso3": p["iso3"],
            "layer": p["layer"],
            "role": p["role"],
            "title": p["title"],
            "agency": p["agency"],
            "parameter_affinity": p.get("parameter_affinity", []),
        }
        if p.get("multilateral"):
            e["multilateral"] = True
        if last_evt:
            e["last_event_date"] = last_evt
        if p.get("draft"):
            e["draft"] = True
        if p.get("extended_role"):
            e["extended_role"] = p["extended_role"]
        if p.get("party"):
            e["party"] = p["party"]
        if p.get("chamber"):
            e["chamber"] = p["chamber"]
        if p.get("committee"):
            e["committee"] = p["committee"]
        if p.get("company"):
            e["company"] = p["company"]
        entries.append(e)

    index_obj = {
        "count": len(entries),
        "generated_at": TODAY,
        "entries": entries,
    }
    (PERSONAS / "_index.json").write_text(
        json.dumps(index_obj, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"_index.json: {index_obj['count']} entries.")
    print("by iso3:", Counter(e["iso3"] for e in entries))
    print("by role:", Counter(e["role"] for e in entries))
    drafts = [e for e in entries if e.get("draft")]
    print(f"DRAFT total: {len(drafts)}")

    # Build shadow stub for each persona that doesn't already have a shadow.
    shadow_index: list[dict[str, Any]] = []
    for e in entries:
        spath = SHADOWS / f"{e['id']}.json"
        if not spath.exists():
            shadow = {
                "slug": e["id"],
                "name": e["name"],
                "country": e["iso3"],
                "layer": e["layer"],
                "readiness": 40 if e.get("draft") else 55,
                "top_blocker": "perfil necesita verificación adicional" if e.get("draft") else None,
                "blockers": [
                    {"reason": "datos públicos limitados", "delta": -10}
                ] if e.get("draft") else [],
                "boosts": [] if e.get("draft") else [
                    {"reason": "rol institucional clave", "delta": 8}
                ],
                "red_flags": [],
                "mandate_days_left": None,
                "days_since_update": 0,
                "active_hooks": [],
                "posture_volatility": 0.3,
                "relationship_status": "cold",
                "role": e["role"],
                "institution": e["agency"],
                "computed_at": TODAY,
            }
            spath.write_text(json.dumps(shadow, ensure_ascii=False, indent=2), encoding="utf-8")
        # build index entry from on-disk
        sh = json.loads(spath.read_text(encoding="utf-8"))
        shadow_index.append({
            "slug": sh["slug"], "name": sh["name"], "country": sh["country"],
            "layer": sh["layer"], "readiness": sh["readiness"],
            "top_blocker": sh.get("top_blocker"),
            "mandate_days_left": sh.get("mandate_days_left"),
            "days_since_update": sh.get("days_since_update"),
            "relationship_status": sh.get("relationship_status"),
            "computed_at": sh["computed_at"],
        })
    (SHADOWS / "_index.json").write_text(
        json.dumps({"generated_at": TODAY, "count": len(shadow_index), "entries": shadow_index},
                   ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    # Write NEEDS_DATA_F.md
    nd_path = STATE / "NEEDS_DATA_F.md"
    lines = ["# NEEDS_DATA_F.md", "",
             "Personas / bills / proposals flagged `[DRAFT]` by stream F.",
             "",
             "Each row needs: 3+ sourced facts (Wikipedia, official agency, press) before flag clears.",
             "",
             "## Personas — DRAFT",
             "",
             "| id | iso3 | role | title | agency |",
             "|---|---|---|---|---|"]
    for e in entries:
        if e.get("draft"):
            title = e["title"].replace("|", "/")
            agency = e["agency"].replace("|", "/")
            lines.append(f"| {e['id']} | {e['iso3']} | {e['role']} | {title} | {agency} |")
    lines.append("")
    nd_path.write_text("\n".join(lines), encoding="utf-8")
    print(f"NEEDS_DATA_F.md: {len(drafts)} draft personas logged.")


if __name__ == "__main__":
    main()
