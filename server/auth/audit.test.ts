import { describe, expect, test } from "bun:test";
import type { NewAuditEvent } from "../db/schema/index.js";
import { buildAuditRow, createAuditRecorder, scrubMeta } from "./audit.js";

const DEV_ENV = { SCRAPE_HASH_SALT: "test-salt" };

describe("buildAuditRow", () => {
  test("hashes the ip, classifies the ua, scrubs the meta, keeps the action", async () => {
    const row = await buildAuditRow(
      {
        action: "login",
        actorUserId: "u1",
        ip: "203.0.113.9",
        userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
        meta: { path: "/sign-in/email-otp", email: "ana@example.org", note: "contact ana@example.org" },
      },
      DEV_ENV,
    );
    expect(row.action).toBe("login");
    expect(row.actorUserId).toBe("u1");
    expect(row.organizationId).toBeNull();
    expect(row.ipHash).toMatch(/^[0-9a-f]{16}$/);
    expect(row.ipHash).not.toContain("203");
    expect(row.uaClass).toBe("browser");
    expect(row.meta).toEqual({ path: "/sign-in/email-otp", email: "[redacted]", note: "[redacted]" });
  });

  test("production without SCRAPE_HASH_SALT stores a null ip_hash (hashIp refuses the public salt)", async () => {
    const row = await buildAuditRow({ action: "throttled", ip: "203.0.113.9" }, { VERCEL_ENV: "production" });
    expect(row.ipHash).toBeNull();
    // userAgent omitted → null (classifyUa only runs when UA is provided)
    expect(row.uaClass).toBeNull();
  });

  test("missing ip and ua are null, meta absent is null", async () => {
    const row = await buildAuditRow({ action: "otp_failed" }, DEV_ENV);
    expect(row.ipHash).toBeNull();
    expect(row.uaClass).toBeNull();
    expect(row.meta).toBeNull();
    expect(row.target).toBeNull();
  });
});

test("scrubMeta walks nested objects and arrays", () => {
  expect(scrubMeta({ a: { b: ["x@y.z", 1, { c: "fine" }] } })).toEqual({ a: { b: ["[redacted]", 1, { c: "fine" }] } });
  expect(scrubMeta(undefined)).toBeNull();
});

describe("createAuditRecorder", () => {
  test("writes the built row", async () => {
    const rows: NewAuditEvent[] = [];
    const record = createAuditRecorder(async (r) => {
      rows.push(r);
    }, DEV_ENV);
    await record({ action: "login", actorUserId: "u1", ip: "1.2.3.4" });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("login");
  });

  test("never throws when the writer fails", async () => {
    const record = createAuditRecorder(async () => {
      throw new Error("db down");
    }, DEV_ENV);
    await expect(record({ action: "login" })).resolves.toBeUndefined();
  });
});
