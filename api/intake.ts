// Vercel function: server-side intake for visitor-authored submissions.
//   POST /api/intake { kind: "pilot" | "inconsistency", ... } → validate, persist to
//        the Upstash intake queue, best-effort notify the Futuros inbox via Mailgun.
//   GET  /api/intake → { configured } (whether the durable store is wired).
//
// Why this exists: the pilot-proposal form and the "reportar inconsistencia" drawer
// used to write ONLY to the visitor's own localStorage — nothing ever reached the
// team. This endpoint is the missing transport. Same runtime shape as
// api/contribute.ts: Node runtime, named Web-fetch exports, `.js` imports, honest
// when unconfigured — we return persisted:false / notified:false rather than
// pretending delivery happened, and the client falls back to a mailto.

import { makeJson } from "../server/http/json.js";
import { readUpstashEnv, upstashConfigured, type UpstashEnv } from "../server/trust/store.js";
import { readMailgunEnv, mailgunConfigured, sendMailgun } from "../server/alerts/subscribe.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

export const config = { maxDuration: 30 };

export const PILOTS_KEY = "intake:pilots:v1";
export const INCONSISTENCIES_KEY = "intake:inconsistencies:v1";
export const INTROS_KEY = "intake:intros:v1";

const json = makeJson({ "Content-Type": "application/json", "Cache-Control": "no-store" });

const ENV = () => process.env as Record<string, string | undefined>;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

// Single-line fields: collapse ALL control characters (incl. \r\n) to a space before
// the length cap — several of these flow into the Mailgun SUBJECT (notifyText), where
// an embedded newline from user input is a header injection.
const CONTROL_RE = /[\u0000-\u001f\u007f]+/g;
const str = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(CONTROL_RE, " ").trim().slice(0, max) : "";

// Multi-line body blocks (problem / proposed_pilot / note): newlines are legitimate
// content rendered as body paragraphs, so normalize \r\n → \n and strip every OTHER
// control character. These fields must never reach a subject line.
const MULTILINE_CONTROL_RE = /[\u0000-\u0009\u000b-\u001f\u007f]+/g;
const multiline = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(MULTILINE_CONTROL_RE, " ").trim().slice(0, max) : "";

interface PilotIntake {
  kind: "pilot";
  name: string;
  email: string;
  country: string;
  /** Canonical eje slug (src/data/parameters.ts). */
  parameter: string;
  /** Canonical `FieldStatus` id — same vocabulary the catalog carries (src/lib/pilot-stage.ts). */
  stage: string;
  /**
   * Canonical `TicketBandId` (src/lib/ticket-bands.ts), so a proposal's ticket lands in the
   * same band the /pilotos filter searches on. Rows stored before the ladder was unified
   * carry retired ids ("5m-20m", "gt-20m") — read them as historical, not as current bands.
   */
  ticket: string;
  problem: string;
  proposed_pilot: string;
  lang: string;
  received_at: string;
}

interface InconsistencyIntake {
  kind: "inconsistency";
  citation_id: string;
  value: string;
  unit: string;
  geography: string;
  label: string;
  note: string;
  page: string;
  lang: string;
  received_at: string;
}

interface IntroIntake {
  kind: "intro";
  name: string;
  email: string;
  /** Stable identifier of the decision-maker (persona id, not a display name). */
  target: string;
  context: string;
  lang: string;
  received_at: string;
}

type Intake = PilotIntake | InconsistencyIntake | IntroIntake;

/** Validate + normalize the untrusted body. Never throws. */
export function validateIntake(body: unknown): { ok: true; item: Intake } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "missing body" };
  const b = body as Record<string, unknown>;
  const received_at = new Date().toISOString();
  const lang = str(b.lang, 5) || "es";

  if (b.kind === "pilot") {
    const email = str(b.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) return { ok: false, error: "a valid email is required" };
    const name = str(b.name, 200);
    const problem = multiline(b.problem, 2000);
    const proposed_pilot = multiline(b.proposed_pilot, 4000);
    if (!name || !problem || !proposed_pilot) return { ok: false, error: "name, problem and proposed_pilot are required" };
    return {
      ok: true,
      item: {
        kind: "pilot",
        name,
        email,
        country: str(b.country, 8),
        parameter: str(b.parameter, 60),
        stage: str(b.stage, 20),
        ticket: str(b.ticket, 20),
        problem,
        proposed_pilot,
        lang,
        received_at,
      },
    };
  }

  if (b.kind === "inconsistency") {
    const note = multiline(b.note, 2000);
    const citation_id = str(b.citation_id, 120);
    if (note.length < 4) return { ok: false, error: "a note of at least 4 characters is required" };
    if (!citation_id) return { ok: false, error: "citation_id is required" };
    return {
      ok: true,
      item: {
        kind: "inconsistency",
        citation_id,
        value: str(b.value, 120),
        unit: str(b.unit, 40),
        geography: str(b.geography, 120),
        label: str(b.label, 200),
        note,
        page: str(b.page, 300),
        lang,
        received_at,
      },
    };
  }

  if (b.kind === "intro") {
    const email = str(b.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) return { ok: false, error: "a valid email is required" };
    const name = str(b.name, 200);
    const target = str(b.target, 120);
    const context = multiline(b.context, 2000);
    if (!name || !target || context.length < 4) {
      return { ok: false, error: "name, target and a context of at least 4 characters are required" };
    }
    return {
      ok: true,
      item: {
        kind: "intro",
        name,
        email,
        target,
        context,
        lang,
        received_at,
      },
    };
  }

  return { ok: false, error: "kind must be 'pilot', 'inconsistency' or 'intro'" };
}

