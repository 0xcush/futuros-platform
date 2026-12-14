/**
 * Browser port of the Data Trust receipt math (server/trust/ledger.ts + license-gate.ts).
 *
 * Powers the live "don't trust us, recompute it" lab on /como-funciona: a visitor types
 * a pledge, and this module derives contributor_id, salt_version, contribution_id and
 * receipt_hash with Web Crypto, locally, with no network call. Same algorithm, same
 * canonical encoding, same digests as the server: `trust-receipt-web.test.ts` asserts
 * byte-for-byte parity against the real `makeReceipt()` so the demo cannot drift.
 *
 * Why a port and not an import: ledger.ts binds `node:crypto` at module scope, which
 * the SPA bundle cannot load. Everything here is async because SubtleCrypto is.
 *
 * The demo salt is the committed PUBLIC fallback salt. Production refuses to issue
 * receipts without a secret TRUST_ID_SALT (api/contribute.ts), so ids computed here
 * never match a production contributor_id: the page says so next to the output.
 */

export type Tier = "institution" | "private_sector" | "individual";
export type Privacy = "open" | "aggregates_only" | "clean_room" | "private_compute";
export type License = "open" | "cc-by" | "share-alike" | "non-commercial" | "cite-only";

/** The committed public fallback salt (server/trust/ledger.ts DEFAULT_ID_SALT). */
export const PUBLIC_DEMO_SALT = "futuros-data-trust-v1";

export interface PledgeInput {
  email: string;
  tier: Tier;
  dataset_title: string;
  dataset_description: string;
  geographies: string[];
  pillars: string[];
  license: License;
  privacy: Privacy;
  indigenous_data: boolean;
}

export interface PointsBreakdown {
  base: number;
  coverage: number;
  breadth: number;
  license: number;
  privacy: number;
  total: number;
}

export interface CorpusPosture {
  license: License;
  redistribute: boolean;
  corpus_action: "indicator" | "aggregates_only" | "citation_only";
  note: string;
}

export interface ReceiptBody {
  version: 1 | 2;
  contribution_id: string;
  contributor_id: string;
  tier: Tier;
  dataset_title: string;
  geographies: string[];
  pillars: string[];
  license: License;
  privacy: Privacy;
  indigenous_data: boolean;
  points: number;
  points_breakdown: PointsBreakdown;
  corpus_posture: CorpusPosture;
  issued_at: string;
  salt_version: string;
  chain_ready: true;
  chain_anchor: null;
}

export interface WebReceipt extends ReceiptBody {
  receipt_hash: string;
  sig_alg?: "hmac-sha256";
  signature?: string;
}

const LICENSE_POINTS: Record<License, number> = { open: 15, "cc-by": 12, "share-alike": 9, "non-commercial": 5, "cite-only": 2 };
const PRIVACY_POINTS: Record<Privacy, number> = { open: 10, clean_room: 10, private_compute: 10, aggregates_only: 7 };

const GATE: Record<License, Omit<CorpusPosture, "license">> = {
  open: { redistribute: true, corpus_action: "indicator", note: "Open — values may be baked into the corpus and public API." },
  "cc-by": { redistribute: true, corpus_action: "indicator", note: "CC-BY — values may be baked; attribution preserved via the citation." },
  "share-alike": { redistribute: true, corpus_action: "indicator", note: "Share-alike — values may be baked; derivatives inherit the license." },
  "non-commercial": { redistribute: true, corpus_action: "aggregates_only", note: "Non-commercial — derived aggregates only, never row-level republication." },
  "cite-only": { redistribute: false, corpus_action: "citation_only", note: "Cite-only — may become a citation reference only, never a baked value." },
};

export function scoreContribution(p: Pick<PledgeInput, "geographies" | "pillars" | "license" | "privacy">): PointsBreakdown {
  const base = 20;
  const coverage = Math.min(30, p.geographies.length * 3);
  const regionBonus = p.geographies.length === 0 ? 8 : 0;
  const breadth = Math.min(12, p.pillars.length * 3);
  const license = LICENSE_POINTS[p.license];
  const privacy = PRIVACY_POINTS[p.privacy];
  const total = base + coverage + regionBonus + breadth + license + privacy;
  return { base: base + regionBonus, coverage, breadth, license, privacy, total };
}

