/**
 * Colombia · Sala de Crisis — the shared data contract.
 *
 * One earthquake (M7.4, 2026-08-10, Chocó / Risaralda / Quindío / Caldas /
 * Valle del Cauca), eight UI surfaces, one set of types. Every surface
 * codes against this file and reads its data through
 * `src/components/colombia/shared/useColombiaData.ts`; nothing here is owned by a single surface.
 *
 * ## The honesty rule this file encodes
 *
 * Aggregate figures read by the President on 2026-08-12 are REAL and carry a
 * citation id. Everything below the aggregate — every household, missing-person
 * case, ledger row, shipment, project — is SYNTHETIC demo data generated for a
 * pitch. Two mechanisms keep the two apart and must never be weakened:
 *
 *   1. Person-level types carry a literal `synthetic: true` field. It is not
 *      optional and not a boolean: the type system refuses a record that claims
 *      to be real.
 *   2. Every fixture file is wrapped in {@link ColombiaFixtureFile}, whose
 *      `synthetic` flag drives the `DATOS DE DEMOSTRACIÓN` banner.
 *
 * Real figures render through `<Traced/>` with a `ColombiaCitation` id.
 * Synthetic figures render with a demo label instead. Never the other way round.
 */

/* ─── Situation reports (the UNGRD balance) ──────────────────────────────── */

/**
 * The 16 damage counters the UNGRD balance is reported in, in the order the
 * President read them. Kept as one named shape so a zone, a report and a
 * sector scoreboard all speak the same vocabulary.
 */
export interface SituationFigures {
  /** Confirmed dead. */
  dead: number;
  /** Injured. */
  injured: number;
  /** Reported missing — the stated top government priority. */
  missing: number;
  /** Households registered as affected. */
  families_affected: number;
  /** People registered as affected. */
  people_affected: number;
  /** Homes destroyed (unrecoverable). */
  homes_destroyed: number;
  /** Homes damaged but standing. */
  homes_damaged: number;
  /** Buildings fully collapsed. */
  buildings_collapsed: number;
  /** Educational centers with damage. */
  schools_damaged: number;
  /** Community centers affected. */
  community_centers: number;
  /** Health centers with structural failures. */
  health_centers: number;
  /** Pedestrian bridges down. */
  ped_bridges: number;
  /** Vehicle bridges affected. */
  road_bridges: number;
  /** Roadways affected. */
  roads_affected: number;
  /** Aqueducts compromised. */
  aqueducts: number;
  /** Airports affected. */
  airports: number;
}

/**
 * How much of a report is official record versus demo reconstruction.
 *
 * `oficial_transcrito` — figures read aloud in the 2026-08-12 presidential
 * address and transcribed verbatim; cite them.
 * `reconstruido_demo` — an earlier snapshot invented so the platform can show a
 * trend. Plausible, internally consistent, and NOT an official balance. Label it.
 */
export type ReportProvenance = "oficial_transcrito" | "reconstruido_demo";

/**
 * One UNGRD balance snapshot. Snapshots (rather than deltas) are the storage
 * unit so any two reports subtract into a trend, and the KPI wall can
 * time-travel to a past reading without recomputation.
 */
export interface SituationReport {
  report_id: string;
  /** ISO-8601 timestamp of publication. */
  published_at: string;
  /** Issuing body as it should be displayed, e.g. "UNGRD". */
  source: string;
  figures: SituationFigures;
  /** Markdown note shown under the wall — scope caveats, what changed, why. */
  note_md?: string;
  provenance: ReportProvenance;
  /** Citation id into citations-colombia.json. Required when provenance is official. */
  citation_id?: string;
}

/* ─── Geography ──────────────────────────────────────────────────────────── */

/** DIVIPOLA department code of the five hardest-hit departments. */
export type ColombiaDeptCode = "27" | "66" | "63" | "17" | "76";

