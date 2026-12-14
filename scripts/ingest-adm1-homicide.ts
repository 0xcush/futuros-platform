/**
 * ingest-adm1-homicide.ts  -  upgrade ADM1 cells from synthetic/anchored values
 * to REAL, officially cited per-unit rates.
 *
 * A) `seguridad` intentional-homicide rates /100k:
 *   BRA  -  Fórum Brasileiro de Segurança Pública, 20º Anuário 2026, Tabela 01
 *         (Mortes Violentas Intencionais por 100k, 2025). National 19.11.
 *         Rates from anuario-2026.xlsx sheet T01 column "Taxa 2025"; 2 decimals.
 *         https://forumseguranca.org.br/wp-content/uploads/2026/07/anuario-2026.xlsx
 *   MEX  -  INEGI, Defunciones por homicidio 2025 (preliminar),
 *         DH2025en-jn_RR.pdf Tabla 2 (integer rates) + national 21.4 from
 *         principales resultados. Published 3-Aug-2026.
 *         https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/edr/DH2025en-jn_RR.pdf
 *   COL  -  Policía Nacional INFORMACIÓN_DE_DELITOS…AÑO_2025_3.xlsx counts of
 *         "(0101) Homicidio intencional" ÷ DANE PPED-AreaDep-2018-2050_VP.xlsx
 *         2025 Total population by departamento. National 26.5.
 *         https://www.policia.gov.co/estadistica-delictiva
 *         https://www.dane.gov.co/files/censo2018/proyecciones-de-poblacion/Departamental/PPED-AreaDep-2018-2050_VP.xlsx
 *   ARG  -  Ministerio de Seguridad SNIC snic-provincias.csv / snic-pais.csv,
 *         codigo_delito_snic_id=1 (Homicidios dolosos), anio=2025, tasa_victimas.
 *         National 3.61. Replaces synthetic/anchored cells.
 *         https://cloud-snic.minseg.gob.ar/Bases/SNIC/snic-provincias.csv
 *   URY  -  Ministerio del Interior AECA Anuario 2025, Tabla 2.3 absolute
 *         departmental homicide counts (2025) ÷ platform ADM1 population_2024
 *         (INE-aligned roster). National rate 10.3 from AECA Tabla 2 (series).
 *         Prison deaths (Centros carcelarios, 16) are national-only — never
 *         allocated into departments. PDF:
 *         https://www.gub.uy/ministerio-interior/sites/ministerio-interior/files/documentos/publicaciones/Aeca%20Anuario%20FC.pdf
 *
 * B) `infraestructura` MEX internet-users % (ENDUTIH 2025):
 *   INEGI presentación de resultados ENDUTIH 2025, slide
 *   «Personas usuarias de internet según entidad federativa» (national 86.1 %).
 *   https://www.inegi.org.mx/contenidos/programas/endutih/2025/doc/presentacion_endutih2025.pdf
 *
 * Run:
 *   bun run scripts/ingest-adm1-homicide.ts [--only=BRA,MEX,COL,ARG,URY,ENDUTIH-MEX]
 * `--only` restricts the write to the named blocks (ENDUTIH-MEX = infraestructura).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const CACHE = resolve(ROOT, "public/data/parameter-cache-adm1");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

interface Country {
  national: number;
  citation_id: string;
  /** citation id this vintage replaces in citations.json (removed if orphaned) */
  supersedes?: string;
  source_url: string;
  coverage: "official" | "primary";
  confidence: "high" | "medium";
  vintage_year: number;
  notes_es: string;
  rates: Record<string, number>; // canonical existing slug → rate /100k
}

