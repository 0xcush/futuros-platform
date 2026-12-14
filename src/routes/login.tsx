import { useEffect, useRef, useState } from "react";
import { Link, useRouter, useSearch } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { identifyLead, track } from "@/lib/analytics";
import { useAuthStore } from "@/auth/session-store";
import { signOut } from "@/auth/AuthProvider";
import { authClient } from "@/auth/client";
import { isGoogleOffered } from "@/auth/google-offered";
import {
  isNewUser,
  isValidEmail,
  isValidOtp,
  loginErrorKey,
  normalizeEmail,
  normalizeOtp,
  parseLoginSearch,
  rememberPendingLogin,
  sendLoginEmail,
  type LoginMethod,
} from "@/auth/login-flow";
import { safeNextPath } from "@server/auth/next-path";

/**
 * Route /login — the one sign-in / sign-up screen.
 *
 * email → code (6 digits) with a magic link in the same email; "Continue with
 * Google" on hosts where the redirect URI is registered. No passwords, no
 * persona chooser. After success the store is reloaded and the router moves
 * to the validated `next` (default /atlas). The edge wall already enforces
 * access; this page only mints the session.
 */

type Step = "email" | "code" | "link";

type MinimalUser = { id: string; createdAt?: string | Date } | null | undefined;

const INPUT =
  "w-full min-h-[44px] px-3 py-2 border border-[var(--hairline)] bg-[var(--bg)] text-[16px] text-[var(--ink)] outline-none focus:border-[var(--accent)]";
const LABEL = "kicker block text-[11px] uppercase tracking-[0.18em] text-[var(--ink-3)] mb-1.5";
const PRIMARY =
  "w-full min-h-[44px] mt-4 bg-[var(--accent)] text-white border border-[var(--accent)] font-mono text-[11px] uppercase tracking-[0.18em] disabled:cursor-not-allowed";
const SECONDARY =
  "min-h-[44px] px-3 border border-[var(--hairline)] text-[var(--ink-2)] kicker text-[11px] uppercase tracking-[0.18em] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50";

