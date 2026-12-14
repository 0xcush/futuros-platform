import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT, useLang, type Lang } from "@/i18n/I18nProvider";
import { newId, pushQueue, type PilotSubmission } from "@/lib/local-queue";
import { track, identifyLead, hashedAnalyticsId } from "@/lib/analytics";
import { COUNTRIES, COUNTRIES_ALPHA } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { INTAKE_STAGES } from "@/lib/pilot-stage";
import { TICKET_BANDS, formatBand, type TicketBandId } from "@/lib/ticket-bands";
import { usePilotsIndex } from "@/lib/queries";
import type { FieldStatus } from "@/types/pilot";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/Toast";

const QUEUE = "futuros_q_pilots";
/** Triage inbox. The form writes to the local queue AND opens a mailto draft. */
const INTAKE_EMAIL = "marcus@ladp.io";

function readQueryDefaults() {
  if (typeof window === "undefined") return {};
  try {
    const u = new URL(window.location.href);
    const country = u.searchParams.get("country");
    const parameter = u.searchParams.get("parameter");
    return {
      ...(country ? { country } : {}),
      ...(parameter ? { parameter } : {}),
    };
  } catch {
    return {};
  }
}

interface PilotIntakeForm {
  name: string;
  email: string;
  problem: string;
  proposed_pilot: string;
  country: string;
  parameter: (typeof PARAMETERS)[number]["slug"];
  /** Canonical `field_status` vocabulary — the same one the catalog carries. */
  stage: FieldStatus;
  /** Canonical ticket-band id — the same ladder /pilotos filters on. */
  ticket: TicketBandId;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

export function EnviarPilotoPage() {
  const t = useT();
  const { lang } = useLang();
  const seed = readQueryDefaults() as { country?: string; parameter?: string };
  const [form, setForm] = useState<PilotIntakeForm>({
    name: "",
    email: "",
    problem: "",
    proposed_pilot: "",
    country: seed.country && COUNTRIES.some((c) => c.iso3 === seed.country) ? seed.country : "MEX",
    parameter:
      seed.parameter && PARAMETERS.some((p) => p.slug === seed.parameter)
        ? (seed.parameter as PilotIntakeForm["parameter"])
        : PARAMETERS[0].slug,
    stage: "idea",
    ticket: "250k-1m",
  });
  // Doubles as a prefetch for the library this page links to, so the count can
  // never disagree with the page the reader lands on.
  const pilotsIndex = usePilotsIndex();
  const pilotCount = pilotsIndex.data?.length ?? null;

  // Localized + re-sorted per locale. COUNTRIES_ALPHA is sorted once at module
  // level in Spanish, so it must be copied before sorting — mutating it would
  // re-order every other menu built from it.
  const countries = useMemo(
    () =>
      [...COUNTRIES_ALPHA]
        .map((c) => ({ iso3: c.iso3, label: countryName(c.iso3, lang) || c.name }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [lang],
  );
  const parameters = useMemo(
    () => PARAMETERS.map((p) => ({ slug: p.slug, name: paramName(p.slug, lang) })),
    [lang],
  );
  // null = not submitted yet; "server" = the proposal reached /api/intake;
  // "local" = server delivery failed, the mailto draft is the delivery channel.
  const [delivery, setDelivery] = useState<null | "server" | "local">(null);
  const [sending, setSending] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const formEl = e.currentTarget as HTMLFormElement;
    if (!formEl.checkValidity()) {
      haptic.warn();
      toast(t("routes-enviar-piloto.toast_check_fields"), { tone: "warn" });
      return;
    }
    if (sending) return;
    setSending(true);
    const stageLabel = t(`routes-enviar-piloto.stage_${form.stage}`);
    const ticketLabel = formatBand(form.ticket);
    const abstract = [
      t("routes-enviar-piloto.abstract_problem_label"),
      form.problem,
      ``,
      t("routes-enviar-piloto.abstract_pilot_label"),
      form.proposed_pilot,
      ``,
      t("routes-enviar-piloto.abstract_stage", { stage: stageLabel }),
      t("routes-enviar-piloto.abstract_ticket", { ticket: ticketLabel }),
    ].join("\n");

    const item: PilotSubmission = {
      id: newId("p"),
      ts: new Date().toISOString(),
      name: form.name,
      email: form.email,
      country: form.country,
      parameter: form.parameter,
      abstract,
      lang,
    };
    pushQueue(QUEUE, item);
    // The full lead (name, email, proposal text) is captured server-side by the intake
    // queue above — that is the system of record. PostHog only stitches this submission
    // to a stable pseudonym for funnel analytics: the distinct_id is a client-side
    // sha-256 of the email and the person properties carry NO PII (no raw email, name,
    // or free-text) so we don't duplicate contact data into a US analytics tool.
    void hashedAnalyticsId(form.email).then((id) => {
      if (id) identifyLead(id, {
        latest_pilot_country: form.country,
        latest_pilot_parameter: form.parameter,
        lang,
      });
    });
    // Event props stay vocabulary-only. The free-text problem / proposed_pilot
    // already ride the server intake (system of record); putting them on a
    // PostHog event would duplicate visitor-authored text into a US analytics
    // tool — the same leftover the identifyLead path already closed.
    track("pilot_submit", {
      country: form.country,
      parameter: form.parameter,
      stage: form.stage,
      ticket: form.ticket,
      lang,
    });

    // Primary delivery: POST the full proposal to the server intake. Only claim
    // "recibido" when the server actually accepted it.
    let deliveredToServer = false;
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "pilot",
          name: form.name,
          email: form.email,
          country: form.country,
          parameter: form.parameter,
          stage: form.stage,
          ticket: form.ticket,
          problem: form.problem,
          proposed_pilot: form.proposed_pilot,
          lang,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; persisted?: boolean; notified?: boolean };
      deliveredToServer = !!data.ok && (!!data.persisted || !!data.notified);
    } catch {
      deliveredToServer = false;
    }
    setSending(false);

    if (deliveredToServer) {
      haptic.success();
      toast(t("routes-enviar-piloto.toast_received"), { tone: "success" });
      setDelivery("server");
    } else {
      // Honest fallback: the mailto draft IS the delivery channel — open it and say so.
      haptic.warn();
      toast(t("routes-enviar-piloto.toast_local_only"), { tone: "warn" });
      try {
        if (typeof window !== "undefined") {
          window.open(buildMailtoFor(form, t, lang), "_blank", "noopener");
        }
      } catch {}
      setDelivery("local");
    }
  };

