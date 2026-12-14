// In-memory WorkspaceStore for unit tests. Mirrors the Postgres semantics the
// handlers rely on: soft deletes are filtered out of reads, the partial unique
// indexes refuse conflicting inserts (insert returns null), and purge steps
// report counts.

import type { WorkspaceStore } from "./store.js";
import type {
  AccountUser,
  AuditExportRow,
  CivicKind,
  CivicRow,
  CivicTallyRow,
  ConversationRow,
  MessageRow,
  SavedItemRow,
} from "./types.js";

export interface MemoryAudit extends AuditExportRow {
  actor_user_id: string | null;
  created_at: string;
}

export interface MemoryOrgMember {
  org_id: string;
  user_id: string;
  role: string;
}

export interface MemorySeed {
  users?: AccountUser[];
  conversations?: ConversationRow[];
  messages?: MessageRow[];
  saved?: SavedItemRow[];
  civic?: CivicRow[];
  audit?: MemoryAudit[];
  sessions?: Array<{ id: string; userId: string }>;
  apiKeys?: Array<{ id: string; userId: string; enabled: boolean }>;
  embedTokens?: Array<{ id: string; userId: string; revokedAt: string | null }>;
  members?: MemoryOrgMember[];
}

export interface MemoryStore extends WorkspaceStore {
  state: {
    users: Map<string, AccountUser>;
    sessions: Array<{ id: string; userId: string }>;
    apiKeys: Array<{ id: string; userId: string; enabled: boolean }>;
    embedTokens: Array<{ id: string; userId: string; revokedAt: string | null }>;
    members: MemoryOrgMember[];
    prefs: Map<string, Map<string, unknown>>;
    saved: SavedItemRow[];
    civic: CivicRow[];
    audit: MemoryAudit[];
    conversations: ConversationRow[];
    messages: MessageRow[];
    calls: string[];
  };
}

let counter = 0;
const nextId = (p: string) => `${p}_${(++counter).toString(36).padStart(4, "0")}`;

const SINGLETON = new Set(["watchlist", "compare_pilots", "compare_personas"]);
const NAMED = new Set(["explore_view", "portfolio"]);
const ONE_PER_PERSON = new Set(["vote", "consensus", "qvote"]);