/**
 * The nine other departments inside the declared emergency. Decreto 1171
 * names Antioquia, Cauca, Cundinamarca, Huila, Norte de Santander, Tolima y
 * Putumayo junto a los cinco de arriba, «y otros»; UNGRD cuenta 14
 * departamentos y 403 municipios afectados. Nariño y Córdoba completan los 14
 * [ASSUMPTION: el decreto dice «y otros» sin nombrarlos — se eligen los dos
 * departamentos vecinos del bloque afectado].
 */
export type ColombiaSecondaryDeptCode =
  | "05" // Antioquia
  | "19" // Cauca
  | "23" // Córdoba
  | "25" // Cundinamarca
  | "41" // Huila
  | "52" // Nariño
  | "54" // Norte de Santander
  | "73" // Tolima
  | "86"; // Putumayo

/** Any of the 14 departments UNGRD reports affected (cita: col-ungrd-alcance-2026-08-12). */
export type ColombiaAffectedDeptCode = ColombiaDeptCode | ColombiaSecondaryDeptCode;

/** 1 = marginal, 5 = catastrophic. Drives the choropleth ramp and the dot. */
export type ZoneSeverity = 1 | 2 | 3 | 4 | 5;

/**
 * An affected geography — a department when `municipality_code` is absent, a
 * municipality when it is present. Both levels live in one array so a
 * choropleth and a drill-down list read the same file.
 *
 * Consistency contract held by the fixture: municipality figures sum exactly to
 * their department, and departments sum exactly to the national Aug-12 balance.
 */
export interface AffectedZone {
  dept_code: ColombiaAffectedDeptCode;
  dept_name: string;
  /** Full 5-digit DIVIPOLA code. Absent on department rows. */
  municipality_code?: string;
  municipality?: string;
  severity: ZoneSeverity;
  /** Great-circle distance from the epicenter, km. */
  epicentro_km?: number;
  lat?: number;
  lng?: number;
  /** Subset of the national counters attributable to this zone. */
  stats?: Partial<SituationFigures>;
  /**
   * Ids into citations-colombia.json backing the REAL facts this row carries
   * (its inclusion in the emergency, its severity reading, a real counter).
   * The demo-allocated stats of the core five departments are NOT covered by
   * these ids — the file-level source_note governs those.
   */
  citation_ids?: string[];
}

/* ─── Fondo Milagro ──────────────────────────────────────────────────────── */

/** Who is on the other side of a ledger movement. */
export type CounterpartyType =
  | "nacion"
  | "privado"
  | "internacional"
  | "multilateral"
  | "persona";

/**
 * One hash-chained ledger row of the Fondo Milagro.
 *
 * The chain is the point: `hash` = sha256 over the canonical JSON of the entry
 * with `hash` removed, prefixed by `prev_hash`. Recomputing it in the browser
 * makes a silent edit to any past row detectable, which is what a
 * radical-transparency fund has to be able to prove. The genesis row's
 * `prev_hash` is 64 zeros. See `scripts/colombia/build-fixture-chain.ts` —
 * that script is the single writer of these two fields.
 */
export interface FondoLedgerEntry {
  id: string;
  /** ISO-8601 timestamp of the movement. */
  ts: string;
  /** `in` = contribution received, `out` = disbursement made. */
  direction: "in" | "out";
  amount_cop: number;
  /** Convenience conversion at the rate recorded in the fixture envelope. */
  amount_usd?: number;
  counterparty: string;
  counterparty_type: CounterpartyType;
  /** Vehicle of the movement: "aporte presupuestal", "giro a contrato", … */
  instrument: string;
  /** Links an `out` movement to a ReconstructionProject. */
  project_id?: string;
  description: string;
  /** Supporting document (decree, contract, receipt). */
  doc_url?: string;
  /** sha256 of this entry, 64 lowercase hex. Written by the chain builder. */
  hash: string;
  /** `hash` of the previous entry; 64 zeros on the genesis row. */
  prev_hash: string;
}

/* ─── Reconstruction ─────────────────────────────────────────────────────── */

/** The eight rebuild sectors, matched to the damage counters. */
export type ProjectSector =
  | "salud"
  | "educacion"
  | "vivienda"
  | "vias"
  | "puentes"
  | "acueductos"
  | "aeropuertos"
  | "comunitario";

