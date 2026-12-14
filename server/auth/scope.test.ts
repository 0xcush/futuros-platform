import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PgDialect } from "drizzle-orm/pg-core";
import { conversation, savedItem } from "../db/schema/index.js";
import { canEdit, canRead, visibleTo, type Membership } from "./scope.js";

const dialect = new PgDialect();
const render = (q: ReturnType<typeof visibleTo>) => dialect.sqlToQuery(q);

describe("visibleTo", () => {
  test("owner OR (org in mine AND visibility=org)", () => {
    const q = render(visibleTo(conversation, "u1", ["o1", "o2"]));
    expect(q.sql).toContain('"conversation"."owner_user_id" = $1');
    expect(q.sql).toContain('"conversation"."organization_id" in ($2, $3)');
    expect(q.sql).toContain('"conversation"."visibility" = $4');
    expect(q.params).toEqual(["u1", "o1", "o2", "org"]);
  });
  test("no orgs: owner-only, no IN clause", () => {
    const q = render(visibleTo(savedItem, "u1", []));
    expect(q.sql).not.toContain(" in (");
    expect(q.params).toEqual(["u1"]);
  });
});

describe("canRead / canEdit", () => {
  const owner: Membership[] = [{ organizationId: "o1", role: "owner" }];
  const member: Membership[] = [{ organizationId: "o1", role: "member" }];
  const otherOrg: Membership[] = [{ organizationId: "o9", role: "owner" }];
  const privateRow = { ownerUserId: "u1", organizationId: null, visibility: "private" as const };
  const orgRow = { ownerUserId: "u1", organizationId: "o1", visibility: "org" as const };
  const orphanOrgRow = { ownerUserId: null, organizationId: "o1", visibility: "org" as const };

  test("owner always reads and edits", () => {
    expect(canRead(privateRow, "u1", [])).toBe(true);
    expect(canEdit(privateRow, "u1", [])).toBe(true);
  });
  test("private row is invisible to anyone else, even an org owner", () => {
    expect(canRead(privateRow, "u2", owner)).toBe(false);
    expect(canEdit(privateRow, "u2", owner)).toBe(false);
  });
  test("org row: members read, only owner/admin edit", () => {
    expect(canRead(orgRow, "u2", member)).toBe(true);
    expect(canEdit(orgRow, "u2", member)).toBe(false);
    expect(canEdit(orgRow, "u2", owner)).toBe(true);
    expect(canEdit(orgRow, "u2", [{ organizationId: "o1", role: "admin" }])).toBe(true);
  });
  test("org row with a departed owner still belongs to the org", () => {
    expect(canRead(orphanOrgRow, "u3", member)).toBe(true);
    expect(canEdit(orphanOrgRow, "u3", owner)).toBe(true);
    expect(canRead(orphanOrgRow, "u3", otherOrg)).toBe(false);
  });
});

describe("grep guard: every read/write of scoped tables goes through scope.ts", () => {
  const ROOT = join(import.meta.dir, "..", "..");
  const SCOPED = /\.(from|update|delete|insert)\(\s*(?:schema\.)?(conversation|message|savedItem)\s*\)/;
  const NAMES = ["conversation", "message", "savedItem"];

  function* walk(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (name === "node_modules" || name === "migrations") continue;
      if (statSync(p).isDirectory()) yield* walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) yield p;
    }
  }

  /** Names imported (un-aliased) from a scope module in this file. */
  function importedFromScope(src: string): Set<string> {
    const out = new Set<string>();
    for (const m of src.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'][^"']*auth\/scope\.js["']|import\s*\{([^}]*)\}\s*from\s*["']\.\/scope\.js["']/g)) {
      for (const part of (m[1] ?? m[2] ?? "").split(",")) {
        const name = part.trim();
        if (name && !/\sas\s/.test(name)) out.add(name);
      }
    }
    return out;
  }

  function files(): Array<{ rel: string; src: string }> {
    const out: Array<{ rel: string; src: string }> = [];
    for (const dir of ["api", "server"]) {
      for (const file of walk(join(ROOT, dir))) {
        const rel = relative(ROOT, file);
        if (rel === join("server", "auth", "scope.ts")) continue;
        out.push({ rel, src: readFileSync(file, "utf8") });
      }
    }
    return out;
  }

  test("no raw db.select().from(conversation|message|savedItem) unless the table was imported from scope.ts", () => {
    const offenders: string[] = [];
    for (const { rel, src } of files()) {
      const fromScope = importedFromScope(src);
      src.split("\n").forEach((line, i) => {
        const m = SCOPED.exec(line);
        if (m && !fromScope.has(m[2])) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  test("outside server/db, nobody imports the scoped tables straight from the schema", () => {
    const offenders: string[] = [];
    for (const { rel, src } of files()) {
      if (rel.startsWith(join("server", "db") + "/")) continue;
      for (const m of src.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s*from\s*["'][^"']*db\/schema\/(?:app|index)\.js["']/g)) {
        for (const part of m[1].split(",")) {
          const name = part.trim().split(/\s+as\s+/)[0];
          if (NAMES.includes(name)) offenders.push(`${rel}: ${name}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
