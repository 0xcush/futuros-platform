// Data Trust — contribution + provenance-receipt ledger core (pure + unit-tested).
//
// This is Pillar 1's foundational primitive: when a contributor pledges data to the
// Futuros data trust, we (a) validate + consent-gate the pledge, (b) score it against
// a TRANSPARENT rubric (no Shapley at launch — combinatorial cost; see the research
// doc), and (c) issue a hash-verifiable, append-only PROVENANCE RECEIPT. By default
// NOT cryptographically signed: receipt_hash is a keyless sha-256 over the canonical
// body, so it proves content integrity (and the server-side ledger proves issuance)
// but not issuer authenticity. OPTIONAL issuer authentication: when the operator sets
// TRUST_RECEIPT_HMAC_KEY, receipts become schema version 2 and additionally carry
// signature = HMAC-SHA256(key, receipt_hash) plus a sig_alg field. That makes them
// issuer-authenticated (whoever holds the key can prove we issued them) but still
// NOT third-party verifiable: verification requires the secret key, so public
// verifiability needs an Ed25519 signature over the canonical body, still roadmap.
// Without the key, v1 behavior is byte-for-byte unchanged. Never call an unsigned v1
// receipt "signed" in user-facing copy, and NEVER log the key. The receipt schema is
// deliberately ON-CHAIN-READY: `contributor_id`/`contribution_id`/`receipt_hash` map
// 1:1 to future on-chain attestations, and `chain_anchor` is the reserved slot for a
// later tx hash. Rewards are IMMEDIATE points (research: contributors distrust deferred
// revenue-share), settled to a token only in a later phase.
//
// Privacy by design: the raw email NEVER enters the persistent ledger. The public
// record carries a pseudonymous `contributor_id` (a salted hash of the email); the
// email is used only for the out-of-band confirmation (the Vercel function), exactly
// like api/alerts-subscribe. Indigenous-tagged data carries an explicit
// authority-to-control flag (CARE principles).
//
// The Vercel function (api/contribute.ts) is a thin transport over these pure fns.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { corpusPosture, type CorpusPosture } from "./license-gate.js";

export type Lang = "es" | "en" | "pt";

/** Who is contributing — sets the default privacy path, not the reward weight. */
export type ContributorTier = "institution" | "private_sector" | "individual";

/** How the data is shared — the "compute-without-possess" spectrum. */
export type PrivacyMode = "open" | "aggregates_only" | "clean_room" | "private_compute";

/** Redistribution posture — mirrors the source-registry LicensePosture kinds so a
 *  contributed dataset can later flow into the corpus under the same build-time gate. */
export type LicenseKind = "open" | "cc-by" | "share-alike" | "non-commercial" | "cite-only";

export const CONTRIBUTOR_TIERS: ContributorTier[] = ["institution", "private_sector", "individual"];
export const PRIVACY_MODES: PrivacyMode[] = ["open", "aggregates_only", "clean_room", "private_compute"];
export const LICENSE_KINDS: LicenseKind[] = ["open", "cc-by", "share-alike", "non-commercial", "cite-only"];

/** A validated, normalized contribution pledge (the untrusted body once cleaned). */
export interface ValidContribution {
  contributor_name: string;
  contributor_org: string | null;
  email: string;
  tier: ContributorTier;
  dataset_title: string;
  dataset_description: string;
  geographies: string[]; // ISO3 codes; [] = region-wide
  pillars: string[]; // pillar slugs; [] = cross-cutting
  license: LicenseKind;
  privacy: PrivacyMode;
  indigenous_data: boolean; // CARE authority-to-control flag
  consent: true; // gate: a pledge cannot be created without explicit consent
  lang: Lang;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const SLUG_RE = /^[a-z0-9-]{2,40}$/;

// The in-scope geographies (ISO3). A provenance ledger must not admit garbage codes,
// so contributions are validated against this canonical set rather than a loose regex.
export const LATAM_ISO3 = new Set([
  "ARG", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM", "GUY", "HND",
  "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY", "SLV", "SUR", "TTO", "URY", "VEN",
  "BLZ", "BHS", "BRB",
]);

// Control characters (\r\n, NUL, ESC…) are collapsed to a single space before the
// length cap: these fields flow into the Mailgun notification subject/body
// (api/contribute.ts), where an embedded \r\n from user input must never become a
// header or line break. Legitimate single-line values are unaffected.
function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
}

