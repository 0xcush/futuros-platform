/**
 * Entorno de negocios e informalidad — tres publicaciones del Banco Mundial.
 *
 * El corpus de Futuros es notablemente delgado en dos hechos de primer orden
 * para América Latina: cuánta empresa formal se crea, y qué tamaño tiene la
 * economía informal. Del primero no había nada (ningún adaptador tocaba la
 * familia IC.BUS.*); del segundo había exactamente una serie de empleo —
 * `ilo_informal_rate`, de ILOSTAT — más dos institutos nacionales (INE Chile,
 * INE Paraguay). Este módulo agrega la creación registral de empresas, la
 * mirada de las firmas sobre su propio entorno, y el producto informal como
 * porcentaje del PIB. Tres publicaciones, tres transportes distintos, un solo
 * módulo porque son una sola pregunta.
 *
 * ── (a) Entrepreneurship Database · API v2 clásica ─────────────────────────
 *   https://api.worldbank.org/v2/country/<ISO3;…>/indicator/IC.BUS.NDNS.ZS
 *     ?format=json&per_page=2000&date=2006:2024
 *   Verificado en vivo 2026-08-18: HTTP 200, `lastupdated` 2026-07-13, 500
 *   filas por indicador (25 países × 20 años) en UNA página — no hace falta
 *   paginar. 22 países con ≥2 observaciones; faltan CUB, NIC y VEN, que no
 *   reportan a su registro mercantil. Incluye 6 de las 7 geografías caribeñas
 *   y centroamericanas donde el corpus es más flaco (BLZ GUY JAM SUR TTO HTI).
 *   Gotchas medidos:
 *     - `countryiso3code` viene vacío en algunas filas agregadas; se filtra
 *       contra ISO3_COUNTRIES en vez de confiar en el campo.
 *     - 2025 existe como fila con `value: null` (el año está abierto, no
 *       proyectado). Se corta en el último año con dato real; no hay
 *       proyecciones en esta familia.
 *     - IC.REG.DURS e IC.FRM.INFM.ZS — los indicadores «días para abrir una
 *       empresa» y «% de firmas que compiten con informales» de la vieja WDI —
 *       están ARCHIVADOS: la API responde {"id":"175","key":"Invalid format",
 *       …"deleted or archived"}. El segundo se recupera aquí vía Enterprise
 *       Surveys, que es su fuente original.
 *
 * ── (b) Enterprise Surveys · motor Data360 ya existente ────────────────────
 *   Se reutiliza `makeData360Adapter` de `../data360` (no se escribe un segundo
 *   motor). Tres decisiones no obvias, todas medidas:
 *     1. `transport: "api"`. El CSV masivo de WB_ES pesa 495.012.381 bytes
 *        (content-length real). Está por debajo del tope de 600 MB del motor,
 *        así que el transporte bulk por defecto lo descargaría entero para
 *        quedarse con ~70 filas por indicador. Seis llamadas paginadas de una
 *        página cada una cuestan cuatro órdenes de magnitud menos.
 *     2. Códigos `WB_ES_T_*`, no `WB_ES_M_*`. La base publica cada pregunta
 *        tres veces: `_M_` manufactura, `_S_` servicios, `_T_` todas las
 *        firmas. `WB_ES_M_INFOR1` — el código que parecía el titular — es el
 *        corte de MANUFACTURA y, peor, sus filas sólo existen desagregadas por
 *        subsector (`COMP_BREAKDOWN_1 = WB_ES_M_SECTOR_1…34`) sin miembro
 *        total: ingerirlo habría mezclado subsectores en una sola serie. Los
 *        `_T_` sí traen la fila `_T|_T|_T` que el filtro por omisión del motor
 *        conserva.
 *     3. Las etiquetas salen del endpoint de metadatos del propio publicador
 *        (`/data360/portal/v1/metadata?type=indicator&id=<code>`), no del
 *        nombre que uno supondría por el código. Tres de los cuatro códigos
 *        que la investigación previa había etiquetado de memoria resultaron
 *        ser otra cosa: CORR1 no es «incidencia de soborno» sino «regalos
 *        esperados en reuniones con inspectores de impuestos»; FIN15 no es
 *        «firmas con crédito bancario» sino «firmas con cuenta corriente o de
 *        ahorro»; GEND4 no es «participación femenina en la propiedad» sino
 *        «firmas con una mujer en la gerencia general». Se ingiere el nombre
 *        publicado. (Aviso de calidad del publicador: el `definition_long` de
 *        WB_ES_T_INFOR1 todavía dice «manufacturing sector», copiado del corte
 *        `_M_`; el `name` del indicador y su cobertura por sector dicen lo
 *        contrario. Se usa el nombre.)
 *   El año de cada punto es el del RELEVAMIENTO (ARG 2006/2010/2017/2026, BRA
 *   2009/2025), no un año calendario: son 2 a 4 puntos por país, no una serie
 *   anual. Cuba y Haití nunca fueron encuestados; Guyana tiene una sola ola y
 *   el mínimo de dos observaciones la deja fuera de todos los indicadores.
 *
 * ── (c) Informal Economy Database · XLSX estático + WDI live SEMP ───────────
 *   https://thedocs.worldbank.org/en/doc/37511318c092e6fd4ca3c60f0af0bea3-0350012021/
 *     related/informal-economy-database.xlsx  → 200, 301.857 bytes.
 *   Libro de 12 hojas del paper de Elgin/Kose/Ohnsorge/Yu (2021). Cada hoja es
 *   una matriz ancha país × año (`Economy`, `Code`, 1990…2020). Se ingieren
 *   dos hojas del libro y se toma SEMP en vivo desde WDI:
 *     - DGE_p 22/25, MIMIC_p 24/25 → se ingieren desde el XLSX (capa histórica
 *       que termina en 2020; el archivo no se actualiza desde 2021).
 *     - SEMP / `wbinf_self_employment` → API v2 `SL.EMP.SELF.ZS` (la misma
 *       serie ILO modelada que el libro congeló en 2020). Verificado 2026-10-15:
 *       tip 2025 en los 25 países Futuros (`lastupdated` 2026-10-08). El
 *       prefijo de cita `wbinfl-semp` se conserva; el deep-link apunta al
 *       registro WDI por país.
 *     - Infemp_p e Infsize_p (18/25) → DESCARTADAS por duplicación: la hoja
 *       «Read me» las declara «International Labour Organization; harmonized
 *       series», es decir la misma serie que `ilo_informal_rate` ya ingiere en
 *       vivo desde ILOSTAT, y aquí congelada en 2020.
 *     - Pension_p (19/25) → descartada por obsolescencia: su última
 *       observación es 2008.
 *   DGE/MIMIC no tienen deep link por país — el libro es un solo archivo — así
 *   que la cita apunta al XLSX mismo, el artefacto que literalmente contiene la fila.
 *
 * Deduplicación (verificada contra los 10.942 ids del parameter-cache):
 *   ningún `IC.BUS.*`, ningún código Enterprise Survey y ninguna estimación
 *   DGE/MIMIC estaban en el corpus; WB_ES no figura entre las 12 bases Data360
 *   ya cableadas. Se dejaron fuera las dos hojas OIT (arriba) y no se ingirió
 *   ninguna medida de soborno a personas: `unsdg_bribery_prevalence` (ODS
 *   16.5.1) mide hogares, mientras `wbes_gifts_tax_officials` mide empresas —
 *   universos distintos, por eso conviven.
 *
 * Licencia: CC BY 4.0 en las tres (el propio metadato Data360 la declara, con
 * la cláusula de arbitraje habitual del Banco Mundial).
 */