  const handleInvalid = (_e: React.FormEvent) => {
    haptic.warn();
    toast(t("routes-enviar-piloto.toast_check_fields"), { tone: "warn" });
  };

  const mailtoLink = buildMailtoFor(form, t, lang);

  if (delivery) {
    const server = delivery === "server";
    return (
      <PageShell
        crumb={t("nav.send_pilot")}
        title={server ? t("routes-enviar-piloto.title_submitted") : t("routes-enviar-piloto.title_submitted_local")}
      >
        <div data-ph-mask className="border border-[var(--accent)] bg-[var(--accent)]/10 p-6 mb-6">
          <div className="font-mono uppercase tracking-wider text-[11px] text-[var(--accent)] mb-1">
            {server
              ? t("routes-enviar-piloto.submitted_badge")
              : t("routes-enviar-piloto.submitted_badge_local")}
          </div>
          <p className="text-[var(--ink-2)] mb-3">
            {server
              ? t("routes-enviar-piloto.submitted_desc_server_pre")
              : t("routes-enviar-piloto.submitted_desc_pre")}{" "}
            <span className="font-mono text-[var(--accent-2)]">{INTAKE_EMAIL}</span>
            {server
              ? t("routes-enviar-piloto.submitted_desc_server_post")
              : t("routes-enviar-piloto.submitted_desc_post")}
          </p>
          <p className="text-[var(--ink-2)] text-sm mb-4">
            {server
              ? <>
                  {t("routes-enviar-piloto.submitted_sla_mid")}
                  <strong>{t("routes-enviar-piloto.submitted_sla_hours")}</strong>
                  {t("routes-enviar-piloto.submitted_sla_tail")}
                </>
              : t("routes-enviar-piloto.submitted_local_next_step")}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/enviar-piloto/cola"
              className="text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--accent)] text-[var(--accent-2)] hover:bg-[var(--accent-soft)] rounded-[2px]"
            >
              {t("routes-enviar-piloto.link_view_queue_local")}
            </Link>
            <a
              href={mailtoLink}
              className="text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] rounded-[2px]"
            >
              {t("routes-enviar-piloto.link_resend_mailto")}
            </a>
            <Link
              to="/pilotos"
              className="text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] rounded-[2px]"
            >
              {t("routes-enviar-piloto.link_pilot_library")}
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell crumb={t("nav.send_pilot")} title={t("routes-enviar-piloto.title_propose")}>
      <div className="pb-24 md:pb-12">
        {/* SLA + sample library banner */}
        <div className="grid md:grid-cols-2 gap-3 mb-6 max-w-3xl">
          <div className="border border-[var(--hairline)] rounded-[2px] p-3 bg-[var(--paper-2)]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent-2)] mb-1">
              {t("routes-enviar-piloto.banner_sla_title")}
            </div>
            <p className="text-xs text-[var(--ink-2)] leading-snug">
              {t("routes-enviar-piloto.banner_sla_body")}
            </p>
          </div>
          <div className="border border-[var(--hairline)] rounded-[2px] p-3 bg-[var(--paper-2)]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent-2)] mb-1">
              {t("routes-enviar-piloto.banner_library_title")}
            </div>
            <p className="text-xs text-[var(--ink-2)] leading-snug mb-2">
              {t("routes-enviar-piloto.banner_library_body")}
            </p>
            <Link
              to="/pilotos"
              className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)] hover:text-[var(--accent-2)] underline-offset-2 hover:underline"
            >
              {pilotCount == null
                ? t("routes-enviar-piloto.banner_library_link")
                : t("routes-enviar-piloto.banner_library_link_n", { n: pilotCount })}
            </Link>
          </div>
        </div>