const DATA: Record<string, Country> = {
  BRA: {
    national: 19.11,
    // Keep stable citation id (landing KPI); upsert title/url/year to 2025.
    citation_id: "fbsp-homicidio-bra-estados-2024",
    source_url: "https://forumseguranca.org.br/wp-content/uploads/2026/07/anuario-2026.xlsx",
    coverage: "official",
    confidence: "high",
    vintage_year: 2025,
    notes_es:
      "Mortes Violentas Intencionais por 100 mil hab. (2025). Fonte: Fórum Brasileiro de Segurança Pública, 20º Anuário Brasileiro de Segurança Pública 2026 (Tabela 01, planilha T01 coluna Taxa 2025). MVI = homicídio doloso + latrocínio + lesão corporal seguida de morte + mortes por intervenção policial. Nacional 19,11 (40.775 óbitos).",
    rates: {
      acre: 21.6, alagoas: 33.1, amapa: 42.53, amazonas: 18.49, bahia: 36.8,
      ceara: 34.74, "distrito-federal": 9.58, "espirito-santo": 21.98, goias: 16.46,
      maranhao: 29.67, "mato-grosso": 22.86, "mato-grosso-do-sul": 20.21,
      "minas-gerais": 12.95, para: 28.43, paraiba: 24.56, parana: 15.51,
      pernambuco: 33.04, piaui: 17.11, "rio-de-janeiro": 22.59, "rio-grande-do-norte": 29.14,
      "rio-grande-do-sul": 11.27, rondonia: 28.14, roraima: 19.49, "santa-catarina": 7.6,
      "sao-paulo": 7.84, sergipe: 22.09, tocantins: 19.35,
    },
  },
  MEX: {
    national: 21.4,
    citation_id: "inegi-homicidio-mex-estados-2024",
    source_url: "https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/edr/DH2025en-jn_RR.pdf",
    coverage: "official",
    confidence: "high",
    vintage_year: 2025,
    notes_es:
      "Tasa de defunciones por homicidio por 100 mil hab. (2025, preliminar; CIE-10 X85-Y09). Fuente: INEGI, Defunciones por homicidio 2025  -  principales resultados preliminares (DH2025en-jn_RR.pdf, Tabla 2 tasas estatales enteras; tasa nacional 21.4; 27.989 homicidios), 3 de agosto de 2026.",
    rates: {
      aguascalientes: 10, "baja-california": 55, "baja-california-sur": 23, campeche: 10,
      coahuila: 3, colima: 89, chiapas: 7, chihuahua: 53,
      "ciudad-de-mexico": 9, durango: 6, guanajuato: 51, guerrero: 39, hidalgo: 9,
      jalisco: 16, mexico: 14, michoacan: 31, morelos: 58, nayarit: 15,
      "nuevo-leon": 12, oaxaca: 18, puebla: 15, queretaro: 7,
      "quintana-roo": 28, "san-luis-potosi": 13, sinaloa: 57, sonora: 54, tabasco: 36,
      tamaulipas: 8, tlaxcala: 9, veracruz: 10, yucatan: 2,
      zacatecas: 16,
    },
  },
  COL: {
    national: 26.5,
    citation_id: "mindef-homicidio-col-deptos-2024",
    source_url: "https://www.policia.gov.co/sites/default/files/INFORMACI%C3%93N_DE_DELITOS_A_NIVEL_DE_REGISTRO_A%C3%91O_2025_3.xlsx",
    coverage: "primary",
    confidence: "high",
    vintage_year: 2025,
    notes_es:
      "Tasa de homicidio intencional por 100 mil hab. (2025). Conteos Policía Nacional DIJIN «(0101) Homicidio intencional» del archivo INFORMACIÓN_DE_DELITOS_A_NIVEL_DE_REGISTRO_AÑO_2025_3.xlsx ÷ proyecciones DANE PPED departamental 2025 (Área Total). Nacional 26,5 (14.037 / 53.057.212).",
    rates: {
      amazonas: 18.8, antioquia: 25.3, arauca: 42.6, atlantico: 29.9,
      "bogota-d-c": 14.9, bolivar: 32.3, boyaca: 6.0, caldas: 13.4,
      caqueta: 26.3, casanare: 19.9, cauca: 53.0, cesar: 25.2, choco: 33.0,
      cordoba: 9.1, cundinamarca: 13.6, guainia: 6.7, guaviare: 81.5, huila: 32.3,
      "la-guajira": 24.3, magdalena: 38.1, meta: 29.3, narino: 17.4,
      "norte-de-santander": 46.4, putumayo: 21.0, quindio: 35.8, risaralda: 39.5,
      "san-andres-y-providencia": 63.1, santander: 20.5,
      sucre: 18.5, tolima: 23.4, "valle-del-cauca": 50.9, vaupes: 9.1, vichada: 7.4,
    },
  },
  ARG: {
    national: 3.61,
    // Reuse existing SNIC 2025 citation id (already on main); point URL at provincias CSV.
    citation_id: "snic-homicidios-arg-2025",
    source_url: "https://cloud-snic.minseg.gob.ar/Bases/SNIC/snic-provincias.csv",
    coverage: "official",
    confidence: "high",
    vintage_year: 2025,
    notes_es:
      "Tasa de víctimas de homicidios dolosos por 100 mil hab. (2025). Fuente: Sistema Nacional de Información Criminal (SNIC), Ministerio de Seguridad  -  snic-provincias.csv (codigo_delito_snic_id=1) y snic-pais.csv (tasa nacional 3,61).",
    rates: {
      "buenos-aires": 4.44, catamarca: 1.37, chaco: 4.31, chubut: 3.49,
      "ciudad-autonoma-de-buenos-aires": 2.53, cordoba: 2.43, corrientes: 0.91,
      formosa: 3.03, jujuy: 3.75, "la-pampa": 1.59, "la-rioja": 2.73, mendoza: 3.18,
      misiones: 3.35, neuquen: 5.69, "rio-negro": 3.17, salta: 3.16, "san-juan": 1.41,
      "san-luis": 1.31, "santa-cruz": 4.48, "santa-fe": 5.65, "santiago-del-estero": 1.99,
      "tierra-del-fuego": 2.75, tucuman: 2.65,
    },
  },
  URY: {
    // Absolute counts from AECA Anuario 2025 Tabla 2.3 (2025 column); rates =
    // count ÷ ADM1 population_2024 × 100k (same roster as src/data/adm1-units.ts).
    // Centros carcelarios (16) stay national-only — not allocated to departments.
    national: 10.3,
    citation_id: "aeca-homicidio-ury-deptos-2025",
    source_url:
      "https://www.gub.uy/ministerio-interior/sites/ministerio-interior/files/documentos/publicaciones/Aeca%20Anuario%20FC.pdf",
    coverage: "official",
    confidence: "high",
    vintage_year: 2025,
    notes_es:
      "Tasa de homicidios dolosos por 100 mil hab. (2025). Conteos absolutos Ministerio del Interior · AECA Anuario 2025 Tabla 2.3 (columna 2025) ÷ población ADM1 del roster (alineada a proyecciones INE). Tasa nacional 10,3 (AECA Tabla 2). Los 16 homicidios en centros carcelarios no se asignan a departamentos.",
    rates: {
      artigas: 6.45, canelones: 7.06, "cerro-largo": 1.1, colonia: 2.95, durazno: 22.58,
      flores: 0, florida: 1.42, lavalleja: 10.14, maldonado: 6.57, montevideo: 16.19,
      paysandu: 7.39, "rio-negro": 0, rivera: 10.98, rocha: 6.2, salto: 5.14,
      "san-jose": 5.01, soriano: 5.97, tacuarembo: 6.25, "treinta-y-tres": 12.58,
    },
  },
};