export function LoginPage() {
  const t = useT();
  const { lang } = useLang();
  const router = useRouter();
  const search = parseLoginSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const next = safeNextPath(search.next);
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);

  const [step, setStep] = useState<Step>(search.token ? "link" : "email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(search.error === "google" ? "routes-login.err_google" : null);
  const verifiedToken = useRef<string | null>(null);
  const googleOffered = typeof window !== "undefined" && isGoogleOffered(window.location.hostname);

  async function finish(method: LoginMethod, u: MinimalUser) {
    const createdAt = u?.createdAt instanceof Date ? u.createdAt.toISOString() : (u?.createdAt ?? "");
    const fresh = isNewUser(createdAt, Date.now());
    track("auth_login", { method, new_user: fresh });
    if (fresh) track("auth_signup", { method });
    if (u?.id) identifyLead(u.id, { auth_method: method, locale: lang });
    await useAuthStore.getState().load();
    router.history.replace(next);
  }

  // Magic link: /login?token=… (one attempt per token; a re-render must not re-verify).
  useEffect(() => {
    const token = search.token;
    if (!token || verifiedToken.current === token) return;
    verifiedToken.current = token;
    setBusy(true);
    void authClient.magicLink
      .verify({ query: { token } })
      .then(async ({ data, error }) => {
        if (error || !data) {
          setErrorKey(loginErrorKey(error?.code ?? "INVALID_TOKEN"));
          setStep("email");
          return;
        }
        await finish("magic_link", data.user as MinimalUser);
      })
      .finally(() => setBusy(false));
  }, [search.token]);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    const norm = normalizeEmail(email);
    if (!isValidEmail(norm)) {
      setErrorKey("routes-login.err_email");
      return;
    }
    setBusy(true);
    setErrorKey(null);
    // Call /sign-in/magic-link FIRST, then OTP send (one email, both paths).
    const result = await sendLoginEmail({
      email: norm,
      callbackURL: next,
      lang,
      sendMagicLink: (args) => authClient.signIn.magicLink(args),
      sendOtp: (args) => authClient.emailOtp.sendVerificationOtp(args),
    });
    setBusy(false);
    if (!result.ok) {
      setErrorKey(loginErrorKey(result.code ?? "SEND_FAILED"));
      return;
    }
    setEmail(norm);
    setCode("");
    setStep("code");
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    const otp = normalizeOtp(code);
    if (!isValidOtp(otp)) {
      setErrorKey("routes-login.err_code");
      return;
    }
    setBusy(true);
    setErrorKey(null);
    const { data, error } = await authClient.signIn.emailOtp({ email, otp });
    setBusy(false);
    if (error || !data) {
      setErrorKey(loginErrorKey(error?.code ?? "INVALID_OTP"));
      return;
    }
    await finish("otp", data.user as MinimalUser);
  }

  async function google() {
    setBusy(true);
    setErrorKey(null);
    try {
      rememberPendingLogin(window.sessionStorage, "google");
    } catch {
      /* private mode: the login still works, only the analytics note is lost */
    }
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: next,
      errorCallbackURL: "/login?error=google",
    });
    if (error) {
      setBusy(false);
      setErrorKey("routes-login.err_google");
    }
    // On success the browser has already navigated to Google.
  }

  const showSignedIn = status === "authed" && !!user && step === "email" && !search.token;

  return (
    <main className="min-h-[100svh] bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-[400px] border border-[var(--hairline)] bg-[var(--bg)] p-6 md:p-7">
        <div className="kicker text-[11px] uppercase tracking-[0.18em] text-[var(--ink-3)]">{t("routes-login.crumb")}</div>
        <h1 className="text-[22px] font-medium tracking-tight mt-2 mb-1">{t("routes-login.title")}</h1>

        {showSignedIn ? (
          <div data-ph-mask className="mt-4">
            <p className="text-[14px] text-[var(--ink-2)]">{t("routes-login.signed_in_as", { email: user.email })}</p>
            <button type="button" className={PRIMARY} onClick={() => router.history.replace(next)}>
              {t("routes-login.continue")}
            </button>
            <button type="button" className={`${SECONDARY} w-full mt-2`} onClick={() => void signOut()}>
              {t("routes-login.sign_out")}
            </button>
          </div>
        ) : null}

        {step === "link" ? (
          <p className="mt-4 text-[14px] text-[var(--ink-2)]" aria-live="polite">
            {t("routes-login.link_verifying")}
          </p>
        ) : null}

        {step === "email" && !showSignedIn ? (
          <>
            <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">{t("routes-login.lede")}</p>
            <form onSubmit={sendCode} className="mt-5">
              <label htmlFor="login-email" className={LABEL}>
                {t("routes-login.email_label")}
              </label>
              <input
                id="login-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="send"
                autoFocus
                required
                placeholder={t("routes-login.email_placeholder")}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorKey) setErrorKey(null);
                }}
                disabled={busy}
                className={INPUT}
              />
              <button type="submit" disabled={busy || email.trim().length === 0} className={PRIMARY}>
                {busy ? t("routes-login.sending") : t("routes-login.send")}
              </button>
            </form>
            {googleOffered ? (
              <>
                <div className="my-4 flex items-center gap-3 text-[11px] text-[var(--ink-3)] uppercase tracking-[0.18em]">
                  <span className="h-px flex-1 bg-[var(--hairline)]" />
                  {t("routes-login.or")}
                  <span className="h-px flex-1 bg-[var(--hairline)]" />
                </div>
                <button type="button" onClick={() => void google()} disabled={busy} className={`${SECONDARY} w-full`}>
                  {t("routes-login.google")}
                </button>
              </>
            ) : null}
          </>
        ) : null}

        {step === "code" ? (
          <form onSubmit={verifyCode} className="mt-4" data-ph-mask>
            <h2 className="text-[16px] font-medium">{t("routes-login.code_title")}</h2>
            <p className="text-[14px] text-[var(--ink-2)] leading-relaxed mt-1">{t("routes-login.code_lede", { email })}</p>
            <label htmlFor="login-code" className={`${LABEL} mt-4`}>
              {t("routes-login.code_label")}
            </label>
            <input
              id="login-code"
              type="text"
              inputMode="numeric"
              pattern="[0-9 \-]*"
              autoComplete="one-time-code"
              enterKeyHint="go"
              autoFocus
              required
              maxLength={12}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                if (errorKey) setErrorKey(null);
              }}
              disabled={busy}
              className={`${INPUT} tracking-[0.3em] text-center`}
            />
            <button type="submit" disabled={busy || normalizeOtp(code).length !== 6} className={PRIMARY}>
              {busy ? t("routes-login.verifying") : t("routes-login.verify")}
            </button>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={SECONDARY} disabled={busy} onClick={(e) => void sendCode(e)}>
                {t("routes-login.resend")}
              </button>
              <button
                type="button"
                className={SECONDARY}
                disabled={busy}
                onClick={() => {
                  setStep("email");
                  setCode("");
                  setErrorKey(null);
                }}
              >
                {t("routes-login.change_email")}
              </button>
            </div>
          </form>
        ) : null}

        {errorKey ? (
          <p role="alert" className="mt-3 text-[13px] leading-snug text-[var(--bad,#b3251f)]">
            {t(errorKey)}
          </p>
        ) : null}

        <p className="mt-6 text-[12px] text-[var(--ink-3)] leading-relaxed">{t("routes-login.why_account")}</p>
        <p className="mt-3 text-[12px] text-[var(--ink-3)] leading-relaxed">
          {t("routes-login.legal")}{" "}
          <Link to="/terminos" className="underline underline-offset-2">
            {t("routes-login.terms")}
          </Link>
          {" · "}
          <Link to="/privacidad" className="underline underline-offset-2">
            {t("routes-login.privacy")}
          </Link>
        </p>
      </div>
    </main>
  );
}