/** Validate + normalize the untrusted request body. Never throws. Consent-gated. */
export function validateContribution(
  body: unknown,
): { ok: true; sub: ValidContribution } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "missing body" };
  const b = body as Record<string, unknown>;

  const contributor_name = str(b.contributor_name, 120);
  if (contributor_name.length < 2) return { ok: false, error: "a contributor name is required" };

  const email = str(b.email, 254).toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "a valid email is required" };

  const tier = b.tier as ContributorTier;
  if (!CONTRIBUTOR_TIERS.includes(tier)) return { ok: false, error: "a valid contributor tier is required" };

  const dataset_title = str(b.dataset_title, 160);
  if (dataset_title.length < 3) return { ok: false, error: "a dataset title is required" };

  const dataset_description = str(b.dataset_description, 1200);
  if (dataset_description.length < 10) return { ok: false, error: "a short dataset description is required" };

  const license = b.license as LicenseKind;
  if (!LICENSE_KINDS.includes(license)) return { ok: false, error: "a valid license is required" };

  const privacy = b.privacy as PrivacyMode;
  if (!PRIVACY_MODES.includes(privacy)) return { ok: false, error: "a valid privacy mode is required" };

  if (b.consent !== true) return { ok: false, error: "explicit consent is required to contribute" };

  const geographies = Array.isArray(b.geographies)
    ? Array.from(new Set(b.geographies.map((g) => str(g, 8).toUpperCase()).filter((g) => LATAM_ISO3.has(g)))).slice(0, 27)
    : [];
  const pillars = Array.isArray(b.pillars)
    ? Array.from(new Set(b.pillars.map((p) => str(p, 40)).filter((p) => SLUG_RE.test(p)))).slice(0, 12)
    : [];

  const contributor_org = str(b.contributor_org, 160) || null;
  const indigenous_data = b.indigenous_data === true;
  const lang: Lang = b.lang === "en" || b.lang === "pt" ? b.lang : "es";

  return {
    ok: true,
    sub: {
      contributor_name,
      contributor_org,
      email,
      tier,
      dataset_title,
      dataset_description,
      geographies,
      pillars,
      license,
      privacy,
      indigenous_data,
      consent: true,
      lang,
    },
  };
}

export interface PointsBreakdown {
  base: number;
  coverage: number; // geographic breadth
  breadth: number; // pillar breadth
  license: number; // openness of the license
  privacy: number; // reward for privacy-preserving sharing paths
  total: number;
}

const LICENSE_POINTS: Record<LicenseKind, number> = {
  open: 15,
  "cc-by": 12,
  "share-alike": 9,
  "non-commercial": 5,
  "cite-only": 2,
};

// A privacy-preserving contribution is MORE valuable to the trust (it unlocks data
// that could not otherwise be shared), so clean-room / private-compute are rewarded
// on par with fully-open raw data rather than penalized.
const PRIVACY_POINTS: Record<PrivacyMode, number> = {
  open: 10,
  clean_room: 10,
  private_compute: 10,
  aggregates_only: 7,
};

/** Transparent, deterministic points rubric. Explained in the receipt so a
 *  contributor can see exactly why they earned what they earned. */
export function scoreContribution(sub: ValidContribution): PointsBreakdown {
  const base = 20;
  const coverage = Math.min(30, sub.geographies.length * 3); // region-wide ([]) scores 0 here…
  const regionBonus = sub.geographies.length === 0 ? 8 : 0; // …but an explicit region-wide pledge still counts
  const breadth = Math.min(12, sub.pillars.length * 3);
  const license = LICENSE_POINTS[sub.license];
  const privacy = PRIVACY_POINTS[sub.privacy];
  const total = base + coverage + regionBonus + breadth + license + privacy;
  return { base: base + regionBonus, coverage, breadth, license, privacy, total };
}

/** Stable JSON: object keys sorted recursively, so the same logical value always
 *  hashes to the same digest (the basis of a verifiable, reproducible receipt). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(obj[k])).join(",") + "}";
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Issuer HMAC over the content hash (schema v2 receipts). The key stays in this
 *  call's arguments only: never logged, never serialized into any receipt/record. */
function hmacSha256(key: string, input: string): string {
  return createHmac("sha256", key).update(input).digest("hex");
}

/** Salt for the pseudonymous contributor id. Overridable via env so a deployment can
 *  rotate it; the default keeps ids stable across a single deployment/test run. */
const DEFAULT_ID_SALT = "futuros-data-trust-v1";

