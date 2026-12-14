import { useState } from "react";
import { useT, useLang } from "@/i18n/I18nProvider";
import { track, identifyLead, hashedAnalyticsId } from "@/lib/analytics";
import { newId, pushQueue, type IntroRequest } from "@/lib/local-queue";

interface Props {
  /** Stable identifier of the decision-maker (e.g. persona id). */
  targetId: string;
  /** Display label for the target (used in the form heading). */
  targetLabel?: string;
  className?: string;
}

const QUEUE = "futuros_q_intros";
/** Public inbox — same address the other lead forms fall back to. */
const INTAKE_EMAIL = "hola@futuros.xyz";

function mailtoFor(
  form: { name: string; email: string; context: string },
  targetId: string,
  lang: string,
  t: (key: string, vars?: Record<string, string>) => string,
): string {
  const subject = t("forms.intro_request.mailto_subject", { target: targetId });
  const body = t("forms.intro_request.mailto_body", {
    name: form.name,
    email: form.email,
    target: targetId,
    lang,
    context: form.context,
  });
  return `mailto:${INTAKE_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function IntroRequestButton({ targetId, targetLabel, className = "" }: Props) {
  const t = useT();
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [fallbackMailto, setFallbackMailto] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", context: "" });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    const item: IntroRequest = {
      id: newId("i"),
      ts: new Date().toISOString(),
      target: targetId,
      name: form.name,
      email: form.email,
      context: form.context,
      lang,
    };
    pushQueue(QUEUE, item);
    // PostHog is no longer the delivery channel. The full lead (name, email,
    // note) goes to /api/intake — same system of record as /enviar-piloto —
    // and analytics only stitches a sha-256 pseudonym. Event props stay
    // PII-free (target + lang).
    void hashedAnalyticsId(form.email).then((id) => {
      if (id) identifyLead(id, { latest_intro_target: targetId, lang });
    });
    track("intro_request_submit", { target: targetId, lang });

    let deliveredToServer = false;
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "intro",
          name: form.name,
          email: form.email,
          target: targetId,
          context: form.context,
          lang,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; persisted?: boolean; notified?: boolean };
      deliveredToServer = !!data.ok && (!!data.persisted || !!data.notified);
    } catch {
      deliveredToServer = false;
    }
    setSending(false);
    setSubmitted(true);
    if (deliveredToServer) {
      setFallbackMailto(null);
      setTimeout(() => {
        setOpen(false);
        setSubmitted(false);
        setForm({ name: "", email: "", context: "" });
      }, 1800);
    } else {
      // Honest fallback: do not drop the lead. Offer a mailto draft, same as
      // /alertas and /enviar-piloto when the server cannot accept it.
      setFallbackMailto(mailtoFor(form, targetId, lang, t));
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          track("intro_request_open", { target: targetId });
          setOpen(true);
        }}
        className={`inline-flex items-center gap-1.5 border border-[var(--accent)] text-[var(--accent)] px-3 py-1.5 font-mono text-[11px] tracking-[0.16em] uppercase hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors ${className}`}
      >
        ✉ {t("forms.intro_request.title")}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="bg-[var(--paper)] border border-[var(--hairline)] max-w-md w-full p-6 relative">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-3 right-3 kicker hover:text-[var(--accent)]"
              aria-label={t("common.close")}
            >
              ×
            </button>
            <div className="kicker text-[var(--accent)] mb-1">{t("forms.intro_request.title")}</div>
            {targetLabel && <div className="text-sm text-[var(--ink-2)] mb-4">{targetLabel}</div>}
            <p className="text-[var(--ink-2)] text-sm mb-4">{t("forms.intro_request.lede")}</p>
            {submitted ? (
              <div data-ph-mask className="border border-[var(--accent)] bg-[var(--accent)]/10 p-4 text-sm text-[var(--ink)]">
                {fallbackMailto ? (
                  <>
                    <p>{t("forms.intro_request.fallback")}</p>
                    <a href={fallbackMailto} className="mt-2 inline-block text-[var(--accent)] hover:underline">
                      {t("common.mailto_fallback")}
                    </a>
                  </>
                ) : (
                  t("common.success")
                )}
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
                <input
                  type="text"
                  required
                  placeholder={t("common.name")}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="bg-[var(--bg)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none"
                />
                <input
                  type="email"
                  required
                  placeholder={t("common.email")}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="bg-[var(--bg)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none"
                />
                <textarea
                  required
                  minLength={4}
                  rows={4}
                  placeholder={t("forms.intro_request.field.context")}
                  value={form.context}
                  onChange={(e) => setForm({ ...form, context: e.target.value })}
                  className="bg-[var(--bg)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none resize-y"
                />
                <button
                  type="submit"
                  disabled={sending}
                  className="px-4 py-2 bg-[var(--accent)] text-[var(--bg)] font-mono text-[11px] tracking-[0.16em] uppercase hover:bg-[var(--accent-2)] transition-colors disabled:opacity-60"
                >
                  {t("common.submit")}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