/** Where a project sits in the public-works pipeline. */
export type ProjectStatus =
  | "identificado"
  | "estructuracion"
  | "contratacion"
  | "ejecucion"
  | "entregado";

/** An automatically raised integrity or execution risk on a project. */
export interface RiskFlag {
  /** Stable rule code, e.g. "avance_financiero_adelantado". */
  code: string;
  severity: "info" | "warn" | "critical";
  label_es: string;
  /** Why the rule fired, in plain Spanish. Shown next to the flag. */
  detail_md?: string;
}

/** One reconstruction work, from identification to delivery. */
export interface ReconstructionProject {
  project_id: string;
  name: string;
  sector: ProjectSector;
  dept_code: ColombiaDeptCode;
  municipality?: string;
  status: ProjectStatus;
  budget_cop: number;
  committed_cop: number;
  disbursed_cop: number;
  /** Physical completion, 0-100. Diverging from the financial % is the signal. */
  physical_progress_pct: number;
  contractor?: string;
  /** SECOP II process link. Placeholder in fixtures. */
  secop_url?: string;
  start_date?: string;
  target_date?: string;
  lat?: number;
  lng?: number;
  photos?: string[];
  flags?: RiskFlag[];
}

/* ─── Relief programs ────────────────────────────────────────────────────── */

/** The five relief measures announced on 2026-08-12. */
export type ReliefProgramId =
  | "servicios_publicos"
  | "arriendo"
  | "tributario"
  | "apoyo_familias"
  | "apoyo_comerciantes";

/** Where a household stands in one program. */
export type EligibilityStatus =
  | "elegible"
  | "en_revision"
  | "aprobado"
  | "pagado"
  | "no_elegible";

/** An announced relief measure and how far it has actually travelled. */
export interface ReliefProgram {
  id: ReliefProgramId;
  name_es: string;
  /** Decree number once it exists. Absent while status is "anunciado". */
  decree_ref?: string;
  status: "anunciado" | "decretado" | "operativo" | "pagando";
  beneficiaries_target?: number;
  beneficiaries_reached?: number;
  budget_cop?: number;
  disbursed_cop?: number;
  /** Announcement quote backing this program (see quote_source for provenance). */
  quote_es?: string;
  /** How the Spanish quote was obtained — the address only survives as auto-translated subtitles. */
  quote_source?: QuoteSource;
  /** Citation id for the announcement. */
  citation_id?: string;
}

/* ─── People (synthetic only) ────────────────────────────────────────────── */

/**
 * A household in the Registro Único de Damnificados.
 *
 * SYNTHETIC BY CONSTRUCTION. `synthetic: true` is a literal type, so a real
 * record cannot be assigned to this shape without changing this file — which is
 * the review checkpoint. There is no name, document number or address field
 * anywhere in this type; identity is a generated `household_id` and, for the
 * deduplication demo only, an opaque `head_alias` token.
 */
export interface DamnificadoHousehold {
  household_id: string;
  registered_at: string;
  dept_code: ColombiaDeptCode;
  municipality: string;
  /** Number of people in the household. */
  members: number;
  dwelling_status: "destruida" | "danada" | "habitable";
  shelter_id?: string;
  /** Free tags: "agua", "medicamentos", "negocio_afectado", … */
  needs: string[];
  eligibility: Record<ReliefProgramId, EligibilityStatus>;
  /**
   * Opaque token standing in for the household head, e.g. "TITULAR-4F2A".
   * Exists so the dedup demo has something to fuzzy-match on. Never a name.
   */
  head_alias?: string;
  synthetic: true;
}

/**
 * One missing-person case in the Person Finder.
 *
 * SYNTHETIC BY CONSTRUCTION, same rule as the household. Deliberately no name
 * field: cards show `initials` plus the case id, which is the privacy-by-design
 * posture a real deployment should also take.
 */