/** INEGI ENDUTIH 2025 — % personas usuarias de internet por entidad (infraestructura). */
export const ENDUTIH_MEX_2025 = {
  national: 86.1,
  citation_id: "inegi-endutih-usuarios-mex-entidades-2025",
  source_url:
    "https://www.inegi.org.mx/contenidos/programas/endutih/2025/doc/presentacion_endutih2025.pdf",
  coverage: "official" as const,
  confidence: "high" as const,
  vintage_year: 2025,
  notes_es:
    "Personas usuarias de internet (% de la población de 6 años y más) por entidad federativa, 2025. Fuente: INEGI, ENDUTIH 2025 — presentación de resultados, lámina «Personas usuarias de internet según entidad federativa» (total nacional 86,1 %). Reemplaza celdas sintéticas ancladas a WB IT.NET.USER.ZS 2024.",
  rates: {
    aguascalientes: 91.1, "baja-california": 93.2, "baja-california-sur": 91.1, campeche: 83.6,
    chiapas: 71.2, chihuahua: 88.8, "ciudad-de-mexico": 92.0, coahuila: 86.3, colima: 89.6,
    durango: 86.0, guanajuato: 85.4, guerrero: 81.4, hidalgo: 85.3, jalisco: 88.5,
    mexico: 85.4, michoacan: 85.1, morelos: 82.8, nayarit: 90.1, "nuevo-leon": 93.9,
    oaxaca: 78.6, puebla: 84.4, queretaro: 88.7, "quintana-roo": 92.1, "san-luis-potosi": 84.0,
    sinaloa: 88.7, sonora: 88.8, tabasco: 84.6, tamaulipas: 87.6, tlaxcala: 85.2,
    veracruz: 81.8, yucatan: 84.3, zacatecas: 85.9,
  } as Record<string, number>,
};

const CITATION_RECORDS = [
  { iso: "BRA", title: "Mortes Violentas Intencionais por 100 mil hab. · estados, 2025 (20º Anuário)", source: "Fórum Brasileiro de Segurança Pública", year: 2025 },
  { iso: "MEX", title: "Defunciones por homicidio por 100 mil hab. · entidades, 2025 (preliminar)", source: "INEGI", year: 2025 },
  { iso: "COL", title: "Tasa de homicidio intencional por 100 mil hab. · departamentos, 2025", source: "Policía Nacional de Colombia (conteos) · DANE (proyecciones de población)", year: 2025 },
  {
    iso: "ARG",
    title: "Tasa de homicidios dolosos (víctimas por 100 000 hab.) · provincias, 2025 (SNIC)",
    source: "SNIC · Dirección Nacional de Estadística Criminal, Ministerio de Seguridad (Argentina)",
    year: 2025,
  },
  {
    iso: "URY",
    title: "Homicidios dolosos por departamento · conteos 2025 (AECA Anuario Tabla 2.3) → tasa /100k",
    source: "Ministerio del Interior · AECA (Uruguay)",
    year: 2025,
  },
];

