#!/usr/bin/env bun
/**
 * PostHog weekly analytics digest for Futuros (project 478450).
 *
 * Queries the last 7 days (vs the prior 7 for deltas) and renders a markdown
 * digest to stdout + `state/analytics/weekly-latest.md`. Designed to be run by
 * the autonomous daemon's weekly tick (or by hand), so it never opens email and
 * has no interactive surface.
 *
 * SECRET HANDLING — never hardcode the personal key. It is read, in order, from:
 *   1. env `POSTHOG_PERSONAL_KEY`
 *   2. untracked file `state/.posthog-personal-key` (gitignored)
 * If neither is present the script prints a graceful skip notice and exits 0,
 * so the daemon tick degrades cleanly (same pattern as the Notion push).
 *
 * Usage:  bun run scripts/posthog-weekly-digest.ts [--json] [--stdout-only]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";

const PROJECT_ID = "478450";
const HOST = "https://us.posthog.com";
const KEY_FILE = resolve(import.meta.dir, "..", "state", ".posthog-personal-key");
const OUT_FILE = resolve(import.meta.dir, "..", "state", "analytics", "weekly-latest.md");

function readKey(): string | null {
  const env = process.env.POSTHOG_PERSONAL_KEY?.trim();
  if (env) return env;
  try {
    const f = readFileSync(KEY_FILE, "utf8").trim();
    if (f) return f;
  } catch {}
  return null;
}

async function hogql(key: string, query: string): Promise<any[]> {
  const res = await fetch(`${HOST}/api/projects/${PROJECT_ID}/query/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
  });
  if (!res.ok) throw new Error(`HogQL ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { results?: any[] };
  return data.results ?? [];
}

function pct(cur: number, prev: number): string {
  if (!prev) return cur ? "▲ new" : "—";
  const d = Math.round(((cur - prev) / prev) * 100);
  return d === 0 ? "→ 0%" : `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}%`;
}

function table(rows: any[][], headers: string[]): string {
  if (!rows.length) return "_(sin datos esta semana)_\n";
  const head = `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((r) => `| ${r.map((c) => (c ?? "")).join(" | ")} |`).join("\n");
  return `${head}\n${body}\n`;
}

async function main() {
  const key = readKey();
  const stdoutOnly = process.argv.includes("--stdout-only");
  if (!key) {
    console.error(
      "[posthog-digest] No personal key found (env POSTHOG_PERSONAL_KEY or " +
        "state/.posthog-personal-key). Skipping digest — this is a clean no-op.",
    );
    process.exit(0);
  }

  // 7-day window vs prior 7-day window for deltas.
  const wk = "timestamp > now() - interval 7 day";
  const prevWk = "timestamp <= now() - interval 7 day and timestamp > now() - interval 14 day";

  const [
    pvCur, pvPrev, topPages, chatCur, chatPrev,
    topCountries, topPilots, sourceClicks, exportsRow, leads, geoRows,
  ] = await Promise.all([
    hogql(key, `select count() c, count(distinct person_id) u from events where event='$pageview' and ${wk}`),
    hogql(key, `select count() c, count(distinct person_id) u from events where event='$pageview' and ${prevWk}`),
    hogql(key, `select path(properties.$current_url) p, count() c, count(distinct person_id) u from events where event='$pageview' and ${wk} group by p order by c desc limit 12`),
    hogql(key, `select count() c, count(distinct person_id) u from events where event='chat_query' and ${wk}`),
    hogql(key, `select count() c from events where event='chat_query' and ${prevWk}`),
    hogql(key, `select properties.iso iso, count() c from events where event='country_select' and ${wk} group by iso order by c desc limit 10`),
    hogql(key, `select properties.slug slug, count() c from events where event='pilot_view' and ${wk} group by slug order by c desc limit 10`),
    hogql(key, `select count() c, count(distinct person_id) u from events where event='source_click' and ${wk}`),
    hogql(key, `select count() c from events where event='export' and ${wk}`),
    hogql(key, `select event, properties.target, properties.country, properties.parameter, timestamp from events where event in ('intro_request_submit','pilot_submit') and ${wk} order by timestamp desc limit 25`),
    hogql(key, `select properties.$geoip_country_name g, count(distinct person_id) u from events where event='$pageview' and ${wk} and g != '' group by g order by u desc limit 10`),
  ]);

  const g = (r: any[][], i = 0, j = 0, d = 0) => (r[i]?.[j] ?? d) as number;
  const pv = g(pvCur, 0, 0), pvU = g(pvCur, 0, 1), pvP = g(pvPrev, 0, 0);
  const chat = g(chatCur, 0, 0), chatU = g(chatCur, 0, 1), chatP = g(chatPrev, 0, 0);

  const fmtTs = (t: any) => String(t ?? "").slice(0, 10);
  const md = [
    `# Futuros — Resumen semanal de analítica`,
    ``,
    `_Proyecto PostHog 478450 · ventana: últimos 7 días vs. 7 días previos._`,
    ``,
    `## Audiencia`,
    ``,
    `| Métrica | Esta semana | Δ vs. semana previa |`,
    `| --- | --- | --- |`,
    `| Páginas vistas | ${pv} | ${pct(pv, pvP)} |`,
    `| Visitantes únicos | ${pvU} | — |`,
    `| Consultas al chat | ${chat} | ${pct(chat, chatP)} |`,
    `| Usuarios del chat | ${chatU} | — |`,
    `| Clics en fuentes (§) | ${g(sourceClicks, 0, 0)} | — |`,
    `| Exportaciones CSV | ${g(exportsRow, 0, 0)} | — |`,
    ``,
    `## Páginas más vistas`,
    ``,
    table(topPages.map((r) => [r[0], r[1], r[2]]), ["Página", "Vistas", "Únicos"]),
    `## Países por origen (GeoIP)`,
    ``,
    table(geoRows.map((r) => [r[0], r[1]]), ["País", "Visitantes"]),
    `## Países más explorados (atlas)`,
    ``,
    table(topCountries.map((r) => [r[0], r[1]]), ["ISO", "Selecciones"]),
    `## Pilotos más vistos`,
    ``,
    table(topPilots.map((r) => [r[0], r[1]]), ["Piloto", "Vistas"]),
    `## 🔔 Leads (solicitudes de intro / propuestas de piloto)`,
    ``,
    leads.length
      ? table(
          leads.map((r) => [r[0]?.replace("_submit", "").replace("intro_request", "intro"), r[1] || r[2] || "—", fmtTs(r[4])]),
          ["Tipo", "Objetivo / país", "Fecha"],
        ) + `\n→ Contactos (nombre + email) en PostHog → Personas (perfiles identificados).`
      : `_Ninguno esta semana._`,
    ``,
    `---`,
    `_Generado por scripts/posthog-weekly-digest.ts._`,
  ].join("\n");

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ pageviews: pv, visitors: pvU, chat, leads: leads.length }, null, 2));
  }
  console.log(md);

  if (!stdoutOnly) {
    if (!existsSync(dirname(OUT_FILE))) mkdirSync(dirname(OUT_FILE), { recursive: true });
    writeFileSync(OUT_FILE, md);
    console.error(`\n[posthog-digest] wrote ${OUT_FILE}`);
  }
}

main().catch((e) => {
  console.error("[posthog-digest] failed:", e.message);
  process.exit(1);
});
