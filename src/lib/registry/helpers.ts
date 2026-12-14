/**
 * Shared deep-link helpers for source-registry slices.
 *
 * Citation ids minted by the multi-source ingestion layer follow
 * `<prefix>-<iso>-<year>` (ISO3 lowercase, or `latam` for the regional mean).
 */

export interface MultiIdParts {
  prefix: string;
  iso3?: string;
  isLatam: boolean;
  year?: number;
}

/** ISO3 → ISO2 used by data.worldbank.org/indicator?locations= and similar. */
export const ISO3_TO_ISO2_WB: Record<string, string> = {
  ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO",
  CRI: "CR", CUB: "CU", DOM: "DO", ECU: "EC", SLV: "SV", GTM: "GT",
  GUY: "GY", HTI: "HT", HND: "HN", JAM: "JM", MEX: "MX", NIC: "NI",
  PAN: "PA", PRY: "PY", PER: "PE", SUR: "SR", TTO: "TT", URY: "UY",
  VEN: "VE", USA: "US", CAN: "CA",
};

/** ISO3 → Transparency International / Ember country-page slug (verified resolvable). */
export const ISO3_TO_TI_SLUG: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic",
  ECU: "ecuador", GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti",
  JAM: "jamaica", MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru",
  PRY: "paraguay", SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago",
  URY: "uruguay", VEN: "venezuela",
};

/**
 * RSF World Press Freedom Index country slugs — also used by ND-GAIN deep-links
 * (same lowercase, hyphen-joined English name convention).
 */
export const RSF_COUNTRY_SLUGS: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-republic", ECU: "ecuador",
  GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti", JAM: "jamaica",
  MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru", PRY: "paraguay",
  SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-and-tobago", URY: "uruguay", VEN: "venezuela",
};

const WJP_CONNECTORS = new Set(["and", "of", "the"]);

/** WJP country pages use Title-Cased, hyphen-joined English names. */
export function wjpCountryPath(iso3: string): string | undefined {
  const slug = ISO3_TO_TI_SLUG[iso3];
  if (!slug) return undefined;
  return slug
    .split("-")
    .map((w) => (WJP_CONNECTORS.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join("-");
}

export function parseMultiId(id: string): MultiIdParts {
  const tokens = id.split("-");
  let year: number | undefined;
  if (/^\d{4}$/.test(tokens[tokens.length - 1] ?? "")) year = Number(tokens.pop());
  let iso3: string | undefined;
  let isLatam = false;
  const geo = tokens[tokens.length - 1] ?? "";
  if (geo === "latam") { isLatam = true; tokens.pop(); }
  else if (/^[a-z]{3}$/.test(geo)) { iso3 = geo.toUpperCase(); tokens.pop(); }
  return { prefix: tokens.join("-"), iso3, isLatam, year };
}