export function createMemoryStore(seed: MemorySeed = {}): MemoryStore {
  const state: MemoryStore["state"] = {
    users: new Map((seed.users ?? []).map((u) => [u.id, { ...u }])),
    sessions: [...(seed.sessions ?? [])],
    apiKeys: (seed.apiKeys ?? []).map((k) => ({ ...k })),
    embedTokens: (seed.embedTokens ?? []).map((k) => ({ ...k })),
    members: [...(seed.members ?? [])],
    prefs: new Map(),
    saved: [...(seed.saved ?? [])],
    civic: [...(seed.civic ?? [])],
    audit: [...(seed.audit ?? [])],
    conversations: [...(seed.conversations ?? [])],
    messages: [...(seed.messages ?? [])],
    calls: [],
  };
  const log = (s: string) => state.calls.push(s);
  const liveSaved = (userId: string) =>
    state.saved.filter((r) => r.owner_user_id === userId && r.deleted_at === null && r.visibility === "private");

  return {
    state,

    async getUser(userId) {
      return state.users.get(userId) ?? null;
    },
    async softDeleteUser(userId, at) {
      log(`softDeleteUser:${userId}`);
      const u = state.users.get(userId);
      if (!u || u.deletedAt) return false;
      u.deletedAt = at.toISOString();
      return true;
    },
    async deleteAllSessions(userId) {
      log(`deleteAllSessions:${userId}`);
      const before = state.sessions.length;
      state.sessions = state.sessions.filter((s) => s.userId !== userId);
      return before - state.sessions.length;
    },
    async disableApiKeys(userId) {
      log(`disableApiKeys:${userId}`);
      let n = 0;
      for (const k of state.apiKeys) if (k.userId === userId && k.enabled) { k.enabled = false; n++; }
      return n;
    },
    async revokeEmbedTokens(userId, at) {
      log(`revokeEmbedTokens:${userId}`);
      let n = 0;
      for (const k of state.embedTokens) if (k.userId === userId && !k.revokedAt) { k.revokedAt = at.toISOString(); n++; }
      return n;
    },
    async soleOwnerOrgsWithOthers(userId) {
      const orgs = new Set(state.members.filter((m) => m.user_id === userId && m.role === "owner").map((m) => m.org_id));
      return [...orgs].filter((org) => {
        const members = state.members.filter((m) => m.org_id === org);
        const otherOwners = members.filter((m) => m.role === "owner" && m.user_id !== userId);
        return otherOwners.length === 0 && members.some((m) => m.user_id !== userId);
      });
    },

    async getPreferences(userId) {
      return Object.fromEntries(state.prefs.get(userId) ?? new Map());
    },
    async setPreferences(userId, entries, _at, opts) {
      const m = state.prefs.get(userId) ?? new Map<string, unknown>();
      for (const e of entries) {
        if (opts?.ifAbsent && m.has(e.key)) continue;
        m.set(e.key, e.value);
      }
      state.prefs.set(userId, m);
    },

    async listSaved(userId, kind) {
      return liveSaved(userId).filter((r) => (kind ? r.kind === kind : true));
    },
    async countSaved(userId, kind) {
      return liveSaved(userId).filter((r) => r.kind === kind).length;
    },
    async getSaved(userId, id) {
      return liveSaved(userId).find((r) => r.id === id) ?? null;
    },
    async insertSaved(row, at) {
      const live = liveSaved(row.owner_user_id);
      if (SINGLETON.has(row.kind) && live.some((r) => r.kind === row.kind)) return null;
      if (NAMED.has(row.kind) && live.some((r) => r.kind === row.kind && r.name === row.name)) return null;
      const r: SavedItemRow = {
        id: nextId("sv"),
        owner_user_id: row.owner_user_id,
        organization_id: null,
        kind: row.kind,
        name: row.name,
        payload: row.payload,
        visibility: "private",
        created_at: at.toISOString(),
        updated_at: at.toISOString(),
        deleted_at: null,
      };
      state.saved.push(r);
      return r;
    },
    async updateSaved(userId, id, patch, at) {
      const r = liveSaved(userId).find((x) => x.id === id);
      if (!r) return null;
      if (patch.name !== undefined) {
        const clash = NAMED.has(r.kind) && liveSaved(userId).some((x) => x.id !== id && x.kind === r.kind && x.name === patch.name);
        if (clash) return null;
        r.name = patch.name;
      }
      if (patch.payload !== undefined) r.payload = patch.payload;
      r.updated_at = at.toISOString();
      return r;
    },
    async softDeleteSaved(userId, id, at) {
      const r = liveSaved(userId).find((x) => x.id === id);
      if (!r) return false;
      r.deleted_at = at.toISOString();
      return true;
    },

    async getCivic(id) {
      return state.civic.find((r) => r.id === id) ?? null;
    },
    async findCivic(userId, kind, target) {
      return state.civic.find((r) => r.user_id === userId && r.kind === kind && r.target_id === target && r.revoked_at === null) ?? null;
    },
    async listCivic(kind, target, limit) {
      return state.civic.filter((r) => r.kind === kind && r.target_id === target && r.revoked_at === null).slice(0, limit);
    },
    async listCivicForTargets(kind, targets) {
      const set = new Set(targets);
      return state.civic.filter((r) => r.kind === kind && set.has(r.target_id) && r.revoked_at === null);
    },
    async tallyCivic(kind, scope) {
      const rows = state.civic.filter(
        (r) =>
          r.kind === kind &&
          r.revoked_at === null &&
          ("target" in scope ? r.target_id === scope.target : r.target_id.startsWith(scope.prefix)),
      );
      const groups = new Map<string, CivicTallyRow>();
      for (const r of rows) {
        const value = typeof r.payload.value === "string" ? r.payload.value : null;
        const k = `${r.target_id}\u0000${value}`;
        const g = groups.get(k) ?? { target_id: r.target_id, value, n: 0 };
        g.n++;
        groups.set(k, g);
      }
      return [...groups.values()];
    },
    async listCivicByUser(userId) {
      return state.civic.filter((r) => r.user_id === userId);
    },
    async insertCivic(row, at) {
      if (ONE_PER_PERSON.has(row.kind) && state.civic.some((r) => r.user_id === row.user_id && r.kind === row.kind && r.target_id === row.target_id && r.revoked_at === null)) {
        return null;
      }
      const r: CivicRow = {
        id: nextId("cv"),
        user_id: row.user_id,
        kind: row.kind,
        target_id: row.target_id,
        payload: row.payload,
        created_at: at.toISOString(),
        revoked_at: null,
      };
      state.civic.push(r);
      return r;
    },
    async updateCivicPayload(id, userId, payload) {
      const r = state.civic.find((x) => x.id === id && x.user_id === userId && x.revoked_at === null);
      if (!r) return null;
      r.payload = payload;
      return r;
    },
    async revokeCivic(id, userId, at) {
      const r = state.civic.find((x) => x.id === id && x.user_id === userId && x.revoked_at === null);
      if (!r) return false;
      r.revoked_at = at.toISOString();
      return true;
    },

    async listAuditByActor(userId, limit) {
      return state.audit
        .filter((a) => a.actor_user_id === userId)
        .slice(0, limit)
        .map(({ actor_user_id: _a, ...rest }) => rest);
    },
    async listOwnedConversations(userId) {
      return state.conversations.filter((c) => c.owner_user_id === userId && c.deleted_at === null);
    },
    async listMessagesFor(ids) {
      const set = new Set(ids);
      return state.messages.filter((m) => set.has(m.conversation_id)).sort((a, b) => a.seq - b.seq);
    },

    async listUsersDeletedBefore(cutoff, limit) {
      const t = cutoff.getTime();
      return [...state.users.values()]
        .filter((u) => u.deletedAt !== null && new Date(u.deletedAt).getTime() <= t)
        .slice(0, limit)
        .map((u) => ({ id: u.id }));
    },
    async detachOrgRows(userId) {
      log(`detachOrgRows:${userId}`);
      let conversations = 0;
      let saved_items = 0;
      for (const c of state.conversations) if (c.owner_user_id === userId && c.visibility === "org") { c.owner_user_id = null; conversations++; }
      for (const s of state.saved) if (s.owner_user_id === userId && s.visibility === "org") { s.owner_user_id = null; saved_items++; }
      return { conversations, saved_items };
    },
    async deletePrivateRows(userId) {
      log(`deletePrivateRows:${userId}`);
      const c0 = state.conversations.length;
      const gone = new Set(state.conversations.filter((c) => c.owner_user_id === userId && c.visibility === "private").map((c) => c.id));
      state.conversations = state.conversations.filter((c) => !gone.has(c.id));
      state.messages = state.messages.filter((m) => !gone.has(m.conversation_id));
      const s0 = state.saved.length;
      state.saved = state.saved.filter((s) => !(s.owner_user_id === userId && s.visibility === "private"));
      return { conversations: c0 - state.conversations.length, saved_items: s0 - state.saved.length };
    },
    async anonymizeAudit(userId, actorHash) {
      log(`anonymizeAudit:${userId}`);
      let n = 0;
      for (const a of state.audit) {
        if (a.actor_user_id === userId || a.target === userId) {
          a.actor_user_id = null;
          if (a.target === userId) a.target = actorHash;
          a.meta = { ...(a.meta ?? {}), actor_hash: actorHash };
          n++;
        }
      }
      return n;
    },
    async deleteAuditOlderThan(cutoff) {
      log("deleteAuditOlderThan");
      const before = state.audit.length;
      state.audit = state.audit.filter((a) => new Date(a.created_at).getTime() >= cutoff.getTime());
      return before - state.audit.length;
    },
    async deleteUser(userId) {
      log(`deleteUser:${userId}`);
      const existed = state.users.delete(userId);
      // FK cascade emulation: everything personal goes with the user.
      state.sessions = state.sessions.filter((s) => s.userId !== userId);
      state.apiKeys = state.apiKeys.filter((k) => k.userId !== userId);
      state.embedTokens = state.embedTokens.filter((k) => k.userId !== userId);
      state.members = state.members.filter((m) => m.user_id !== userId);
      state.prefs.delete(userId);
      state.civic = state.civic.filter((c) => c.user_id !== userId);
      return existed;
    },
  };
}
