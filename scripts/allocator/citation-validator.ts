/**
 * Validator for allocator-panel citations and instrument-delta docs
 * (public/data/allocator/**). Enforces the honesty contract structurally:
 *
 * - every citation deep-links into an allowlisted OFFICIAL public domain
 *   (central banks, regulators, official gazettes, the GEMs consortium);
 *   a bare landing page ("https://host/") is rejected, mirroring
 *   check-source-links.ts's fail-closed rule;
 * - a doc may claim status "delta" only with both version permalinks AND at
 *   least one parsed provision-level change; "blocked" requires a stated
 *   reason; "no-delta" must not carry a delta; and the amendment chain must
 *   END at that delta, because the panel reports the chain's length as a
 *   count and a truncated chain understates how often the instrument moved;
 * - a rolodex entry names a person only when an official deep link vouches for
 *   them in that office; the same deep-link bar applies to the incumbent proof
 *   and the directory page, so an institutional homepage can never stand in for
 *   evidence. Entries with no such source stay honestly institution-level;
 * - ids are lowercase kebab and MUST NOT sit in the uppercase-ISO3 namespace
 *   owned by regulation-instrument ids (source-registry.ts partition);
 * - *_sha256 fields must be real full 64-hex digests (check-provenance.ts
 *   scans every JSON under public/data);
 * - no em-dashes in user-visible strings (check-emdash-drift house rule).
 *
 * Pure functions, no I/O: the bake script and the unit tests are the callers.
 */

import type {
  AllocatorCitation,
  InstrumentDeltaDoc,
  RolodexEntry,
} from "../../src/types/allocator";

/** Registered public domains whose subpages count as official primary sources. */
export const OFFICIAL_DOMAINS = [
  "bcb.gov.br",
  "banxico.org.mx",
  "superfinanciera.gov.co",
  "banrep.gov.co",
  "cnbv.gob.mx",
  "dof.gob.mx",
  "gob.mx",
  "gov.br",
  "in.gov.br",
  "bcrp.gob.pe",
  "sbs.gob.pe",
  "bcentral.cl",
  "cmfchile.cl",
  "bcra.gob.ar",
  "gemsriskdatabase.org",
  "worldbank.org",
] as const;

const CITATION_KINDS = new Set(["central-bank", "regulator", "gazette", "gems"]);
const DELTA_STATUSES = new Set(["delta", "no-delta", "blocked"]);
const ISO3_RE = /^[A-Z]{3}$/;
const KEBAB_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_RE = /^(?:sha256:)?[0-9a-f]{64}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EM_DASH = "—";

export function hostIsOfficial(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return OFFICIAL_DOMAINS.some(
    (d) => host === d || host.endsWith(`.${d}`),
  );
}

/**
 * A source vouches for a claim only if it points at the specific record. A bare
 * landing page ("https://host/") is evidence of nothing, so every URL in this
 * lane (citations, incumbent proof, directory pages) must be a deep link.
 */
export function isDeepLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.pathname !== "/" && u.pathname !== "" || u.search.length > 0;
  } catch {
    return false;
  }
}

function checkVisibleString(value: string | undefined, field: string, issues: string[]) {
  if (value && value.includes(EM_DASH)) {
    issues.push(`${field}: contains an em-dash (banned in user-visible strings)`);
  }
}

