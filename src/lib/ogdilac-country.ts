/**
 * OGDILAC country sheet — figures read from the public API on 2026-10-02
 * and shown on the atlas country snapshot. Eight series from this extract
 * also enter the pillars (DGI, GCI, NRI, and five enabler-dimension shares). The catalogues,
 * trust lists, IDB projects and the reprinted EGDI, GTMI, ILIA and GAIR do not.
 *
 * Refresh: capture the raw pack in a browser session (prod-back.ogdilac.org
 * is behind Cloudflare) and run
 *   node scripts/sources/gap/wave-g/compact-ogdilac.mjs <raw-pack.json>
 */
import type { Citation } from "@/types/parameter";

export const OGDILAC_RETRIEVED = "2026-10-02";

/** Atlas countries OGDILAC actually publishes. Cuba is not among them. */
export const OGDILAC_ISO3 = [
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "DOM", "ECU", "GTM",
  "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV",
  "SUR", "TTO", "URY", "VEN",
] as const;

const ISO2: Record<string, string> = {
  ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO", CRI: "CR",
  DOM: "DO", ECU: "EC", SLV: "SV", GTM: "GT", GUY: "GY", HND: "HN", HTI: "HT",
  JAM: "JM", MEX: "MX", NIC: "NI", PAN: "PA", PRY: "PY", PER: "PE", SUR: "SR",
  TTO: "TT", URY: "UY", VEN: "VE",
};

const FICHA_FIELDS = new Set([
  "enablers", "aigov", "aireg", "aisys", "lotl", "projects",
  "dgi", "gci", "nri", "habilitadores",
]);

export function hasOgdilac(iso3: string): boolean {
  return (OGDILAC_ISO3 as readonly string[]).includes(iso3);
}

/** Three decimals, matching the figure OGDILAC prints (0.90059 → "0.901"). */
export function printIndex(value: number): string {
  return value.toFixed(3);
}

export function fichaUrl(iso3: string): string {
  const iso2 = ISO2[iso3];
  return iso2
    ? `https://ogdilac.org/datos/fichaPais?country=${iso2}`
    : "https://ogdilac.org/datos/indices-internacionales";
}

/**
 * Deep link for an `ogdilac-*` citation id. More specific than the registry
 * landing. Project ids that carry no country fall back to the indices page,
 * never to the bare host.
 */
export function ogdilacDeepLink(citationId: string): string {
  const parts = citationId.toLowerCase().split("-");
  const head = parts[1] ?? "";
  // ogdilac-hab-inst-ury-2026 → iso at parts[3]. ogdilac-idx-onu-ury-2024 → parts[3].
  // ogdilac-sub-gci-technical-measures-ury-2024 → the column varies, iso sits before the year.
  const iso3 = head === "idx" || head === "hab"
    ? parts[3]
    : head === "sub"
      ? parts[parts.length - 2]
      : FICHA_FIELDS.has(head) || head === "evid"
        ? parts[2]
        : "";
  if (iso3 && ISO2[iso3.toUpperCase()]) return fichaUrl(iso3.toUpperCase());
  return "https://ogdilac.org/datos/indices-internacionales";
}

export function enablerEvidenceId(iso3: string, enablerId: number): string {
  return `ogdilac-evid-${iso3.toLowerCase()}-${enablerId}`;
}

export interface OgdilacSub {
  column: string;
  value: number;
}

export interface OgdilacIndex {
  code: string;
  series: { year: number; value: number }[];
  latest: {
    year: number;
    value: number;
    world_rank: number | null;
    alc_rank: number | null;
    edition_rank: number | null;
    subs: OgdilacSub[];
  };
}

export interface OgdilacEnablerCell {
  id: number;
  status: string;
  link: string | null;
  updated: string | null;
}

export interface OgdilacRecord {
  id: number;
  name: string;
  type?: string;
  status?: string;
  year: number | null;
  body?: string;
  link?: string | null;
  in_force?: boolean;
  entity?: string;
  sector?: string;
  level?: string;
}

export interface OgdilacProject {
  id: string;
  name: string;
  year: number | null;
  status: string;
  sector: string;
  cost: number | null;
  url: string | null;
}

export interface OgdilacSheet {
  iso3: string;
  iso2: string;
  retrieved_at: string;
  ficha: string;
  enablers: OgdilacEnablerCell[];
  indices: OgdilacIndex[];
  governance: OgdilacRecord[];
  regulation: OgdilacRecord[];
  systems: OgdilacRecord[];
  lotl: { name: string; services: string[] }[];
  projects: OgdilacProject[];
}