/** A stable, pseudonymous contributor id — same email → same id, but the raw email is
 *  never recoverable from it and never stored in the ledger. The committed default salt
 *  is PUBLIC (fine for dev/tests, dictionary-testable in production) — the deployment
 *  fail-safe that refuses to issue receipts without TRUST_ID_SALT lives at the request
 *  boundary in api/contribute.ts, NOT here: this module stays pure and env-free so the
 *  test suite is deterministic wherever it runs (Vercel sets VERCEL=1 during builds,
 *  and prebuild runs the tests). */
export function contributorId(email: string, salt: string = DEFAULT_ID_SALT): string {
  return "c_" + sha256(`${salt}:${email.trim().toLowerCase()}`).slice(0, 24);
}

/** A PUBLIC, non-reversible label identifying WHICH salt produced a record's
 *  contributor_id. Stamped on every new receipt so a revocation can be verified
 *  against the record's own salt — a future TRUST_ID_SALT rotation never bricks a
 *  prior pledge's revocability (the old salt is matched by its version label). The
 *  label reveals nothing about the salt (it is itself a one-way hash). */
export function saltVersion(salt: string = DEFAULT_ID_SALT): string {
  return "s_" + sha256(`salt-version:${salt}`).slice(0, 12);
}

/** Resolve the ordered list of candidate salts an operator has in play: the current
 *  `TRUST_ID_SALT` plus any comma-separated `TRUST_ID_SALT_PREVIOUS` retained across a
 *  rotation. Falls back to the built-in default salt so revocation works out of the box. */
export function saltCandidates(env: Record<string, string | undefined>): string[] {
  const out: string[] = [];
  const cur = env.TRUST_ID_SALT?.trim();
  if (cur) out.push(cur);
  const prev = env.TRUST_ID_SALT_PREVIOUS;
  if (prev) for (const p of prev.split(",").map((x) => x.trim()).filter(Boolean)) out.push(p);
  return out.length ? out : [DEFAULT_ID_SALT];
}

/** The hash-verifiable, append-only provenance receipt. On-chain-ready by construction.
 *  receipt_hash is keyless sha-256 (integrity, not issuer authenticity — see header).
 *  Schema v2 (issuer HMAC configured) adds `sig_alg` + `signature` on top of the hash. */
export interface Receipt {
  version: 1 | 2; // 1 = hash-only; 2 = issuer-HMAC-signed (TRUST_RECEIPT_HMAC_KEY set)
  receipt_hash: string; // sha256 over the canonical body (everything below except this field and the v2 signature pair)
  contribution_id: string; // unique per pledge (hash of body + issued_at + nonce)
  contributor_id: string; // stable pseudonymous id (hash of email)
  tier: ContributorTier;
  dataset_title: string;
  geographies: string[];
  pillars: string[];
  license: LicenseKind;
  privacy: PrivacyMode;
  indigenous_data: boolean;
  points: number;
  points_breakdown: PointsBreakdown;
  corpus_posture: CorpusPosture; // what the license permits in the corpus (license gate)
  issued_at: string; // ISO-8601
  salt_version: string; // which salt produced contributor_id (safe rotation; see saltVersion)
  chain_ready: true; // schema is designed to map to an on-chain attestation
  chain_anchor: null; // reserved: on-chain tx hash once settled (phase 4)
  // Schema v2 ONLY (issuer HMAC configured). The signature covers receipt_hash, so it
  // authenticates the whole canonical body without itself entering the hashed body.
  sig_alg?: "hmac-sha256";
  signature?: string; // hex HMAC-SHA256(TRUST_RECEIPT_HMAC_KEY, receipt_hash)
}

/** Deterministic given (sub, issuedAt, nonce, salt[, hmacKey]) — so tests are stable
 *  and the receipt is independently reproducible/verifiable from its inputs. With a
 *  non-empty `hmacKey` (TRUST_RECEIPT_HMAC_KEY) the receipt is schema v2 and gains an
 *  issuer HMAC over receipt_hash; without it, exact v1 behavior. */