const ENDUTIH_CITATION = {
  id: ENDUTIH_MEX_2025.citation_id,
  source: "INEGI · ENDUTIH 2025",
  title: "Personas usuarias de internet (%) · entidades federativas, 2025 (ENDUTIH)",
  url: ENDUTIH_MEX_2025.source_url,
  year: 2025,
};

function esNum(n: number): string {
  return (Number.isInteger(n) ? String(n) : String(n)).replace(".", ",");
}

function run() {
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const only = onlyArg
    ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim().toUpperCase()))
    : null;
  const wantHomicide = !only || [...only].some((t) => t in DATA);
  const wantEndutih =
    !only || only.has("ENDUTIH-MEX") || only.has("MEX-ENDUTIH") || only.has("INFRA-MEX");

  let updated = 0;
  let missing = 0;
  const now = "2026-10-15T00:00:00.000Z";

  if (wantHomicide) {
    for (const [iso, c] of Object.entries(DATA)) {
      if (only && !only.has(iso)) continue;
      for (const [slug, rate] of Object.entries(c.rates)) {
        const file = resolve(CACHE, `seguridad__${iso}__${slug}.json`);
        if (!existsSync(file)) {
          console.warn(`  MISSING cell: seguridad__${iso}__${slug}.json`);
          missing++;
          continue;
        }
        const cell = JSON.parse(readFileSync(file, "utf8"));
        const delta = c.national
          ? +(((rate - c.national) / c.national) * 100).toFixed(1)
          : 0;
        cell.national_value = c.national;
        cell.national_unit = "/100k";
        cell.state_value = rate;
        cell.state_value_display = `${esNum(rate)} /100k`;
        cell.delta_vs_country_pct = delta;
        cell.good_direction = "down";
        cell.coverage = c.coverage;
        cell.confidence = c.confidence;
        cell.citation_id = c.citation_id;
        cell.source_url = c.source_url;
        cell.notes_es = c.notes_es;
        cell.vintage_year = c.vintage_year;
        cell.generated_at = now;
        writeFileSync(file, JSON.stringify(cell, null, 2) + "\n");
        updated++;
      }
    }
  }

  let endutihUpdated = 0;
  if (wantEndutih) {
    const e = ENDUTIH_MEX_2025;
    for (const [slug, rate] of Object.entries(e.rates)) {
      const file = resolve(CACHE, `infraestructura__MEX__${slug}.json`);
      if (!existsSync(file)) {
        console.warn(`  MISSING cell: infraestructura__MEX__${slug}.json`);
        missing++;
        continue;
      }
      const cell = JSON.parse(readFileSync(file, "utf8"));
      const delta = +(((rate - e.national) / e.national) * 100).toFixed(1);
      cell.national_value = e.national;
      cell.national_unit = "%";
      cell.state_value = rate;
      cell.state_value_display = `${esNum(rate)} %`;
      cell.delta_vs_country_pct = delta;
      cell.good_direction = "up";
      cell.coverage = e.coverage;
      cell.confidence = e.confidence;
      cell.citation_id = e.citation_id;
      cell.source_url = e.source_url;
      cell.notes_es = e.notes_es;
      cell.vintage_year = e.vintage_year;
      cell.generated_at = now;
      writeFileSync(file, JSON.stringify(cell, null, 2) + "\n");
      endutihUpdated++;
    }
  }

  // Upsert citation records in place (stable ids so landing KPIs do not drift).
  let citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  let upserted = 0;
  for (const rec of CITATION_RECORDS) {
    if (only && !only.has(rec.iso)) continue;
    if (!wantHomicide) continue;
    const c = DATA[rec.iso];
    if (!c) continue;
    const existing = citations.find((x) => x.id === c.citation_id);
    const payload = {
      id: c.citation_id,
      source: rec.source,
      title: rec.title,
      url: c.source_url,
      retrieved_at: now,
      year: rec.year,
    };
    if (existing) {
      Object.assign(existing, payload);
    } else {
      citations.push(payload);
    }
    upserted++;
  }
  if (wantEndutih) {
    const existing = citations.find((x) => x.id === ENDUTIH_CITATION.id);
    const payload = { ...ENDUTIH_CITATION, retrieved_at: now };
    if (existing) Object.assign(existing, payload);
    else citations.push(payload);
    upserted++;
  }
  if (upserted > 0) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");

  console.log(
    `✔ homicide ingest: ${updated} cells updated, endutih-mex ${endutihUpdated}, ${missing} missing, ${upserted} citations upserted`,
  );
}

if (import.meta.main) run();