export interface OgdilacCatalog {
  retrieved_at: string;
  source: string;
  dimensions: { id: number; name: string }[];
  enablers: { id: number; dimension_id: number; name: string; description: string }[];
  subindices: { org: string; column: string; name_es: string }[];
}

export interface EnablerSummary {
  total: number;
  yes: number;
  developing: number;
  no: number;
  other: number;
  linked: number;
  updated: string | null;
}

export function summarizeEnablers(cells: OgdilacEnablerCell[]): EnablerSummary {
  const out: EnablerSummary = {
    total: cells.length, yes: 0, developing: 0, no: 0, other: 0, linked: 0, updated: null,
  };
  for (const cell of cells) {
    if (cell.status === "SI") out.yes += 1;
    else if (cell.status === "En Desarrollo") out.developing += 1;
    else if (cell.status === "NO") out.no += 1;
    else out.other += 1;
    if (cell.link) out.linked += 1;
    if (cell.updated && (!out.updated || cell.updated > out.updated)) out.updated = cell.updated;
  }
  return out;
}

/** GCI, GAIR, NRI and ILIA are 0–100 at the publisher. OGDILAC prints 0–1. */
export const INDEX_NORMALIZED = new Set(["UIT", "GAIR", "NRI", "ILIA"]);

const SUB_LABELS: Record<string, { es: string; en: string; pt: string }> = {
  hci_human_capital_index: { es: "Capital humano", en: "Human capital", pt: "Capital humano" },
  si_online_service_index: { es: "Servicios en línea", en: "Online services", pt: "Serviços on-line" },
  tii_telecom_infrastructure_index: { es: "Infraestructura de telecomunicaciones", en: "Telecom infrastructure", pt: "Infraestrutura de telecomunicações" },
  cgsi_core_gov_systems_index: { es: "Sistemas gubernamentales básicos", en: "Core government systems", pt: "Sistemas governamentais básicos" },
  dcei_digital_citizen_engagement_index: { es: "Participación ciudadana digital", en: "Digital citizen engagement", pt: "Participação cidadã digital" },
  gtei_govtech_enablers_index: { es: "Habilitadores GovTech", en: "GovTech enablers", pt: "Habilitadores GovTech" },
  psdi_public_service_delivery_index: { es: "Prestación de servicios públicos", en: "Public service delivery", pt: "Prestação de serviços públicos" },
  capacity_development: { es: "Desarrollo de capacidades", en: "Capacity development", pt: "Desenvolvimento de capacidades" },
  cooperation_measures: { es: "Cooperación", en: "Cooperation", pt: "Cooperação" },
  legal_measures: { es: "Medidas legales", en: "Legal measures", pt: "Medidas legais" },
  organizational_measures: { es: "Medidas organizacionales", en: "Organizational measures", pt: "Medidas organizacionais" },
  technical_measures: { es: "Medidas técnicas", en: "Technical measures", pt: "Medidas técnicas" },
  technology: { es: "Tecnología", en: "Technology", pt: "Tecnologia" },
  people: { es: "Personas", en: "People", pt: "Pessoas" },
  governance: { es: "Gobernanza", en: "Governance", pt: "Governança" },
  impact: { es: "Impacto", en: "Impact", pt: "Impacto" },
  pub_adopt: { es: "Adopción en el sector público", en: "Public-sector adoption", pt: "Adoção no setor público" },
  policy_cap: { es: "Capacidad de políticas", en: "Policy capacity", pt: "Capacidade de políticas" },
  dev_diff: { es: "Desarrollo y difusión", en: "Development and diffusion", pt: "Desenvolvimento e difusão" },
  ai_infra: { es: "Infraestructura de IA", en: "AI infrastructure", pt: "Infraestrutura de IA" },
  resilience: { es: "Resiliencia", en: "Resilience", pt: "Resiliência" },
  factores_habilitantes: { es: "Factores habilitantes", en: "Enabling factors", pt: "Fatores habilitadores" },
  investigacion_desarrollo_adopcion: { es: "Investigación, desarrollo y adopción", en: "Research, development and adoption", pt: "Pesquisa, desenvolvimento e adoção" },
  gobernanza: { es: "Gobernanza", en: "Governance", pt: "Governança" },
  open_by_default: { es: "Abierto por defecto", en: "Open by default", pt: "Aberto por padrão" },
  data_driven_public_sector: { es: "Sector público basado en datos", en: "Data-driven public sector", pt: "Setor público baseado em dados" },
  digital_by_design: { es: "Digital por diseño", en: "Digital by design", pt: "Digital por desenho" },
  goverment_as_platform: { es: "Gobierno como plataforma", en: "Government as a platform", pt: "Governo como plataforma" },
  proactiveness: { es: "Proactividad", en: "Proactiveness", pt: "Proatividade" },
  user_driven: { es: "Orientado al usuario", en: "User-driven", pt: "Orientado ao usuário" },
};

