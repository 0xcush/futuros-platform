// The one seam between the workspace handlers and Postgres. Handlers and the
// purge orchestrator only ever see this interface; tests use store-memory.ts,
// production uses store-drizzle.ts. Keep every method single-purpose so the
// in-memory fake stays trivially correct. The Neon HTTP driver has no
// transactions: every method is one statement, and multi-step flows (delete,
// purge) are ordered so a crash leaves a state the next run finishes.

import type {
  AccountUser,
  AuditExportRow,
  CivicInsert,
  CivicKind,
  CivicRow,
  CivicTallyRow,
  CivicTallyScope,
  ConversationRow,
  MessageRow,
  PreferenceEntry,
  SavedItemInsert,
  SavedItemRow,
  SavedKind,
} from "./types.js";

export interface PurgeStore {
  listUsersDeletedBefore(cutoff: Date, limit: number): Promise<Array<{ id: string }>>;
  /** Org-visible conversations and saved items: owner -> null ("former member"). */
  detachOrgRows(userId: string): Promise<{ conversations: number; saved_items: number }>;
  /** Private conversations (messages cascade) and private saved items. */
  deletePrivateRows(userId: string): Promise<{ conversations: number; saved_items: number }>;
  /** actor -> null and target rewritten to `actorHash` wherever it held the raw id. */
  anonymizeAudit(userId: string, actorHash: string): Promise<number>;
  /** audit_event rows older than the 12-month retention. */
  deleteAuditOlderThan(cutoff: Date): Promise<number>;
  deleteUser(userId: string): Promise<boolean>;
}

export interface WorkspaceStore extends PurgeStore {
  // account
  getUser(userId: string): Promise<AccountUser | null>;
  softDeleteUser(userId: string, at: Date): Promise<boolean>;
  deleteAllSessions(userId: string): Promise<number>;
  /** Disable (never delete) the user's API keys; returns how many were enabled. */
  disableApiKeys(userId: string): Promise<number>;
  /** Mark the user's embed tokens revoked; returns how many were live. */
  revokeEmbedTokens(userId: string, at: Date): Promise<number>;
  /** Organizations where this user is the only owner AND other members exist. */
  soleOwnerOrgsWithOthers(userId: string): Promise<string[]>;

  // preferences
  getPreferences(userId: string): Promise<Record<string, unknown>>;
  /** `ifAbsent`: existing keys win (a fresh device's local state never overwrites). */
  setPreferences(userId: string, entries: PreferenceEntry[], at: Date, opts?: { ifAbsent?: boolean }): Promise<void>;

  // saved items (private rows only here; org-visible rows come from the orgs store)
  listSaved(userId: string, kind?: SavedKind): Promise<SavedItemRow[]>;
  countSaved(userId: string, kind: SavedKind): Promise<number>;
  getSaved(userId: string, id: string): Promise<SavedItemRow | null>;
  /** null when the partial unique index refused it (a concurrent insert won). */
  insertSaved(row: SavedItemInsert, at: Date): Promise<SavedItemRow | null>;
  updateSaved(userId: string, id: string, patch: { name?: string; payload?: unknown }, at: Date): Promise<SavedItemRow | null>;
  softDeleteSaved(userId: string, id: string, at: Date): Promise<boolean>;

  // civic actions
  getCivic(id: string): Promise<CivicRow | null>;
  findCivic(userId: string, kind: CivicKind, target: string): Promise<CivicRow | null>;
  listCivic(kind: CivicKind, target: string, limit: number): Promise<CivicRow[]>;
  /** One query for many targets (amendment endorsements: no N+1). */
  listCivicForTargets(kind: CivicKind, targets: string[]): Promise<CivicRow[]>;
  tallyCivic(kind: CivicKind, scope: CivicTallyScope): Promise<CivicTallyRow[]>;
  listCivicByUser(userId: string): Promise<CivicRow[]>;
  /** null when the one-per-person unique index refused it. */
  insertCivic(row: CivicInsert, at: Date): Promise<CivicRow | null>;
  updateCivicPayload(id: string, userId: string, payload: Record<string, unknown>): Promise<CivicRow | null>;
  revokeCivic(id: string, userId: string, at: Date): Promise<boolean>;

  // export
  listAuditByActor(userId: string, limit: number): Promise<AuditExportRow[]>;
  listOwnedConversations(userId: string): Promise<ConversationRow[]>;
  listMessagesFor(conversationIds: string[]): Promise<MessageRow[]>;
}