        <p className="text-[var(--ink-2)] mb-6 max-w-2xl">
          {t("routes-enviar-piloto.intro")}
        </p>

        <form
          onSubmit={handleSubmit}
          onInvalid={handleInvalid}
          noValidate={false}
          className="grid gap-5 max-w-2xl"
        >
          <Field label={t("routes-enviar-piloto.field_name_label")} required>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t("routes-enviar-piloto.field_name_placeholder")}
              autoComplete="name"
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              className="input"
            />
          </Field>

          <Field label={t("routes-enviar-piloto.field_email_label")} required>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder={t("routes-enviar-piloto.field_email_placeholder")}
              inputMode="email"
              autoComplete="email"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              className="input"
            />
          </Field>

          <Field
            label={t("routes-enviar-piloto.field_problem_label")}
            hint={t("routes-enviar-piloto.field_problem_hint")}
            required
          >
            <textarea
              required
              rows={4}
              maxLength={1200}
              value={form.problem}
              onChange={(e) => setForm({ ...form, problem: e.target.value })}
              placeholder={t("routes-enviar-piloto.field_problem_placeholder")}
              enterKeyHint="next"
              className="input resize-y"
            />
            <Counter value={form.problem} target={50} />
          </Field>

          <Field
            label={t("routes-enviar-piloto.field_pilot_label")}
            hint={t("routes-enviar-piloto.field_pilot_hint")}
            required
          >
            <textarea
              required
              rows={5}
              maxLength={2400}
              value={form.proposed_pilot}
              onChange={(e) => setForm({ ...form, proposed_pilot: e.target.value })}
              placeholder={t("routes-enviar-piloto.field_pilot_placeholder")}
              enterKeyHint="next"
              className="input resize-y"
            />
            <Counter value={form.proposed_pilot} target={80} />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("routes-enviar-piloto.field_country_label")} required>
              <select
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                autoComplete="country"
                className="input"
              >
                {countries.map((c) => (
                  <option key={c.iso3} value={c.iso3}>{c.label}</option>
                ))}
              </select>
            </Field>

            <Field label={t("routes-enviar-piloto.field_parameter_label")} required>
              <select
                value={form.parameter}
                onChange={(e) =>
                  setForm({ ...form, parameter: e.target.value as PilotIntakeForm["parameter"] })
                }
                className="input"
              >
                {parameters.map((p) => (
                  <option key={p.slug} value={p.slug}>{p.name}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("routes-enviar-piloto.field_stage_label")} required>
              <select
                value={form.stage}
                onChange={(e) => setForm({ ...form, stage: e.target.value as PilotIntakeForm["stage"] })}
                className="input"
              >
                {INTAKE_STAGES.map((s) => (
                  <option key={s} value={s}>{t(`routes-enviar-piloto.stage_${s}`)}</option>
                ))}
              </select>
            </Field>

            <Field label={t("routes-enviar-piloto.field_ticket_label")} required>
              <select
                value={form.ticket}
                onChange={(e) => setForm({ ...form, ticket: e.target.value as PilotIntakeForm["ticket"] })}
                className="input"
              >
                {TICKET_BANDS.map((b) => (
                  <option key={b.id} value={b.id}>{formatBand(b.id)}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="sticky bottom-0 -mx-4 sm:mx-0 px-4 sm:px-0 py-3 bg-[var(--bg)]/95 backdrop-blur border-t border-[var(--hairline)] sm:static sm:bg-transparent sm:border-0 sm:py-0 safe-bottom flex items-center gap-3 flex-wrap">
            <button
              type="submit"
              disabled={sending}
              className="px-5 py-2.5 bg-[var(--accent)] text-[var(--bg)] font-mono text-sm tracking-[0.16em] uppercase hover:bg-[var(--accent-2)] transition-colors min-h-[44px] disabled:opacity-50"
            >
              {sending ? t("routes-enviar-piloto.submit_sending") : t("routes-enviar-piloto.submit_button")}
            </button>
            <a
              href={mailtoLink}
              className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-2)] hover:text-[var(--accent-2)] tap-target"
            >
              {t("routes-enviar-piloto.send_email_direct")}
            </a>
            <Link
              to="/enviar-piloto/cola"
              className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--accent)] tap-target"
            >
              {t("routes-enviar-piloto.link_view_queue")}
            </Link>
          </div>
        </form>
      </div>

      <style>{`
        .input {
          width: 100%;
          background: var(--paper);
          border: 1px solid var(--hairline);
          padding: 10px 12px;
          color: var(--ink);
          font-family: var(--font-sans);
          font-size: 16px;
          line-height: 1.4;
          outline: none;
          transition: border-color 0.15s;
        }
        .input:focus { border-color: var(--accent); }
        textarea.input { font-family: var(--font-sans); line-height: 1.5; }
      `}</style>
    </PageShell>
  );
}