// Hard growth ceiling per intake queue (mirrors server/trust/store.ts MAX_INDEX):
// these lists have no reader yet, so submitter name+email would otherwise accumulate
// in Redis forever under a hostile POST loop. Past the cap we stop appending — the
// response stays 200 with an honest persisted:false, and the Mailgun notify path
// still delivers the submission.
export const MAX_INTAKE = 10_000;

/** One Upstash REST command, bearer-authed over fetch. Throws on transport/protocol error. */
async function redisCmd(e: UpstashEnv, command: (string | number)[]): Promise<unknown> {
  const res = await fetch(e.url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data && typeof data === "object" && data.error) throw new Error(String(data.error));
  return data.result;
}

/** Length-capped Upstash RPUSH. Never throws — returns ok:false. */
async function rpush(e: UpstashEnv, key: string, value: string): Promise<{ ok: boolean; error?: string }> {
  if (!upstashConfigured(e)) return { ok: false, error: "store_not_configured" };
  try {
    const size = await redisCmd(e, ["LLEN", key]);
    if (typeof size === "number" && size >= MAX_INTAKE) return { ok: false, error: "intake_capped" };
    await redisCmd(e, ["RPUSH", key, value]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "append_failed" };
  }
}

function notifyText(item: Intake): { subject: string; text: string } {
  if (item.kind === "pilot") {
    return {
      subject: `[Futuros] Pilot proposal — ${item.country} · ${item.parameter} · ${item.ticket}`,
      text:
        `New pilot proposal via futuros.xyz/enviar-piloto.\n\n` +
        `Name/role: ${item.name}\nEmail: ${item.email}\nCountry: ${item.country}\n` +
        `Parameter: ${item.parameter}\nStage: ${item.stage}\nTicket: ${item.ticket}\nLang: ${item.lang}\n\n` +
        `PROBLEM:\n${item.problem}\n\nPROPOSED PILOT:\n${item.proposed_pilot}\n`,
    };
  }
  if (item.kind === "inconsistency") {
    return {
      subject: `[Futuros] Inconsistency report — ${item.citation_id}`,
      text:
        `New data-inconsistency report via the source-trace drawer.\n\n` +
        `Citation: ${item.citation_id}\nValue shown: ${item.value}${item.unit ? ` ${item.unit}` : ""}\n` +
        `Geography: ${item.geography}\nLabel: ${item.label}\nPage: ${item.page}\nLang: ${item.lang}\n\n` +
        `NOTE:\n${item.note}\n`,
    };
  }
  return {
    subject: `[Futuros] Intro request — ${item.target}`,
    text:
      `New introduction request via a persona / actor card.\n\n` +
      `Name: ${item.name}\nEmail: ${item.email}\nTarget: ${item.target}\nLang: ${item.lang}\n\n` +
      `CONTEXT:\n${item.context}\n`,
  };
}

export async function GET(): Promise<Response> {
  return json({ configured: upstashConfigured(readUpstashEnv(ENV())) });
}

export async function POST(req: Request): Promise<Response> {
  const rl = await rateLimit(`intake:${clientIp(req)}`, { max: 8, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited", retry_after: rl.retryAfter }, 429);

  let body: unknown;
  try {
    body = await readJsonLimited(req);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "request body too large" }, 413);
    return json({ ok: false, error: "invalid JSON body" }, 400);
  }

  const v = validateIntake(body);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);

  const key = v.item.kind === "pilot" ? PILOTS_KEY : v.item.kind === "intro" ? INTROS_KEY : INCONSISTENCIES_KEY;
  const append = await rpush(readUpstashEnv(ENV()), key, JSON.stringify(v.item));

  // Best-effort inbox notify — a second, independent delivery channel. Never blocks.
  let notified = false;
  let notifyReason: string | undefined;
  const mg = readMailgunEnv(ENV());
  if (mailgunConfigured(mg) && mg.notify) {
    // Aggregate notify ceiling. Every accepted submission mails the operator, and the
    // only other bound is 8/min PER IP — so an attacker rotating IPs (trivial, and the
    // exact threat the per-IP cap already concedes) drives unbounded mail at our own
    // inbox, our Mailgun spend and our sending-domain reputation. Mirrors the global
    // gate in api/alerts-subscribe.ts and is sized far above real submission volume.
    // Shedding it loses NOTHING: the row is already persisted above, and the response
    // names the reason rather than reporting a bare notified:false, which would read as
    // a transport failure and send a legitimate submitter chasing a mailto fallback.
    const g = await rateLimit("intake:global", { max: 60, windowMs: 3_600_000 });
    if (g.limited) {
      notifyReason = "notify_rate_limited";
    } else {
      const { subject, text } = notifyText(v.item);
      try {
        const sent = await sendMailgun(mg, { to: mg.notify, subject, text }, fetch as never);
        notified = sent.ok;
      } catch {
        notified = false;
      }
    }
  }

  return json({
    ok: true,
    persisted: append.ok,
    notified,
    ...(append.ok ? {} : { reason: append.error || "store_not_configured" }),
    ...(notifyReason ? { notify_reason: notifyReason } : {}),
  });
}
