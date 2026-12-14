// Portability bundle. Built at download time from the store; the
// signed link in the email is the only artefact that persists.

import type { WorkspaceStore } from "./store.js";
import type { AccountUser, AuditExportRow, CivicRow, ConversationRow, MessageRow, SavedItemRow } from "./types.js";

export const EXPORT_PART_MAX_BYTES = 4_000_000;
const AUDIT_LIMIT = 5_000;

export interface ExportBundle {
  version: 1;
  generated_at: string;
  part_index: number;
  parts_total: number;
  profile: { id: string; email: string; name: string | null; locale: string; created_at: string | null };
  preferences: Record<string, unknown>;
  saved_items: SavedItemRow[];
  conversations: Array<{ conversation: ConversationRow; messages: MessageRow[] }>;
  civic_actions: CivicRow[];
  audit_events: AuditExportRow[];
}

export async function buildExportBundle(store: WorkspaceStore, user: AccountUser, now: Date): Promise<ExportBundle> {
  const [preferences, saved_items, convs, civic_actions, audit_events] = await Promise.all([
    store.getPreferences(user.id),
    store.listSaved(user.id),
    store.listOwnedConversations(user.id),
    store.listCivicByUser(user.id),
    store.listAuditByActor(user.id, AUDIT_LIMIT),
  ]);
  // One query for every message (no per-conversation round trip).
  const messages = await store.listMessagesFor(convs.map((c) => c.id));
  const byConv = new Map<string, MessageRow[]>();
  for (const m of messages) {
    const list = byConv.get(m.conversation_id) ?? [];
    list.push(m);
    byConv.set(m.conversation_id, list);
  }
  const conversations = convs.map((conversation) => ({
    conversation,
    messages: (byConv.get(conversation.id) ?? []).sort((a, b) => a.seq - b.seq),
  }));
  return {
    version: 1,
    generated_at: now.toISOString(),
    part_index: 0,
    parts_total: 1,
    profile: { id: user.id, email: user.email, name: user.name, locale: user.locale, created_at: user.createdAt },
    preferences,
    saved_items,
    conversations,
    civic_actions,
    audit_events,
  };
}

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** One part when it fits; otherwise part 0 = everything but conversations, then
 *  conversations packed greedily (an oversized single conversation ships alone). */
export function splitExportBundle(bundle: ExportBundle, maxBytes = EXPORT_PART_MAX_BYTES): ExportBundle[] {
  if (bytes(bundle) <= maxBytes) return [{ ...bundle, part_index: 0, parts_total: 1 }];
  const head: ExportBundle = { ...bundle, conversations: [] };
  const chunks: ExportBundle["conversations"][] = [];
  let current: ExportBundle["conversations"] = [];
  let currentBytes = 0;
  for (const c of bundle.conversations) {
    const size = bytes(c);
    if (current.length && currentBytes + size > maxBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(c);
    currentBytes += size;
  }
  if (current.length) chunks.push(current);
  const parts_total = 1 + chunks.length;
  const empty: Omit<ExportBundle, "part_index" | "parts_total" | "conversations"> = {
    version: 1,
    generated_at: bundle.generated_at,
    profile: bundle.profile,
    preferences: {},
    saved_items: [],
    civic_actions: [],
    audit_events: [],
  };
  return [{ ...head, part_index: 0, parts_total }, ...chunks.map((conversations, i) => ({ ...empty, conversations, part_index: i + 1, parts_total }))];
}