import * as XLSX from "xlsx";
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, fetchJson, toSeries,
} from "../../lib";
import { makeData360Adapter, type Data360Spec } from "../data360";

// ───────────────────────── (a) Entrepreneurship Database ─────────────────────

const WB_API = "https://api.worldbank.org/v2";
const WB_START = 2006;
const WB_END = 2026; // pedir hasta hoy; los años sin dato vuelven con value:null

interface WbPick {
  code: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

const WB_PICKS: WbPick[] = [
  {
    code: "IC.BUS.NDNS.ZS",
    spec: {
      id: "wb_new_business_density",
      label_es: "Densidad de nuevas empresas (registros por cada 1.000 personas de 15 a 64 años)",
      // Verbatim del campo `indicator.value` que devuelve la API.
      label_en: "New business density (new registrations per 1,000 people ages 15-64)",
      unit: "registros por 1.000 personas de 15-64 años",
      good_direction: "up",
      pillars: ["trabajo-economia", "innovacion-soberania-tecnologica"],
      source_key: "WB_ENTREPRENEURSHIP",
      source_name: "Banco Mundial · Entrepreneurship Database",
      citation_prefix: "wbentre-ndns",
    },
  },
  {
    code: "IC.BUS.NREG",
    spec: {
      id: "wb_new_businesses_registered",
      label_es: "Nuevas sociedades de responsabilidad limitada registradas",
      label_en: "New businesses registered (number)",
      unit: "empresas registradas",
      good_direction: "up",
      pillars: ["trabajo-economia"],
      source_key: "WB_ENTREPRENEURSHIP",
      source_name: "Banco Mundial · Entrepreneurship Database",
      citation_prefix: "wbentre-nreg",
    },
  },
];

interface WbRow {
  countryiso3code?: string;
  date?: string;
  value?: number | null;
}

/** Deep link por país: el registro exacto que se ingirió, en JSON descargable. */
function wbRecordUrl(code: string, iso3: string): string {
  return `${WB_API}/country/${iso3}/indicator/${code}?format=json&date=${WB_START}:${WB_END}`;
}

export const adapterWorldBankEntrepreneurship: Adapter = {
  name: "World Bank Entrepreneurship Database",
  run: async () => {
    const out: IndicatorData[] = [];
    const isoList = [...ISO3_COUNTRIES].join(";");
    for (const pick of WB_PICKS) {
      const url =
        `${WB_API}/country/${isoList}/indicator/${pick.code}` +
        `?format=json&per_page=2000&date=${WB_START}:${WB_END}`;
      const json = await fetchJson<[unknown, WbRow[] | null]>(url);
      const rows = Array.isArray(json) ? (json[1] ?? []) : null;
      if (!rows || !rows.length) {
        console.warn(`  [wb-entrepreneurship] ${pick.code}: sin filas — se omite`);
        continue;
      }
      const byIso = new Map<string, Array<{ year: number; value: number }>>();
      for (const r of rows) {
        const iso = String(r.countryiso3code ?? "");
        // El campo viene vacío en filas agregadas; el filtro es la lista ISO3.
        if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
        const year = parseInt(String(r.date), 10);
        const value = r.value;
        if (!Number.isFinite(year) || value == null || !Number.isFinite(value)) continue;
        const arr = byIso.get(iso) ?? [];
        arr.push({ year, value: Number(value) });
        byIso.set(iso, arr);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, pts] of byIso) {
        const series = toSeries(pts);
        if (series.length >= 2) byCountry.set(iso, series);
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [wb-entrepreneurship] ${pick.code}: sólo ${byCountry.size} países — se omite`,
        );
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: (iso3: string) => wbRecordUrl(pick.code, iso3) },
        byCountry,
      });
    }
    return out;
  },
};

// ───────────────────────── (b) Enterprise Surveys (Data360) ──────────────────

/**
 * Seis indicadores del corte «todas las firmas». `label_en` es literal el campo
 * `series_description.name` del metadato Data360 de cada código.
 */
const ES_SPECS: Data360Spec[] = [
  {
    database: "WB_ES", indicator: "WB_ES_T_INFOR1", startYear: WB_START,
    spec: {
      id: "wbes_informal_competition",
      label_es: "Empresas que compiten contra firmas no registradas o informales",
      label_en: "Percent of firms competing against unregistered or informal firms",
      unit: "% de empresas", good_direction: "down",
      pillars: ["trabajo-economia"],
      source_key: "WB_ES", source_name: "Banco Mundial · Enterprise Surveys",
      citation_prefix: "wbes-infor1",
    },
  },
  {
    database: "WB_ES", indicator: "WB_ES_T_INFOR2", startYear: WB_START,
    spec: {
      id: "wbes_informal_constraint",
      label_es:
        "Empresas que señalan la competencia del sector informal como obstáculo grave o muy grave",
      label_en:
        "Percent of firms identifying practices of competitors in the informal sector as a major or very severe constraint",
      unit: "% de empresas", good_direction: "down",
      pillars: ["trabajo-economia", "justicia-estado-derecho"],
      source_key: "WB_ES", source_name: "Banco Mundial · Enterprise Surveys",
      citation_prefix: "wbes-infor2",
    },
  },
  {
    database: "WB_ES", indicator: "WB_ES_T_CORR1", startYear: WB_START,
    spec: {
      id: "wbes_gifts_tax_officials",
      label_es: "Empresas a las que se espera que den regalos en reuniones con inspectores fiscales",
      label_en: "Percent of firms expected to give gifts in meetings with tax officials",
      unit: "% de empresas", good_direction: "down",
      pillars: ["justicia-estado-derecho", "gobernanza-democratica"],
      source_key: "WB_ES", source_name: "Banco Mundial · Enterprise Surveys",
      citation_prefix: "wbes-corr1",
    },
  },
  {
    database: "WB_ES", indicator: "WB_ES_T_FIN15", startYear: WB_START,
    spec: {
      id: "wbes_firms_bank_account",
      label_es: "Empresas con cuenta corriente o de ahorro",
      label_en: "Percent of firms with a checking or savings account",
      unit: "% de empresas", good_direction: "up",
      pillars: ["trabajo-economia"],
      source_key: "WB_ES", source_name: "Banco Mundial · Enterprise Surveys",
      citation_prefix: "wbes-fin15",
    },
  },
  {
    database: "WB_ES", indicator: "WB_ES_T_GEND4", startYear: WB_START,
    spec: {
      id: "wbes_woman_top_manager",
      label_es: "Empresas con una mujer en la gerencia general",
      label_en: "Percent of firms with a woman top manager",
      unit: "% de empresas", good_direction: "up",
      pillars: ["cohesion-social-inclusion", "trabajo-economia"],
      source_key: "WB_ES", source_name: "Banco Mundial · Enterprise Surveys",
      citation_prefix: "wbes-gend4",
    },
  },
  {
    database: "WB_ES", indicator: "WB_ES_T_OBST9", startYear: WB_START,
    spec: {
      id: "wbes_obstacle_workforce",
      label_es:
        "Empresas que señalan la fuerza de trabajo insuficientemente calificada como su mayor obstáculo",
      label_en: "Percent of firms choosing inadequately educated workforce as their biggest obstacle",
      unit: "% de empresas", good_direction: "down",
      pillars: ["educacion", "trabajo-economia"],
      source_key: "WB_ES", source_name: "Banco Mundial · Enterprise Surveys",
      citation_prefix: "wbes-obst9",
    },
  },
];

export const adapterWorldBankEnterpriseSurveys: Adapter = makeData360Adapter({
  name: "World Bank Enterprise Surveys",
  specs: ES_SPECS,
  // Ver la nota (b) del encabezado: el bulk de WB_ES son 495 MB para ~70 filas.
  transport: "api",
});

// ───────────────────────── (c) Informal Economy Database ─────────────────────

const INFORMAL_XLSX =
  "https://thedocs.worldbank.org/en/doc/37511318c092e6fd4ca3c60f0af0bea3-0350012021" +
  "/related/informal-economy-database.xlsx";

interface SheetPick {
  /** Nombre de hoja tal cual aparece en el libro. */
  sheet: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

/** `label_en` es literal la columna «Labels» de la hoja «Read me» del libro. */
const INFORMAL_PICKS: SheetPick[] = [
  {
    sheet: "DGE_p",
    spec: {
      id: "wbinf_informal_output_dge",
      label_es: "Producto informal estimado con modelo de equilibrio general dinámico (% del PIB oficial)",
      label_en:
        "Dynamic general equilibrium model-based (DGE) estimates of informal output (% of official GDP)",
      unit: "% del PIB oficial", good_direction: "down",
      pillars: ["trabajo-economia"],
      source_key: "WB_INFORMALITY",
      source_name: "Banco Mundial · Informal Economy Database",
      citation_prefix: "wbinfl-dge",
    },
  },
  {
    sheet: "MIMIC_p",
    spec: {
      id: "wbinf_informal_output_mimic",
      label_es:
        "Producto informal estimado con modelo de indicadores y causas múltiples (% del PIB oficial)",
      label_en:
        "Multiple indicators multiple causes model-based (MIMIC) estimates of informal output (% of official GDP)",
      unit: "% del PIB oficial", good_direction: "down",
      pillars: ["trabajo-economia"],
      source_key: "WB_INFORMALITY",
      source_name: "Banco Mundial · Informal Economy Database",
      citation_prefix: "wbinfl-mimic",
    },
  },
];

/** Live WDI self-employment — same lineage as the frozen SEMP_p sheet, tip 2025. */
const SEMP_WDI: WbPick = {
  code: "SL.EMP.SELF.ZS",
  spec: {
    id: "wbinf_self_employment",
    label_es: "Empleo por cuenta propia (% del empleo total)",
    label_en: "Self-employed, total (% of total employment)",
    unit: "% del empleo total",
    good_direction: "neutral",
    pillars: ["trabajo-economia", "cohesion-social-inclusion"],
    source_key: "WB_INFORMALITY",
    source_name: "Banco Mundial · WDI (SL.EMP.SELF.ZS; Informal Economy Database lineage)",
    citation_prefix: "wbinfl-semp",
  },
};

export const adapterWorldBankInformalEconomy: Adapter = {
  name: "World Bank Informal Economy Database",
  run: async () => {
    const out: IndicatorData[] = [];

    // (1) Live SEMP from WDI — supersedes the frozen XLSX SEMP_p column (≤2020).
    {
      const pick = SEMP_WDI;
      const url =
        `${WB_API}/country/${[...ISO3_COUNTRIES].join(";")}/indicator/${pick.code}` +
        `?format=json&per_page=2000&date=1990:${WB_END}`;
      const json = await fetchJson<[unknown, WbRow[] | null]>(url);
      const rows = Array.isArray(json) ? (json[1] ?? []) : null;
      if (!rows?.length) {
        console.warn(`  [wb-informality] ${pick.code}: sin filas — se omite SEMP`);
      } else {
        const byIso = new Map<string, Array<{ year: number; value: number }>>();
        for (const r of rows) {
          const iso = String(r.countryiso3code ?? "");
          if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
          const year = parseInt(String(r.date), 10);
          const value = r.value;
          if (!Number.isFinite(year) || value == null || !Number.isFinite(value)) continue;
          const arr = byIso.get(iso) ?? [];
          arr.push({ year, value: Number(value) });
          byIso.set(iso, arr);
        }
        const byCountry = new Map<string, SeriesPoint[]>();
        for (const [iso, pts] of byIso) {
          const series = toSeries(pts);
          if (series.length >= 2) byCountry.set(iso, series);
        }
        if (byCountry.size < 8) {
          console.warn(`  [wb-informality] ${pick.code}: sólo ${byCountry.size} países — se omite`);
        } else {
          out.push({
            spec: {
              ...pick.spec,
              source_url: (iso3: string) =>
                `${WB_API}/country/${iso3}/indicator/${pick.code}?format=json&date=1990:${WB_END}`,
            },
            byCountry,
          });
          console.log(`  [wb-informality] ${pick.code}: ${byCountry.size} geos (WDI live)`);
        }
      }
    }

    // (2) Historical DGE / MIMIC from the 2021 XLSX (ends 2020).
    const buf = await fetchBuffer(INFORMAL_XLSX);
    if (!buf) {
      console.warn("  [wb-informality] no se pudo descargar el libro XLSX — se omiten DGE/MIMIC");
      return out;
    }
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(new Uint8Array(buf), { type: "array" });
    } catch (e) {
      console.warn(`  [wb-informality] XLSX ilegible: ${(e as Error).message}`);
      return out;
    }
    for (const pick of INFORMAL_PICKS) {
      const ws = wb.Sheets[pick.sheet];
      if (!ws) {
        console.warn(`  [wb-informality] falta la hoja ${pick.sheet} — se omite`);
        continue;
      }
      // Matriz ancha: fila 0 = ["Economy","Code",1990,…,2020]; col 1 = ISO3.
      const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true });
      const header = grid[0] ?? [];
      const years: Array<{ col: number; year: number }> = [];
      for (let c = 2; c < header.length; c++) {
        const year = parseInt(String(header[c]), 10);
        if (Number.isFinite(year)) years.push({ col: c, year });
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const row of grid.slice(1)) {
        const iso = String(row?.[1] ?? "").trim().toUpperCase();
        if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
        const pts: Array<{ year: number; value: number | null }> = [];
        for (const { col, year } of years) {
          const raw = row[col];
          // Las celdas vacías llegan como null/undefined/""; nunca como 0.
          if (raw == null || raw === "") continue;
          const value = typeof raw === "number" ? raw : Number(raw);
          if (!Number.isFinite(value)) continue;
          pts.push({ year, value });
        }
        const series = toSeries(pts);
        if (series.length >= 2) byCountry.set(iso, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [wb-informality] ${pick.sheet}: sólo ${byCountry.size} países — se omite`);
        continue;
      }
      out.push({ spec: { ...pick.spec, source_url: () => INFORMAL_XLSX }, byCountry });
    }
    return out;
  },
};
