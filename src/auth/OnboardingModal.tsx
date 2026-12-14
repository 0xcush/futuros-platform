import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useFocusTrap } from "@/components/ui/useFocusTrap";
import { track } from "@/lib/analytics";
import { useAuthStore, type Locale } from "./session-store";
import { markOnboardingDone, shouldShowOnboarding } from "./onboarding";

/**
 * One-step onboarding on first login: display name (prefilled from
 * Google when present), locale, and a plain note on what is stored and how to
 * delete it. Skippable; Escape = skip. No persona chooser (standing rule).
 * Writes name + locale through Better Auth's update-user endpoint via $fetch
 * (the typed updateUser() does not know the `locale` additional field without
 * importing server types into the SPA). Locale write errors are surfaced
 * (Decision 3), not swallowed.
 */

const LOCALES: Locale[] = ["es", "en", "pt"];

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const INPUT =
  "w-full min-h-[44px] px-3 py-2 border border-[var(--hairline)] bg-[var(--bg)] text-[16px] text-[var(--ink)] outline-none focus:border-[var(--accent)]";
const LABEL = "kicker block text-[11px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-1.5";

export function OnboardingModal() {
  const t = useT();
  const { lang, setLang } = useLang();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [locale, setLocale] = useState<Locale>(lang);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (status !== "authed" || !user) return;
    if (!shouldShowOnboarding(user, safeLocalStorage(), Date.now())) return;
    setName(user.name ?? "");
    setLocale(user.locale ?? lang);
    setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, user?.id]);

  function close(action: "save" | "skip") {
    if (user) markOnboardingDone(user.id, safeLocalStorage());
    track("auth_onboarding", { action });
    setOpen(false);
    setErrorKey(null);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close("skip");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    setErrorKey(null);
    try {
      const { authClient } = await import("./client");
      const res = await authClient.$fetch("/update-user", {
        method: "POST",
        body: { name: name.trim().slice(0, 80), locale },
      });
      if (res.error) {
        setErrorKey("routes-cuenta-onboarding.err_save");
        setBusy(false);
        return;
      }
    } catch {
      setErrorKey("routes-cuenta-onboarding.err_save");
      setBusy(false);
      return;
    }
    if (locale !== lang) setLang(locale);
    await useAuthStore.getState().load();
    setBusy(false);
    close("save");
  }

  if (!open || !user || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={() => close("skip")}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        className="w-full sm:max-w-[440px] max-h-[90svh] overflow-y-auto bg-[var(--bg)] text-[var(--ink)] border border-[var(--hairline)] p-5 sm:p-6 pb-safe-nav"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="onboarding-title" className="text-[20px] font-medium tracking-tight">
          {t("routes-cuenta-onboarding.title")}
        </h2>
        <p className="text-[14px] text-[var(--ink-2)] mt-1">{t("routes-cuenta-onboarding.lede")}</p>
        <form onSubmit={save} className="mt-5 grid gap-4">
          <label className="block">
            <span className={LABEL}>{t("routes-cuenta-onboarding.name_label")}</span>
            <input
              type="text"
              autoComplete="nickname"
              maxLength={80}
              placeholder={t("routes-cuenta-onboarding.name_placeholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
              className={INPUT}
            />
          </label>
          <fieldset className="block">
            <legend className={LABEL}>{t("routes-cuenta-onboarding.locale_label")}</legend>
            <div className="grid grid-cols-3 gap-2">
              {LOCALES.map((l) => (
                <label
                  key={l}
                  className={`min-h-[44px] flex items-center justify-center border cursor-pointer text-[14px] ${
                    locale === l ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--hairline)] text-[var(--ink-2)]"
                  }`}
                >
                  <input type="radio" name="onboarding-locale" value={l} checked={locale === l} onChange={() => setLocale(l)} className="sr-only" />
                  {l === "es" ? t("routes-cuenta-onboarding.locale_es") : l === "en" ? t("routes-cuenta-onboarding.locale_en") : t("routes-cuenta-onboarding.locale_pt")}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-[12px] text-[var(--ink-3)] leading-relaxed">
            {t("routes-cuenta-onboarding.storage_note")}{" "}
            <Link to="/privacidad" className="underline underline-offset-2" onClick={() => close("skip")}>
              {t("routes-cuenta-onboarding.privacy_link")}
            </Link>
          </p>
          {errorKey ? (
            <p role="alert" className="text-[13px] leading-snug text-[var(--bad,#b3251f)]">
              {t(errorKey)}
            </p>
          ) : null}
          <div className="flex gap-2 mt-1">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 min-h-[44px] bg-[var(--accent)] text-white border border-[var(--accent)] font-mono text-[11px] uppercase tracking-[0.18em] disabled:cursor-not-allowed"
            >
              {busy ? t("routes-cuenta-onboarding.saving") : t("routes-cuenta-onboarding.save")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => close("skip")}
              className="min-h-[44px] px-4 border border-[var(--hairline)] text-[var(--ink-2)] kicker text-[11px] uppercase tracking-[0.18em]"
            >
              {t("routes-cuenta-onboarding.skip")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