export interface MissingPersonCase {
  case_id: string;
  status: "desaparecido" | "localizado_vivo" | "confirmado_fallecido";
  reported_at: string;
  dept_code: ColombiaDeptCode;
  municipality: string;
  /** Markdown: where and when the person was last seen. */
  last_seen_md?: string;
  /** Bucketed, never an exact age: "0-12", "13-17", "18-29", … */
  age_range: string;
  sex: "F" | "M" | "NR";
  /** Two-letter synthetic initials for display, e.g. "J.M.". */
  initials?: string;
  /** ISO date the case was resolved, when status is no longer "desaparecido". */
  resolved_at?: string;
  synthetic: true;
}

/** A shelter in the municipal network. */
export interface Shelter {
  shelter_id: string;
  name: string;
  dept_code: ColombiaDeptCode;
  municipality: string;
  lat?: number;
  lng?: number;
  capacity: number;
  occupancy: number;
  /** "agua", "energia", "salud", "psicosocial", "cocina", "conectividad". */
  services: string[];
  manager_org: string;
}

/* ─── Humanitarian logistics ─────────────────────────────────────────────── */

/** One aid movement in the «Colombia Un Solo Corazón» operation. */
export interface AidShipment {
  shipment_id: string;
  ts: string;
  /** Collection point or partner warehouse it left from. */
  origin_point: string;
  destination_municipality: string;
  /** `fluvial` matters: it is the only way into much of Chocó. */
  mode: "aereo" | "terrestre" | "fluvial";
  category:
    | "alimentos"
    | "agua"
    | "medicinas"
    | "kits"
    | "carpas"
    | "combustible"
    | "equipos";
  tons?: number;
  units?: number;
  partner?: string;
  status: "acopio" | "transito" | "entregado";
}

/** A donation collection point, in Colombia or in the diaspora. */
export interface CollectionPoint {
  point_id: string;
  name: string;
  city: string;
  country: string;
  lat?: number;
  lng?: number;
  active: boolean;
  operator: string;
}

/* ─── Accountability ─────────────────────────────────────────────────────── */

/** Thematic bucket of an announced commitment. */
export type PromiseCategory =
  | "emergencia"
  | "alivios"
  | "fondo"
  | "reconstruccion"
  | "reactivacion"
  | "busqueda"
  | "humanitario"
  | "institucional";

/**
 * Where a promise's Spanish text comes from.
 *
 * The only recording available is an auto-translated English caption track, so
 * `reconstruida_de_traduccion` is honest about what the reader is seeing: the
 * announced content rendered back into clean Spanish, faithful in substance but
 * not a certified transcript. Use `transcrita_es` only for text taken from a
 * Spanish-language source of record.
 */
export type QuoteSource = "transcrita_es" | "reconstruida_de_traduccion";

/** One tracked commitment from the address — the accountability spine. */
export interface PromiseItem {
  promise_id: string;
  /** The commitment in Spanish, as announced. */
  quote_es: string;
  quote_source: QuoteSource;
  category: PromiseCategory;
  /** ISO date of the announcement. */
  announced_at: string;
  status: "anunciado" | "en_diseno" | "decretado" | "operativo" | "cumplido";
  /** Decree, contract or press link that evidences a status change. */
  evidence_url?: string;
  /** Citation id for the announcement itself. */
  citation_id?: string;
  /** Optional quantified target, rendered as a progress bar. */
  metric?: { label_es: string; current: number; target: number; unit: string };
  /** Who made the commitment, when it was not the President. */
  speaker?: string;
}

/** A source record backing a real figure on any Colombia surface. */
export interface ColombiaCitation {
  id: string;
  source: string;
  title: string;
  url?: string;
  year: number;
  retrieved_at: string;
  /** Free note: scope, caveat, or why the record is indirect. */
  note?: string;
}

/* ─── Fixture envelope ───────────────────────────────────────────────────── */

/**
 * Every Colombia data file is this envelope, fixture or real.
 *
 * `synthetic` is what the DemoBanner reads, so it is required and never
 * inferred. Real data files ship the same envelope with `synthetic:
 * false`, which is what lets a UI swap source by changing a path and nothing else.
 */