export function makeReceipt(
  sub: ValidContribution,
  score: PointsBreakdown,
  issuedAt: string,
  nonce: string,
  salt: string = DEFAULT_ID_SALT,
  hmacKey?: string,
): Receipt {
  // One salt value feeds both contributor_id and the stamped salt_version, so the
  // two always describe the SAME salt. Callers on a real deployment must pass
  // TRUST_ID_SALT — api/contribute.ts refuses to issue receipts without it there.
  const idSalt = salt;
  const contributor_id = contributorId(sub.email, idSalt);
  const contribution_id =
    "d_" +
    sha256(
      stableStringify({
        contributor_id,
        dataset_title: sub.dataset_title,
        dataset_description: sub.dataset_description,
        geographies: sub.geographies,
        pillars: sub.pillars,
        license: sub.license,
        privacy: sub.privacy,
        issuedAt,
        nonce,
      }),
    ).slice(0, 24);

  // An empty key counts as absent (env var present but blank) → plain v1 receipt.
  const version: 1 | 2 = hmacKey ? 2 : 1;
  const body = {
    version,
    contribution_id,
    contributor_id,
    tier: sub.tier,
    dataset_title: sub.dataset_title,
    geographies: sub.geographies,
    pillars: sub.pillars,
    license: sub.license,
    privacy: sub.privacy,
    indigenous_data: sub.indigenous_data,
    points: score.total,
    points_breakdown: score,
    corpus_posture: corpusPosture(sub.license),
    issued_at: issuedAt,
    salt_version: saltVersion(idSalt),
    chain_ready: true as const,
    chain_anchor: null,
  };
  const receipt_hash = sha256(stableStringify(body));
  if (!hmacKey) return { receipt_hash, ...body };
  return { receipt_hash, ...body, sig_alg: "hmac-sha256", signature: hmacSha256(hmacKey, receipt_hash) };
}

/** Verify a schema-v2 receipt's issuer HMAC. Requires the SAME secret key that issued
 *  it, so this is an operator-side check, not third-party verification (that needs
 *  Ed25519, still roadmap). v1 receipts always fail: they were never signed. */
export function verifyReceiptHmac(
  receipt: Pick<Receipt, "receipt_hash" | "sig_alg" | "signature">,
  key: string,
): boolean {
  if (!key || receipt.sig_alg !== "hmac-sha256" || typeof receipt.signature !== "string" || !receipt.signature) return false;
  const got = Buffer.from(receipt.signature);
  const want = Buffer.from(hmacSha256(key, receipt.receipt_hash));
  // timingSafeEqual throws on unequal lengths, so guard first (length is not secret).
  if (got.length !== want.length) return false;
  return timingSafeEqual(got, want);
}

/** The public, email-free record persisted to the shared ledger. Adds the two
 *  human-facing fields (name/org) that are safe to show in the public registry. */
export interface LedgerRecord extends Receipt {
  contributor_name: string;
  contributor_org: string | null;
}

export function toLedgerRecord(sub: ValidContribution, receipt: Receipt): LedgerRecord {
  return { ...receipt, contributor_name: sub.contributor_name, contributor_org: sub.contributor_org };
}

/** A stable, content-addressed dedupe key for a pledge: (contributor_id, dataset_title,
 *  dataset_description). Two identical pledges from the same contributor collapse to the
 *  same key so the durable ledger can reject a flood of duplicate appends. Includes the
 *  contributor_id (salted) so the key never leaks the raw email. */
export function contributionDedupeKey(sub: ValidContribution, salt: string = DEFAULT_ID_SALT): string {
  return (
    "dk_" +
    sha256(
      stableStringify({
        c: contributorId(sub.email, salt),
        t: sub.dataset_title,
        d: sub.dataset_description,
      }),
    ).slice(0, 32)
  );
}

/** An append-only revocation — a tombstone that computeStats subtracts at read time.
 *  The original receipt stays in the ledger forever (on-chain-ready, never mutated).
 *  Consent was promised revocable; this is the mechanism. */
export interface RevocationRecord {
  version: 1;
  type: "revocation";
  contribution_id: string;
  contributor_id: string; // pseudonymous id of the revoker (must match the pledge's)
  revoked_at: string; // ISO-8601
  revocation_hash: string;
}

/** Build a revocation for `contribution_id`, attributed to the email's pseudonymous id.
 *  Deterministic given (contribution_id, email, revokedAt, salt). */
export function makeRevocation(
  contribution_id: string,
  email: string,
  revokedAt: string,
  salt: string = DEFAULT_ID_SALT,
): RevocationRecord {
  const contributor_id = contributorId(email, salt);
  const body = { version: 1 as const, type: "revocation" as const, contribution_id, contributor_id, revoked_at: revokedAt };
  const revocation_hash = sha256(stableStringify(body));
  return { revocation_hash, ...body };
}

function normalizeSalts(input?: string | string[]): string[] {
  if (input == null) return [DEFAULT_ID_SALT];
  const arr = Array.isArray(input) ? input : [input];
  const clean = arr.filter((s): s is string => typeof s === "string" && s.length > 0);
  return clean.length ? clean : [DEFAULT_ID_SALT];
}

