import { afterEach, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  adapterMercadoPublicoCl,
  citeMpUrl,
  MP_EXAMPLE_TICKET,
  MP_SOURCE,
  MP_TICKET_ENV,
  MP_VERSION_ORDERS,
  MP_VERSION_TENDERS,
  mpFecha,
  mpMetricFields,
  mpPeriods,
  mpTickets,
  mpUrl,
  parseMpList,
  toMpObservation,
} from "./mercado-publico-cl";

// Verbatim rows from the live 2026-09-29 lists (fetched 2026-09-30), trimmed to
// four rows per estado; Cantidad rewritten to the trimmed length.
const FIX = path.join(import.meta.dir, "fixtures");
const LIC = fs.readFileSync(path.join(FIX, "mercado-publico-cl-licitaciones-29092026.trimmed.json"), "utf8");
const OC = fs.readFileSync(path.join(FIX, "mercado-publico-cl-ordenesdecompra-29092026.trimmed.json"), "utf8");

const savedTicket = process.env[MP_TICKET_ENV];
afterEach(() => {
  if (savedTicket === undefined) delete process.env[MP_TICKET_ENV];
  else process.env[MP_TICKET_ENV] = savedTicket;
});

test("mpFecha / mpUrl build the documented DDMMYYYY GET", () => {
  expect(mpFecha("2026-09-29")).toBe("29092026");
  expect(mpUrl("licitaciones", "2026-09-29", "T")).toBe(
    "https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json?fecha=29092026&ticket=T",
  );
});

test("cited URL redacts the ticket", () => {
  const u = citeMpUrl("ordenesdecompra", "2026-09-29");
  expect(u).toContain("ordenesdecompra.json?fecha=29092026");
  expect(u).toContain("ticket={TICKET}");
  expect(u).not.toContain(MP_EXAMPLE_TICKET);
});

test("parses the tender fixture into per-estado counts", () => {
  const p = parseMpList(LIC, "licitaciones");
  expect(p.ok).toBe(true);
  if (!p.ok) return;
  expect(p.listed).toBe(23);
  expect(p.byState).toEqual({ published: 4, closed: 4, deserted: 4, awarded: 4, revoked: 4, suspended: 3 });
});

test("parses the purchase-order fixture into per-estado counts", () => {
  const p = parseMpList(OC, "ordenesdecompra");
  expect(p.ok).toBe(true);
  if (!p.ok) return;
  expect(p.listed).toBe(20);
  expect(p.byState).toEqual({ sent: 4, in_process: 4, accepted: 4, cancelled: 4, received: 4 });
});

test("rate-limit, bad ticket, truncated and junk bodies are rejected, never counted", () => {
  const busy = parseMpList(
    '{"Codigo":10500,"Mensaje":"Lo sentimos. Hemos detectado que existen peticiones simultáneas."}',
    "licitaciones",
  );
  expect(busy).toMatchObject({ ok: false, retryable: true });
  const bad = parseMpList('{"Codigo":203,"Mensaje":"Ticket no válido."}', "licitaciones");
  expect(bad).toMatchObject({ ok: false, retryable: false });
  const trunc = parseMpList('{"Cantidad":3,"Listado":[{"CodigoEstado":5}]}', "licitaciones");
  expect(trunc.ok).toBe(false);
  expect(parseMpList("<html>502</html>", "licitaciones").ok).toBe(false);
  expect(parseMpList(null, "licitaciones").ok).toBe(false);
});

test("raw control characters in names do not break parsing", () => {
  const body = '{"Cantidad":1,"Listado":[{"Codigo":"1-1-SE26","Nombre":"A\tB\u0001C","CodigoEstado":4}]}';
  const p = parseMpList(body, "ordenesdecompra");
  expect(p).toMatchObject({ ok: true, listed: 1, byState: { sent: 1 } });
});

test("unknown estado codes go to other, not to a documented state", () => {
  const p = parseMpList('{"Cantidad":2,"Listado":[{"CodigoEstado":99},{"CodigoEstado":8}]}', "licitaciones");
  expect(p).toMatchObject({ ok: true, byState: { other: 1, awarded: 1 } });
});

test("observation carries CHL, day period, version, redacted URL and only counts", () => {
  const p = parseMpList(LIC, "licitaciones");
  if (!p.ok) throw new Error("fixture must parse");
  const o = toMpObservation("licitaciones", "2026-09-29", p, "2026-09-30T00:00:00.000Z");
  expect(o).toMatchObject({
    iso3: "CHL",
    period: "2026-09-29",
    source: MP_SOURCE,
    version: MP_VERSION_TENDERS,
    mp_n_listed: 23,
    mp_n_published: 4,
    mp_n_awarded: 4,
    mp_n_other: 0,
  });
  expect(o.source_url).toContain("{TICKET}");
  // aggregates only: no codes / names leak into the stored row
  expect(JSON.stringify(o)).not.toContain("LE26");
  const q = parseMpList(OC, "ordenesdecompra");
  if (!q.ok) throw new Error("fixture must parse");
  expect(toMpObservation("ordenesdecompra", "2026-09-29", q, "x").version).toBe(MP_VERSION_ORDERS);
});

test("absent documented states are explicit zeros from a complete list", () => {
  const f = mpMetricFields("ordenesdecompra", { listed: 2, byState: { sent: 2 } });
  expect(f).toEqual({
    mp_n_listed: 2, mp_n_sent: 2, mp_n_in_process: 0, mp_n_accepted: 0,
    mp_n_cancelled: 0, mp_n_received: 0, mp_n_other: 0,
  });
});

test("only closed days are requested, newest first, bounded", () => {
  const now = new Date("2026-09-30T12:00:00Z");
  expect(mpPeriods(now, 3)).toEqual(["2026-09-29", "2026-09-28", "2026-09-27"]);
  expect(mpPeriods(now, 0)).toEqual(["2026-09-29"]);
  expect(mpPeriods(now, 500).length).toBe(90);
});

test("dedicated ticket is tried first, example ticket is the fallback", () => {
  delete process.env[MP_TICKET_ENV];
  expect(mpTickets()).toEqual([MP_EXAMPLE_TICKET]);
  process.env[MP_TICKET_ENV] = " OWN-TICKET ";
  expect(mpTickets()).toEqual(["OWN-TICKET", MP_EXAMPLE_TICKET]);
});

test("adapter identity", () => {
  expect(adapterMercadoPublicoCl.source as string).toBe("MERCADO_PUBLICO_CL");
  expect(typeof adapterMercadoPublicoCl.run).toBe("function");
});
