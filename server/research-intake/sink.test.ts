import { describe, expect, test } from "bun:test";
import { createMemorySink } from "./sink";
import { buildPayload, emptyFormState, type IaResearchIntakeRecord } from "./ia-research-intake";

const ID = "3f2b8c1e-9a4d-4e7f-8b2a-1c5d6e7f8a9b";
const SECRET_NAME = "Zelda Quiñones-Secretname";
const SECRET_SOURCES = "fuente-confidencial-xyz";

function record(over: Partial<IaResearchIntakeRecord> = {}): IaResearchIntakeRecord {
  const payload = buildPayload(
    {
      ...emptyFormState(),
      email: "zelda@example.org",
      whatsapp: "+525512345678",
      country: "MX",
      institution: "Uni",
      role: "Rol",
      full_name: SECRET_NAME,
      vertical_choice_1: 3,
      availability: "2to5_week",
      rate_basis: "discuss",
      publication_format: "both",
      data_sources: SECRET_SOURCES,
      institutional_restrictions: ["none"],
    },
    ID,
  );
  return { ...payload, submitted_at: "2026-11-06T10:00:00.000Z", ...over };
}

describe("memory sink", () => {
  test("saves once, then reports duplicate with the original timestamp", async () => {
    const sink = createMemorySink();
    expect(await sink.saveOnce(record())).toEqual({ status: "saved", submitted_at: "2026-11-06T10:00:00.000Z" });
    expect(await sink.saveOnce(record({ submitted_at: "2026-11-07T00:00:00.000Z" }))).toEqual({
      status: "duplicate",
      submitted_at: "2026-11-06T10:00:00.000Z",
    });
    expect(sink.records.size).toBe(1);
    expect(sink.calls).toBe(2);
  });

  test("concurrent saves store one record", async () => {
    const sink = createMemorySink();
    const out = await Promise.all([sink.saveOnce(record()), sink.saveOnce(record()), sink.saveOnce(record())]);
    expect(sink.records.size).toBe(1);
    expect(out.filter((x) => x.status === "saved")).toHaveLength(1);
  });

  test("failure mode throws, stores nothing, and can be switched off", async () => {
    const sink = createMemorySink({ failing: true });
    await expect(sink.saveOnce(record())).rejects.toThrow();
    expect(sink.records.size).toBe(0);
    sink.setFailing(false);
    expect((await sink.saveOnce(record())).status).toBe("saved");
  });

  test("stores a copy, not the caller's object", async () => {
    const sink = createMemorySink();
    const rec = record();
    await sink.saveOnce(rec);
    rec.full_name = "mutated";
    expect(sink.records.get(ID)!.full_name).toBe(SECRET_NAME);
  });
});
