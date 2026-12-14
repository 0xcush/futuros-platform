/**
 * Types for the donation-channel verifier (/colombia/verificar).
 *
 * The shapes mirror `RealFileMeta` from
 * `src/lib/colombia-real-data.ts` but live here because the registry file is
 * specific to this surface and `src/types/colombia.ts` is shared.
 */

export interface DonationAccount {
  /** Bank name exactly as published, or null when the source names none. */
  bank: string | null;
  /** `ahorros` | `corriente` | null when the source does not say. */
  account_type: "ahorros" | "corriente" | null;
  /** Account number, character for character from the source. */
  number: string;
}

export type ChannelKind = "verificada" | "no_recauda";

export interface DonationChannel {
  id: string;
  /** `verificada` = published official channel · `no_recauda` = negative registry. */
  kind: ChannelKind;
  entity: string;
  campaign: string | null;
  /** NIT exactly as printed in the source (dots and dashes preserved). */
  nit: string | null;
  accounts: DonationAccount[];
  /** Llave Bre-B (instant-payment key), when published. */
  bre_b_key: string | null;
  /** Lowercase, accent-less name variants for the matcher. */
  aliases: string[];
  note_es: string;
  /** Negative-registry entries carry the public statement and its author. */
  statement_es?: string;
  statement_by?: string;
  /** Ids into public/data/colombia/citations-real.json. */
  citations: string[];
}

export interface DonationChannelsFile {
  synthetic: false;
  generated_at: string;
  source_note: string;
  count: number;
  citations: string[];
  ingest: {
    status: string;
    endpoints: string[];
    retrieved_at: string;
    note: string;
  };
  channels: DonationChannel[];
}

export type VerdictKind = "verificada" | "no_registrada" | "alerta";

export interface Verdict {
  kind: VerdictKind;
  /** The matched registry entry, for `verificada` and `alerta`. */
  channel?: DonationChannel;
  /** What the input matched on: `nit`, `cuenta`, `bre_b` or `nombre`. */
  matched_on?: "nit" | "cuenta" | "bre_b" | "nombre";
}
