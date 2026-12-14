import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { countryName, paramName } from "@/lib/localize-geo";
import { track, identifyLead, hashedAnalyticsId } from "@/lib/analytics";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/Toast";

/**
 * /alertas — self-serve interest list for the weekly "what changed" data digest
 * (improvement #5, engagement). No self-ID wall: anyone can opt in with an email
 * and an optional country/pillar interest. POSTs to /api/alerts-subscribe, which
 * emails a confirmation + notifies the Futuros inbox via Mailgun. Honest about
 * scope — automatic weekly EMAIL delivery does not exist yet (the Monday cron only
 * fans out to webhooks), so all copy frames the email digest as "en preparación",
 * links the working alternative (the JSON digest at GET /api/alerts-digest), and
 * if Mailgun isn't configured the form falls back to a mailto so a subscription
 * is never silently dropped.
 */

const ALERTS_EMAIL = "hola@futuros.xyz";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

type TFn = (k: string, params?: Record<string, string | number>) => string;

function mailtoFor(email: string, country: string, parameter: string, lang: Lang, t: TFn): string {
  const c = country || t("routes-alertas.mailto_all_region");
  const p = parameter || t("routes-alertas.mailto_all_topics");
  const subject = t("routes-alertas.mailto_subject", { p, c });
  const body = t("routes-alertas.mailto_body", {
    email,
    country: country || t("routes-alertas.mailto_all_paren"),
    parameter: parameter || t("routes-alertas.mailto_all_paren"),
    lang,
  });
  return `mailto:${ALERTS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function AlertasPage() {
  const { lang } = useLang();
  const t = useT();
  const [email, setEmail] = useState("");
  const [country, setCountry] = useState("");
  const [parameter, setParameter] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "mailto">("idle");

  // COUNTRIES_ALPHA is pre-sorted on the Spanish `name`, which leaves the EN/PT
  // menus out of order once the labels are localized. Re-sort on the resolved
  // name; in Spanish this reproduces the existing order exactly.
  const countriesAlpha = useMemo(
    () =>
      [...COUNTRIES_ALPHA].sort((a, b) =>
        countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang),
      ),
    [lang],
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) {
      haptic.warn();
      toast(t("routes-alertas.invalid_email"), { tone: "warn" });
      return;
    }
    setStatus("sending");
    track("alert_subscribe", { country: country || "all", parameter: parameter || "all", lang });
    // Privacy: the subscription (incl. the raw email) is delivered server-side by the
    // POST /api/alerts-subscribe below — that is the system of record. PostHog only
    // stitches this to a stable pseudonym for funnel analytics: identify by a
    // client-side sha-256 of the email with NO PII in the person properties (matches
    // /contribuir); if hashing is unavailable, skip identify.
    void hashedAnalyticsId(email.trim()).then((id) => {
      if (id) identifyLead(id, { alert_country: country || "all", alert_parameter: parameter || "all", lang });
    });
    try {
      const res = await fetch("/api/alerts-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), country, parameter, lang }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; reason?: string };
      if (data.ok) {
        haptic.success();
        setStatus("ok");
      } else {
        // Not configured or send failed → offer the mailto fallback, never drop it.
        setStatus("mailto");
      }
    } catch {
      setStatus("mailto");
    }
  };

  if (status === "ok") {
    return (
      <PageShell crumb={t("routes-alertas.crumb")} title={t("routes-alertas.title")} width="narrow">
        <div data-ph-mask className="border border-[var(--color-accent)] bg-[var(--color-accent)]/10 p-6 rounded-lg max-w-xl">
          <div className="kicker text-[11px] text-[var(--color-accent)] mb-1 uppercase tracking-wider">✓ {t("routes-alertas.ok_title")}</div>
          <p className="opacity-85">{t("routes-alertas.ok_body")}</p>
          <p className="text-sm opacity-60 mt-3">{t("routes-alertas.trust")}</p>
          <Link to="/confianza" className="text-[var(--color-accent)] hover:underline text-sm mt-3 inline-block">{t("routes-alertas.health")} ↗</Link>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell crumb={t("routes-alertas.crumb")} title={t("routes-alertas.title")} width="narrow">
      <p className="text-base opacity-80 max-w-[640px] mb-6">{t("routes-alertas.intro")}</p>

      <form onSubmit={submit} className="grid gap-5 max-w-xl">
        <label className="block">
          <span className="kicker text-[11px] uppercase tracking-wider opacity-60 block mb-1">{t("routes-alertas.email")} *</span>
          <input
            type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder={t("routes-alertas.email_placeholder")} inputMode="email" autoComplete="email" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            className="w-full bg-[var(--paper)] border border-[var(--hairline)] rounded px-3 py-2.5 text-base outline-none focus:border-[var(--color-accent)]"
          />
        </label>

        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="kicker text-[11px] uppercase tracking-wider opacity-60 block mb-1">{t("routes-alertas.country")}</span>
            <select value={country} onChange={(e) => setCountry(e.target.value)}
              className="w-full bg-[var(--paper)] border border-[var(--hairline)] rounded px-2 py-2.5 text-sm">
              <option value="">{t("routes-alertas.all_countries")}</option>
              {countriesAlpha.map((c) => <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="kicker text-[11px] uppercase tracking-wider opacity-60 block mb-1">{t("routes-alertas.parameter")}</span>
            <select value={parameter} onChange={(e) => setParameter(e.target.value)}
              className="w-full bg-[var(--paper)] border border-[var(--hairline)] rounded px-2 py-2.5 text-sm">
              <option value="">{t("routes-alertas.all_params")}</option>
              {PARAMETERS.map((p) => (
                <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          <button type="submit" disabled={status === "sending"}
            className="px-5 py-2.5 bg-[var(--color-accent)] text-[var(--bg)] font-mono text-sm tracking-[0.16em] uppercase hover:opacity-90 transition-opacity disabled:opacity-50 rounded">
            {status === "sending" ? t("routes-alertas.sending") : t("routes-alertas.subscribe")}
          </button>
          <a href={mailtoFor(email, country, parameter, lang, t)} className="text-[11px] font-mono uppercase tracking-wider opacity-60 hover:text-[var(--color-accent)]">{t("routes-alertas.mail_link")}</a>
        </div>
      </form>

      {status === "mailto" && (
        <div className="border border-[var(--hairline)] rounded-lg p-4 mt-5 max-w-xl bg-[var(--paper-2)]">
          <div className="kicker text-[11px] uppercase tracking-wider opacity-60 mb-1">{t("routes-alertas.mail_fallback_title")}</div>
          <p className="text-sm opacity-80 mb-2">{t("routes-alertas.mail_fallback")}</p>
          <a href={mailtoFor(email, country, parameter, lang, t)} className="text-[var(--color-accent)] hover:underline text-sm font-medium">{t("routes-alertas.mail_link")}</a>
        </div>
      )}

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[640px]">
        {t("routes-alertas.note")} <Link to="/confianza" className="text-[var(--color-accent)] hover:underline">{t("routes-alertas.health")}</Link>.
      </p>
      <p className="kicker text-[10px] opacity-45 mt-2 max-w-[640px]">
        <a href="/api/alerts-digest" target="_blank" rel="noreferrer" className="text-[var(--color-accent)] hover:underline">
          {t("routes-alertas.preview_link")}
        </a>
      </p>
    </PageShell>
  );
}