export function subindexLabel(column: string, lang: "es" | "en" | "pt"): string {
  return SUB_LABELS[column]?.[lang] ?? column;
}

export function subindexColumns(): string[] {
  return Object.keys(SUB_LABELS);
}

function cite(id: string, title: string, url: string, year?: number): Citation {
  return {
    id,
    source: "OGDILAC",
    title,
    url,
    retrieved_at: OGDILAC_RETRIEVED,
    year,
  };
}

export function indexCitationId(code: string, iso3: string, year: number): string {
  return `ogdilac-idx-${code.toLowerCase()}-${iso3.toLowerCase()}-${year}`;
}

export function projectCitationId(oper: string): string {
  return `ogdilac-proj-${oper.toLowerCase()}`;
}

const ACTIVE_BID_STATUS = ["Implementación", "Preparación"] as const;

/** Projects still open. Closed and cancelled stay in the sheet, out of this list. */
export function activeBidProjects(projects: OgdilacProject[]): OgdilacProject[] {
  const rank = new Map<string, number>(ACTIVE_BID_STATUS.map((status, i) => [status, i]));
  return projects
    .filter((project) => rank.has(project.status))
    .sort((a, b) => (rank.get(a.status)! - rank.get(b.status)!) || ((b.year ?? 0) - (a.year ?? 0)));
}

/** One citation per enabler cell that carries an http evidence link. */
export function evidenceCitations(sheet: OgdilacSheet, catalog: OgdilacCatalog): Citation[] {
  const names = new Map(catalog.enablers.map((e) => [e.id, e.name]));
  const out: Citation[] = [];
  for (const cell of sheet.enablers) {
    if (!cell.link?.startsWith("http")) continue;
    out.push(cite(
      enablerEvidenceId(sheet.iso3, cell.id),
      `${names.get(cell.id) ?? "Habilitador"} · ${sheet.iso3}`,
      cell.link,
    ));
  }
  return out;
}

/** One citation per traced figure on the country sheet. */
export function citationsFor(sheet: OgdilacSheet, catalog?: OgdilacCatalog): Citation[] {
  const iso = sheet.iso3.toLowerCase();
  const ficha = sheet.ficha;
  const out: Citation[] = [];
  for (const index of sheet.indices) {
    out.push(cite(
      indexCitationId(index.code, sheet.iso3, index.latest.year),
      `${index.code} ${index.latest.year} · ${sheet.iso3} · ${printIndex(index.latest.value)}`,
      ficha,
      index.latest.year,
    ));
  }
  out.push(cite(`ogdilac-enablers-${iso}`, `Habilitadores digitales · ${sheet.iso3}`, ficha));
  if (catalog) out.push(...evidenceCitations(sheet, catalog));
  out.push(cite(`ogdilac-aigov-${iso}`, `Gobernanza de IA · ${sheet.iso3}`, "https://ogdilac.org/ia-region/gobernanza"));
  out.push(cite(`ogdilac-aireg-${iso}`, `Regulación de IA · ${sheet.iso3}`, "https://ogdilac.org/ia-region/regulacion"));
  out.push(cite(`ogdilac-aisys-${iso}`, `Sistemas de IA · ${sheet.iso3}`, "https://ogdilac.org/ia-region/sistemas"));
  out.push(cite(`ogdilac-lotl-${iso}`, `Lista de confianza · ${sheet.iso3}`, "https://ogdilac.org/gobierno-digital/sign"));
  out.push(cite(`ogdilac-projects-${iso}`, `Proyectos BID · ${sheet.iso3}`, ficha));
  for (const project of sheet.projects) {
    out.push(cite(
      projectCitationId(project.id),
      `${project.id} · ${project.name}`,
      project.url || ficha,
      project.year ?? undefined,
    ));
  }
  return out;
}