export function corpusPosture(license: License): CorpusPosture {
  return { license, ...GATE[license] };
}

/** Same canonical encoding as the server: object keys sorted recursively. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(obj[k])).join(",") + "}";
}

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(input: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(input)));
}

export async function hmacSha256Hex(key: string, input: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", k, enc.encode(input)));
}

/** The exact string the server hashes for the pseudonymous id (trimmed, lowercased). */
export function contributorIdPreimage(email: string, salt: string = PUBLIC_DEMO_SALT): string {
  return `${salt}:${email.trim().toLowerCase()}`;
}

export async function contributorId(email: string, salt: string = PUBLIC_DEMO_SALT): Promise<string> {
  return "c_" + (await sha256Hex(contributorIdPreimage(email, salt))).slice(0, 24);
}

export async function saltVersion(salt: string = PUBLIC_DEMO_SALT): Promise<string> {
  return "s_" + (await sha256Hex(`salt-version:${salt}`)).slice(0, 12);
}

/** Mirror of makeReceipt(): deterministic given (pledge, issuedAt, nonce, salt[, hmacKey]). */
export async function makeReceiptWeb(
  p: PledgeInput,
  issuedAt: string,
  nonce: string,
  salt: string = PUBLIC_DEMO_SALT,
  hmacKey?: string,
): Promise<WebReceipt> {
  const contributor_id = await contributorId(p.email, salt);
  const contribution_id =
    "d_" +
    (
      await sha256Hex(
        stableStringify({
          contributor_id,
          dataset_title: p.dataset_title,
          dataset_description: p.dataset_description,
          geographies: p.geographies,
          pillars: p.pillars,
          license: p.license,
          privacy: p.privacy,
          issuedAt,
          nonce,
        }),
      )
    ).slice(0, 24);
  const score = scoreContribution(p);
  const body: ReceiptBody = {
    version: hmacKey ? 2 : 1,
    contribution_id,
    contributor_id,
    tier: p.tier,
    dataset_title: p.dataset_title,
    geographies: p.geographies,
    pillars: p.pillars,
    license: p.license,
    privacy: p.privacy,
    indigenous_data: p.indigenous_data,
    points: score.total,
    points_breakdown: score,
    corpus_posture: corpusPosture(p.license),
    issued_at: issuedAt,
    salt_version: await saltVersion(salt),
    chain_ready: true,
    chain_anchor: null,
  };
  const receipt_hash = await sha256Hex(stableStringify(body));
  if (!hmacKey) return { receipt_hash, ...body };
  return { receipt_hash, ...body, sig_alg: "hmac-sha256", signature: await hmacSha256Hex(hmacKey, receipt_hash) };
}

export type VerifyResult =
  | { ok: true; recomputed: string; canonical: string }
  | { ok: false; reason: "parse" | "missing_hash"; recomputed?: undefined; canonical?: undefined }
  | { ok: false; reason: "mismatch"; recomputed: string; canonical: string };

/**
 * Independent verification of any receipt JSON: strip receipt_hash and the v2
 * signature pair, canonicalize the rest, sha-256 it, compare. This is exactly the
 * check a third party can run on a production receipt; it proves integrity of the
 * content, not who issued it (that needs the HMAC key, or Ed25519 on the roadmap).
 */
export async function verifyReceiptJson(json: string): Promise<VerifyResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, reason: "parse" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, reason: "parse" };
  const { receipt_hash, sig_alg: _a, signature: _s, ...body } = parsed as Record<string, unknown>;
  if (typeof receipt_hash !== "string") return { ok: false, reason: "missing_hash" };
  const canonical = stableStringify(body);
  const recomputed = await sha256Hex(canonical);
  return recomputed === receipt_hash ? { ok: true, recomputed, canonical } : { ok: false, reason: "mismatch", recomputed, canonical };
}
