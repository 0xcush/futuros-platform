import { expect, test } from "bun:test";
import { buildExportBundle, splitExportBundle } from "./export.js";
import { createMemoryStore } from "./store-memory.js";
import { alice, NOW } from "./testing.js";

function seeded() {
  const conv = (id: string, owner: string, title: string, day: string) => ({
    id, owner_user_id: owner, organization_id: null, title, visibility: "private" as const, last_message_at: null,
    created_at: `2026-10-0${day}T00:00:00.000Z`, updated_at: `2026-10-0${day}T00:00:00.000Z`, deleted_at: null,
  });
  return createMemoryStore({
    users: [alice],
    conversations: [conv("c1", alice.id, "Uno", "1"), conv("c2", alice.id, "Dos", "2"), conv("c9", "u_bob", "Ajena", "2")],
    messages: [
      { id: "m2", conversation_id: "c1", seq: 2, role: "assistant", content: "Respuesta", citations: [], viz: null, followups: [], generation_id: "g1", model: "m", truncated: false, created_at: "2026-10-01T00:00:01.000Z" },
      { id: "m1", conversation_id: "c1", seq: 1, role: "user", content: "Pregunta", citations: null, viz: null, followups: null, generation_id: null, model: null, truncated: false, created_at: "2026-10-01T00:00:00.000Z" },
      { id: "mx", conversation_id: "c9", seq: 1, role: "user", content: "de Bob", citations: null, viz: null, followups: null, generation_id: null, model: null, truncated: false, created_at: "2026-10-01T00:00:00.000Z" },
    ],
    civic: [{ id: "cv1", user_id: alice.id, kind: "vote", target_id: "proposal:p1", payload: { value: "support" }, created_at: "2026-10-03T00:00:00.000Z", revoked_at: null }],
    audit: [{ id: "a1", actor_user_id: alice.id, action: "login", target: null, ua_class: "browser", meta: {}, created_at: "2026-10-03T00:00:00.000Z" }],
  });
}

test("bundle holds only the user's rows, messages ordered by seq, nothing of other users", async () => {
  const store = seeded();
  await store.setPreferences(alice.id, [{ key: "lang", value: "pt" }], NOW);
  const b = await buildExportBundle(store, alice, NOW);
  expect(b.version).toBe(1);
  expect(b.profile).toEqual({ id: alice.id, email: alice.email, name: "Alice", locale: "es", created_at: alice.createdAt });
  expect(b.preferences).toEqual({ lang: "pt" });
  expect(b.conversations.map((c) => c.conversation.id).sort()).toEqual(["c1", "c2"]);
  expect(b.conversations.find((c) => c.conversation.id === "c1")!.messages.map((m) => m.seq)).toEqual([1, 2]);
  expect(b.civic_actions.length).toBe(1);
  expect(b.audit_events.length).toBe(1);
  expect(JSON.stringify(b)).not.toContain("u_bob");
  expect(JSON.stringify(b)).not.toContain("de Bob");
});

test("messages are fetched in one batch, not per conversation", async () => {
  const store = seeded();
  let calls = 0;
  const real = store.listMessagesFor.bind(store);
  store.listMessagesFor = async (ids) => {
    calls++;
    return real(ids);
  };
  await buildExportBundle(store, alice, NOW);
  expect(calls).toBe(1);
});

test("splitExportBundle keeps one part under the cap, else chunks by conversation", async () => {
  const b = await buildExportBundle(seeded(), alice, NOW);
  expect(splitExportBundle(b, 4_000_000).length).toBe(1);
  const parts = splitExportBundle(b, 700);
  expect(parts.length).toBe(3);
  expect(parts[0].conversations).toEqual([]);
  expect(parts[0].parts_total).toBe(3);
  expect(parts[1].conversations.length).toBe(1);
  expect(parts[2].conversations.length).toBe(1);
  expect(parts.every((p, i) => p.part_index === i && p.parts_total === 3)).toBe(true);
});