export interface ColombiaFixtureMeta {
  synthetic: boolean;
  /** ISO-8601 build timestamp. */
  generated_at: string;
  /** What is real here, what is not, and where the real part came from. */
  source_note: string;
  count: number;
  /** Citation ids covering the real figures in this file. */
  citations?: string[];
  /** COP per USD used for every `amount_usd` in this file. */
  usd_rate_cop?: number;
}

export type ColombiaFixtureFile<K extends string, T> = ColombiaFixtureMeta & Record<K, T[]>;

/** Named file shapes — what `useColombiaData` returns for each fixture. */
export type SituationReportsFile = ColombiaFixtureFile<"reports", SituationReport>;
export type AffectedZonesFile = ColombiaFixtureFile<"zones", AffectedZone>;
export type FondoLedgerFile = ColombiaFixtureFile<"entries", FondoLedgerEntry>;
export type ReconstructionProjectsFile = ColombiaFixtureFile<"projects", ReconstructionProject>;
export type ReliefProgramsFile = ColombiaFixtureFile<"programs", ReliefProgram>;
export type HouseholdsFile = ColombiaFixtureFile<"households", DamnificadoHousehold>;
export type MissingPersonsFile = ColombiaFixtureFile<"cases", MissingPersonCase>;
export type SheltersFile = ColombiaFixtureFile<"shelters", Shelter>;
export type AidShipmentsFile = ColombiaFixtureFile<"shipments", AidShipment>;
export type CollectionPointsFile = ColombiaFixtureFile<"points", CollectionPoint>;
export type PromisesFile = ColombiaFixtureFile<"promises", PromiseItem>;
/**
 * The one file whose array key collides with the envelope's own `citations?:
 * string[]` field. Routing it through `ColombiaFixtureFile` intersects the two,
 * and TypeScript resolves the element type from the first constituent — so
 * `citations.find(c => c.id)` sees `string` and fails with TS2339. The envelope
 * meta is reused minus that key instead.
 */
export type CitationsColombiaFile = Omit<ColombiaFixtureMeta, "citations"> & {
  citations: ColombiaCitation[];
};

/* ─── Constants shared across surfaces ────────────────────────────────────── */

/** DIVIPOLA code → department name, for the five hardest-hit departments. */
export const COLOMBIA_DEPT_NAMES: Record<ColombiaDeptCode, string> = {
  "27": "Chocó",
  "66": "Risaralda",
  "63": "Quindío",
  "17": "Caldas",
  "76": "Valle del Cauca",
};

/** DIVIPOLA code → name for all 14 departments UNGRD reports affected. */
export const COLOMBIA_AFFECTED_DEPT_NAMES: Record<ColombiaAffectedDeptCode, string> = {
  ...COLOMBIA_DEPT_NAMES,
  "05": "Antioquia",
  "19": "Cauca",
  "23": "Córdoba",
  "25": "Cundinamarca",
  "41": "Huila",
  "52": "Nariño",
  "54": "Norte de Santander",
  "73": "Tolima",
  "86": "Putumayo",
};

/** Whether an affected-department code is one of the five hardest hit. */
export const isCoreDeptCode = (code: ColombiaAffectedDeptCode): code is ColombiaDeptCode =>
  Object.prototype.hasOwnProperty.call(COLOMBIA_DEPT_NAMES, code);

/**
 * Epicenter of the 2026-08-10 Mw 7.4 event: San José del Palmar (Chocó),
 * deep intraslab rupture at ~103 km (SGC). The point coordinates are an
 * [ASSUMPTION]: SGC's record in our sources gives only the municipality and
 * depth; 4°50′N 76°14′O places the point inside San José del Palmar, ~1.1 km
 * from USGS us6000tjl2 (110.3 km at 4.8436°N 76.2422°O — same event, see
 * public/data/colombia/real/seismic-events.json). Citation:
 * col-sgc-epicentro-2026-08-10 in citations-colombia.json.
 */
export const COLOMBIA_EPICENTER = { lat: 4.8333, lng: -76.2333, depth_km: 103, magnitude: 7.4 } as const;