export function validateCitation(c: AllocatorCitation): string[] {
  const issues: string[] = [];
  if (!c.id || !KEBAB_ID_RE.test(c.id)) {
    issues.push(`id "${c.id}": must be lowercase kebab-case`);
  }
  if (c.id && /^[A-Z]{3}-/.test(c.id)) {
    issues.push(`id "${c.id}": uppercase-ISO3 prefix collides with regulation-instrument ids`);
  }
  if (!c.source) issues.push(`${c.id}: missing source institution`);
  if (!c.title) issues.push(`${c.id}: missing title`);
  if (!c.kind || !CITATION_KINDS.has(c.kind)) {
    issues.push(`${c.id}: kind "${c.kind}" is not one of central-bank|regulator|gazette|gems`);
  }
  if (!c.url || !c.url.startsWith("https://")) {
    issues.push(`${c.id}: url must be https (${c.url})`);
  } else {
    if (!hostIsOfficial(c.url)) {
      issues.push(`${c.id}: url host is not an allowlisted official domain (${c.url})`);
    }
    if (!isDeepLink(c.url)) {
      issues.push(`${c.id}: url is a bare landing page, deep link required (${c.url})`);
    }
  }
  if (!c.retrieved_at || !ISO_DATE_RE.test(c.retrieved_at)) {
    issues.push(`${c.id}: retrieved_at must be an ISO date (got "${c.retrieved_at}")`);
  }
  if (c.year !== undefined && (c.year < 1990 || c.year > 2100)) {
    issues.push(`${c.id}: implausible year ${c.year}`);
  }
  checkVisibleString(c.title, `${c.id}.title`, issues);
  checkVisibleString(c.excerpt, `${c.id}.excerpt`, issues);
  return issues;
}

export function validateDeltaDoc(doc: InstrumentDeltaDoc): string[] {
  const issues: string[] = [];
  if (!doc.id || !doc.id.startsWith("delta-") || !KEBAB_ID_RE.test(doc.id)) {
    issues.push(`id "${doc.id}": must be lowercase kebab-case with "delta-" prefix`);
  }
  if (!ISO3_RE.test(doc.iso3)) issues.push(`${doc.id}: iso3 "${doc.iso3}" is not uppercase ISO3`);
  if (!doc.axis || !KEBAB_ID_RE.test(doc.axis)) issues.push(`${doc.id}: axis must be a kebab slug`);
  if (!doc.instrument) issues.push(`${doc.id}: missing instrument name`);
  if (!doc.authority) issues.push(`${doc.id}: missing authority`);
  if (!DELTA_STATUSES.has(doc.status)) {
    issues.push(`${doc.id}: status "${doc.status}" is not delta|no-delta|blocked`);
  }
  if (!doc.retrieved_at || !ISO_DATE_RE.test(doc.retrieved_at)) {
    issues.push(`${doc.id}: retrieved_at must be an ISO date`);
  }

  if (doc.status === "delta") {
    if (!doc.version_before?.url || !doc.version_after?.url) {
      issues.push(`${doc.id}: status "delta" requires permalinks for BOTH versions`);
    } else {
      for (const [which, ref] of [["version_before", doc.version_before], ["version_after", doc.version_after]] as const) {
        if (!ref.url.startsWith("https://") || !hostIsOfficial(ref.url)) {
          issues.push(`${doc.id}.${which}: url must be https on an official domain (${ref.url})`);
        }
      }
    }
    if (!doc.latest_delta || doc.latest_delta.changes.length === 0) {
      issues.push(`${doc.id}: status "delta" requires at least one provision-level change`);
    } else {
      for (const ch of doc.latest_delta.changes) {
        if (!ch.provision || ch.provision.trim().length === 0) {
          issues.push(`${doc.id}: change of kind "${ch.kind}" is missing its provision reference`);
        }
        checkVisibleString(ch.new_text_excerpt, `${doc.id}.change(${ch.provision})`, issues);
      }
    }
  }
  // The chain and the headline delta must agree about the most recent change.
  // `history` is contracted as the FULL amendment chain and the panel states
  // its length as a count, so a chain that ends somewhere other than
  // latest_delta (or that keeps a label-only stub where the parsed act
  // belongs) is under-reporting how often the instrument moved.
  if (doc.status === "delta" && doc.latest_delta && doc.history && doc.history.length > 0) {
    const tail = doc.history[doc.history.length - 1];
    if (tail.amending_act !== doc.latest_delta.amending_act) {
      issues.push(
        `${doc.id}: history ends at "${tail.amending_act}" but latest_delta is "${doc.latest_delta.amending_act}"; the chain must be the full log, oldest first`,
      );
    } else if (tail.changes.length !== doc.latest_delta.changes.length) {
      issues.push(
        `${doc.id}: history's "${tail.amending_act}" entry carries ${tail.changes.length} changes but latest_delta carries ${doc.latest_delta.changes.length}; a stub must not stand in for the parsed act`,
      );
    }
  }
  if (doc.status === "no-delta" && doc.latest_delta) {
    issues.push(`${doc.id}: status "no-delta" must not carry a latest_delta`);
  }
  if (doc.status === "blocked" && !doc.blocked_reason_es) {
    issues.push(`${doc.id}: status "blocked" requires blocked_reason_es (honest note)`);
  }

  if (!doc.citations || doc.citations.length === 0) {
    issues.push(`${doc.id}: at least one citation is required`);
  } else {
    for (const c of doc.citations) issues.push(...validateCitation(c));
    const hasPrimary = doc.citations.some((c) => c.kind !== "gems");
    if (!hasPrimary) {
      issues.push(`${doc.id}: needs at least one primary citation (central bank, regulator or gazette)`);
    }
  }

  if (doc.source_snapshot_sha256 && !SHA256_RE.test(doc.source_snapshot_sha256)) {
    issues.push(`${doc.id}: source_snapshot_sha256 is not a full 64-hex sha256`);
  }
  checkVisibleString(doc.subject_es, `${doc.id}.subject_es`, issues);
  checkVisibleString(doc.blocked_reason_es, `${doc.id}.blocked_reason_es`, issues);
  return issues;
}