/** Return the salt (from the supplied candidate salt(s)) that both (a) produced this
 *  record — matched by its stamped `salt_version` — AND (b) reproduces its
 *  contributor_id from the submitted email; else null. This is the salt-versioned
 *  ownership resolver: after a TRUST_ID_SALT rotation, an old pledge is matched to the
 *  retained old salt by its version label, so it stays revocable. Records with no
 *  stamped version (legacy) fall back to trying each candidate directly. */
export function matchingSalt(
  target: { contributor_id: string; salt_version?: string },
  email: string,
  input?: string | string[],
): string | null {
  const salts = normalizeSalts(input);
  const wanted = target.salt_version;
  if (wanted) {
    const s = salts.find((x) => saltVersion(x) === wanted);
    if (!s) return null; // no known salt for this version → cannot prove ownership (safe)
    return contributorId(email, s) === target.contributor_id ? s : null;
  }
  return salts.find((s) => contributorId(email, s) === target.contributor_id) ?? null;
}

/** Ownership proof for a revocation. The raw email is never stored, so control of a
 *  contribution can only be proven by recomputing the salted pseudonymous id from the
 *  submitted email and matching it to the record's stored contributor_id — verified
 *  against the record's OWN salt (by version) so salt rotation never bricks revocation.
 *  Accepts a single salt or a candidate list (current + retained-previous). */
export function verifyRevocation(target: LedgerRecord, email: string, salt?: string | string[]): boolean {
  return matchingSalt(target, email, salt) !== null;
}

/** The set of revoked contribution_ids from a list of revocation records. */
export function revokedIdSet(revocations: RevocationRecord[]): Set<string> {
  return new Set(revocations.map((r) => r.contribution_id));
}

export interface RegistryStats {
  count: number;
  contributors: number; // unique contributor_ids
  points_total: number;
  by_tier: Record<ContributorTier, number>;
  by_privacy: Record<PrivacyMode, number>;
  geographies_covered: number; // unique ISO3s across all pledges
  // PUBLIC projection: deliberately OMITS contribution_id (and any contributor_id
  // hash). Without a leaked contribution_id an attacker can neither forge a revoke nor
  // confirm an email→record mapping. receipt_hash stays (a one-way, non-actionable id).
  recent: Array<
    Pick<
      LedgerRecord,
      "contributor_name" | "contributor_org" | "tier" | "dataset_title" | "geographies" | "license" | "privacy" | "points" | "issued_at" | "receipt_hash"
    >
  >;
  // Additive honesty: `count`/aggregates are computed over a bounded read window (the
  // 500 most-recent records), not the absolute all-time ledger. Present so a client
  // never mis-reads a windowed figure as a grand total. Set by the API layer.
  window?: { limit: number; complete: boolean };
}

export function emptyStats(): RegistryStats {
  return {
    count: 0,
    contributors: 0,
    points_total: 0,
    by_tier: { institution: 0, private_sector: 0, individual: 0 },
    by_privacy: { open: 0, aggregates_only: 0, clean_room: 0, private_compute: 0 },
    geographies_covered: 0,
    recent: [],
  };
}

/** Aggregate the public ledger into the registry view. `records` is oldest→newest.
 *  Revoked contributions (by contribution_id) are excluded from BOTH the aggregates
 *  and the `recent` list — a revocation is a read-time tombstone over the append-only log. */
export function computeStats(records: LedgerRecord[], revokedIds: Set<string> = new Set(), recentN = 20): RegistryStats {
  const stats = emptyStats();
  const contributors = new Set<string>();
  const geos = new Set<string>();
  const live = records.filter((r) => !revokedIds.has(r.contribution_id));
  for (const r of live) {
    stats.count += 1;
    stats.points_total += r.points || 0;
    contributors.add(r.contributor_id);
    if (stats.by_tier[r.tier] !== undefined) stats.by_tier[r.tier] += 1;
    if (stats.by_privacy[r.privacy] !== undefined) stats.by_privacy[r.privacy] += 1;
    for (const g of r.geographies) geos.add(g);
  }
  stats.contributors = contributors.size;
  stats.geographies_covered = geos.size;
  stats.recent = live
    .slice(-recentN)
    .reverse()
    .map((r) => ({
      contributor_name: r.contributor_name,
      contributor_org: r.contributor_org,
      tier: r.tier,
      dataset_title: r.dataset_title,
      geographies: r.geographies,
      license: r.license,
      privacy: r.privacy,
      points: r.points,
      issued_at: r.issued_at,
      receipt_hash: r.receipt_hash,
    }));
  return stats;
}