type TFn = (k: string, params?: Record<string, string | number>) => string;

function buildMailtoFor(form: PilotIntakeForm, t: TFn, lang: Lang): string {
  const param = paramName(form.parameter, lang);
  const country = countryName(form.country, lang) || form.country;
  const stage = t(`routes-enviar-piloto.stage_${form.stage}`);
  const ticket = formatBand(form.ticket);
  const subject = t("routes-enviar-piloto.mailto_subject", { country, param, ticket });
  const body = [
    t("routes-enviar-piloto.mailto_name", { name: form.name }),
    t("routes-enviar-piloto.mailto_email", { email: form.email }),
    ``,
    t("routes-enviar-piloto.mailto_country", { country }),
    t("routes-enviar-piloto.mailto_parameter", { param }),
    t("routes-enviar-piloto.mailto_stage", { stage }),
    t("routes-enviar-piloto.mailto_ticket", { ticket }),
    ``,
    t("routes-enviar-piloto.mailto_problem_heading"),
    form.problem,
    ``,
    t("routes-enviar-piloto.mailto_pilot_heading"),
    form.proposed_pilot,
    ``,
    t("routes-enviar-piloto.mailto_signature"),
  ].join("\n");
  return `mailto:${INTAKE_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] block mb-1">
        {label}
        {required && <span className="text-[var(--accent)] ml-1">*</span>}
      </span>
      {hint && (
        <span className="block text-[10px] text-[var(--ink-3)] mb-1.5">{hint}</span>
      )}
      {children}
    </label>
  );
}

function Counter({ value, target }: { value: string; target: number }) {
  const t = useT();
  const n = wordCount(value);
  const reached = n >= target;
  return (
    <div className={`text-[11px] mt-1 font-mono ${reached ? "text-[var(--accent)]" : "text-[var(--ink-3)]"}`}>
      {n} / {target} {t("routes-enviar-piloto.counter_words")} {reached ? "✓" : ""}
    </div>
  );
}