export function validateRolodexEntry(e: RolodexEntry): string[] {
  const issues: string[] = [];
  if (!e.id || !e.id.startsWith("rolodex-") || !KEBAB_ID_RE.test(e.id)) {
    issues.push(`id "${e.id}": must be lowercase kebab-case with "rolodex-" prefix`);
  }
  if (!ISO3_RE.test(e.iso3)) issues.push(`${e.id}: iso3 "${e.iso3}" is not uppercase ISO3`);
  if (!e.axis || !KEBAB_ID_RE.test(e.axis)) issues.push(`${e.id}: axis must be a kebab slug`);
  if (!e.institution) issues.push(`${e.id}: missing institution`);
  if (!e.office_es) issues.push(`${e.id}: missing office title`);
  if (!e.directory_url || !e.directory_url.startsWith("https://") || !hostIsOfficial(e.directory_url)) {
    issues.push(`${e.id}: directory_url must be https on an official domain (${e.directory_url})`);
  } else if (!isDeepLink(e.directory_url)) {
    // The directory page is how a reader verifies the office; a homepage is not
    // a verification path.
    issues.push(`${e.id}: directory_url is a bare landing page, deep link required (${e.directory_url})`);
  }
  if (e.incumbent) {
    // A named person must be traceable to a fetched public primary source.
    // Naming a living public figure is the highest-stakes claim in this lane, so
    // the proof URL is held to the same deep-link bar as every other citation:
    // an institutional homepage does not vouch for who holds an office today.
    if (!e.incumbent.name) issues.push(`${e.id}: incumbent without a name`);
    if (!e.incumbent.cited_from) issues.push(`${e.id}: incumbent "${e.incumbent.name}" missing cited_from`);
    if (!e.incumbent.url || !e.incumbent.url.startsWith("https://") || !hostIsOfficial(e.incumbent.url)) {
      issues.push(`${e.id}: incumbent citation url must be https on an official domain`);
    } else if (!isDeepLink(e.incumbent.url)) {
      issues.push(
        `${e.id}: incumbent "${e.incumbent.name}" is vouched only by a bare landing page, deep link required (${e.incumbent.url})`,
      );
    }
    if (!e.incumbent.retrieved_at || !ISO_DATE_RE.test(e.incumbent.retrieved_at)) {
      issues.push(`${e.id}: incumbent citation missing ISO retrieved_at`);
    }
    checkVisibleString(e.incumbent.name, `${e.id}.incumbent.name`, issues);
    checkVisibleString(e.incumbent.cited_from, `${e.id}.incumbent.cited_from`, issues);
  }
  checkVisibleString(e.office_es, `${e.id}.office_es`, issues);
  checkVisibleString(e.notes_es, `${e.id}.notes_es`, issues);
  return issues;
}
