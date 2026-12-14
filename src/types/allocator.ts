/**
 * Allocator panel (/asignadores) - regulatory instrument deltas, central-bank +
 * GEMs citations, and the cited-public-roles rolodex by country x policy axis.
 *
 * Honesty contract (same house style as src/types/regulation.ts):
 * - a doc claims status "delta" ONLY when both version permalinks resolve to
 *   official sources and at least one provision-level change was parsed from
 *   the primary text;
 * - "no-delta" means the amendment log of the fetched official record is empty;
 * - "blocked" means we could not obtain machine-readable text for both
 *   versions (e.g. a scanned gazette PDF with no text layer) and we say so
 *   instead of inventing a delta.
 * Every record carries citations to public sources only (central banks,
 * regulators, official gazettes, the GEMs consortium). No imputation.
 */

export type DeltaStatus = "delta" | "no-delta" | "blocked";

export type ProvisionChangeKind = "amended" | "added" | "repealed";

export type AllocatorCitationKind =
  | "central-bank"
  | "regulator"
  | "gazette"
  | "gems";

export interface AllocatorCitation {
  /** lowercase kebab id; MUST NOT start with an uppercase ISO3 (that namespace
   *  belongs to regulation-instrument ids, see source-registry.ts). */
  id: string;
  /** issuing institution, e.g. "Banco Central do Brasil" */
  source: string;
  title: string;
  /** deep link to the specific record; never a bare landing page */
  url: string;
  /** ISO date the record was actually fetched */
  retrieved_at: string;
  year?: number;
  kind: AllocatorCitationKind;
  /** verbatim excerpt from the fetched primary text (optional) */
  excerpt?: string;
}

export interface InstrumentVersionRef {
  label: string;
  /** ISO date of the version (publication or effectiveness), when stated */
  date?: string;
  /** official permalink for this version */
  url: string;
  /** official-gazette reference, e.g. "DOU de 29/11/2021, Secao 1, p. 393-400" */
  gazette_ref?: string;
}

export interface ProvisionChange {
  kind: ProvisionChangeKind;
  /** provision reference as stated by the authority, e.g. "art. 49, § 2º" */
  provision: string;
  /** verbatim new wording excerpt from the amending act, when extractable */
  new_text_excerpt?: string;
  note?: string;
}

export interface AmendmentEvent {
  /** e.g. "Resolução CMN nº 5.244/2025" */
  amending_act: string;
  amending_act_url?: string;
  /** ISO date the amendment takes effect, when stated */
  effective?: string;
  summary?: string;
  changes: ProvisionChange[];
}

export interface InstrumentDeltaDoc {
  /** lowercase, "delta-" prefixed, e.g. "delta-bra-cmn-res-4966" */
  id: string;
  iso3: string;
  /** policy-axis slug, see AllocatorRolodex.axes */
  axis: string;
  /** the named public instrument, e.g. "Resolução CMN nº 4.966/2021" */
  instrument: string;
  authority: string;
  subject_es: string;
  status: DeltaStatus;
  /** required when status === "delta" */
  version_before?: InstrumentVersionRef;
  version_after?: InstrumentVersionRef;
  /** most recent amendment, provision-level; required when status === "delta" */
  latest_delta?: AmendmentEvent;
  /** full amendment chain as published by the authority (oldest first) */
  history?: AmendmentEvent[];
  /** required when status === "blocked" */
  blocked_reason_es?: string;
  citations: AllocatorCitation[];
  retrieved_at: string;
  /** full 64-hex sha256 of the raw fetched snapshot backing this doc */
  source_snapshot_sha256?: string;
}

export interface AllocatorDeltaIndexRow {
  id: string;
  iso3: string;
  axis: string;
  instrument: string;
  authority: string;
  subject_es: string;
  status: DeltaStatus;
  /** amending act of the latest delta, when present */
  latest_change?: string;
  effective?: string;
  retrieved_at: string;
}

export interface AllocatorDeltaIndex {
  /** sticky: max retrieved_at across docs, NOT bake wall-clock (byte-identical rebuilds) */
  generated_at: string;
  docs: AllocatorDeltaIndexRow[];
}

export interface RolodexIncumbent {
  name: string;
  /** what primary source names this person in this office */
  cited_from: string;
  url: string;
  retrieved_at: string;
}

export interface RolodexEntry {
  /** lowercase kebab, "rolodex-" prefixed */
  id: string;
  iso3: string;
  axis: string;
  institution: string;
  /** office/role title (ES), a post rather than a person */
  office_es: string;
  /** named only when cited from a fetched public primary source; else omitted */
  incumbent?: RolodexIncumbent;
  /** official directory/organigram page for verifying the incumbent */
  directory_url: string;
  /** existing persona record id (public/data/personas/<id>.json), when one exists */
  linked_persona?: string;
  notes_es?: string;
}

export interface AllocatorAxisLabel {
  label_es: string;
  label_en: string;
  label_pt: string;
}

export interface AllocatorRolodex {
  generated_at: string;
  axes: Record<string, AllocatorAxisLabel>;
  entries: RolodexEntry[];
}
