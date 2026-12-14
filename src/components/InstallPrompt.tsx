import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useRouterState } from "@tanstack/react-router";
import { usePreference } from "@/auth/usePreference";
import { useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { isDeckPath } from "@/lib/deck-path";
import { isInvestigacionLandingPath } from "@/lib/instituto-path";

/**
 * InstallPrompt — add-to-home-screen affordance for the PWA.
 *
 * Two paths, because installability is not uniform across platforms:
 *  • Chromium (Android/desktop): capture the `beforeinstallprompt` event and
 *    drive the native install dialog from our own button.
 *  • iOS Safari/WebKit: there is NO `beforeinstallprompt` and no programmatic
 *    install — we show a one-line hint pointing at Share → "Add to Home Screen".
 *
 * Never shown when already installed (display-mode: standalone). Dismissals are
 * remembered for 30 days on the account (user_preference `pwa_install_dismissed`)
 * so we don't nag. Hidden inside /embed iframes.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_WINDOW_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS Safari exposes this non-standard flag.
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const iOSDevice = /iphone|ipad|ipod/i.test(ua);
  // iPadOS 13+ reports as Mac; detect via touch points.
  const iPadOS = /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
  return (iOSDevice || iPadOS) && isSafari;
}

export function InstallPrompt() {
  const t = useT();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [dismissedAt, setDismissedAt, { isLoaded }] = usePreference<number>("pwa_install_dismissed", 0);
  // Until the preference has loaded, behave as dismissed so nothing flashes.
  const recentlyDismissed = !isLoaded || Date.now() - dismissedAt < DISMISS_WINDOW_MS;
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [visible, setVisible] = useState(false);

  // Chromium install event. The listener is registered unconditionally and the
  // event kept: `beforeinstallprompt` fires once, usually before the account
  // preference has loaded, so gating registration on `recentlyDismissed` would
  // lose it. Whether to SHOW it is decided below.
  useEffect(() => {
    if (isStandalone()) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      setDeferred(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // iOS has no install event — surface the manual hint after a short delay so
  // it doesn't compete with first paint.
  useEffect(() => {
    if (isStandalone() || recentlyDismissed || !isIos()) return;
    const id = window.setTimeout(() => {
      setIosHint(true);
      setVisible(true);
    }, 3500);
    return () => window.clearTimeout(id);
  }, [recentlyDismissed]);

  if (path.startsWith("/embed") || isDeckPath(path) || isInvestigacionLandingPath(path)) return null;

  const dismiss = () => {
    haptic.tick();
    setVisible(false);
    setDismissedAt(Date.now());
  };

  const install = async () => {
    if (!deferred) return;
    haptic.bump();
    try {
      await deferred.prompt();
      await deferred.userChoice;
    } catch {
      /* ignore */
    }
    setVisible(false);
    setDeferred(null);
    setDismissedAt(Date.now());
  };

  const showChrome = visible && !!deferred;
  const showIos = visible && iosHint && !deferred;
  const open = !recentlyDismissed && (showChrome || showIos);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          // transform+opacity only, ease-out — compositor-friendly, native feel.
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.28, ease: [0, 0, 0.2, 1] }}
          role="dialog"
          aria-label={
            showIos
              ? t("components-InstallPrompt.title_ios")
              : t("components-InstallPrompt.title_chrome")
          }
          className="fixed z-[45] left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md
                     bottom-[calc(3.5rem+env(safe-area-inset-bottom))]
                     md:bottom-4
                     rounded-xl border border-[var(--hairline)] bg-[var(--bg-2)]
                     shadow-[0_8px_30px_rgba(0,0,0,0.35)] px-3.5 py-3"
        >
          <div className="flex items-center gap-3">
            <div className="shrink-0 size-9 rounded-lg border border-[var(--hairline)] grid place-items-center font-mono text-[var(--accent)] text-sm">
              ◌
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[var(--ink)] leading-tight">
                {showIos
                  ? t("components-InstallPrompt.title_ios")
                  : t("components-InstallPrompt.title_chrome")}
              </p>
              <p className="text-[11px] text-[var(--ink-2)] leading-snug mt-0.5">
                {showIos
                  ? t("components-InstallPrompt.body_ios")
                  : t("components-InstallPrompt.body_chrome")}
              </p>
            </div>
            {showChrome && (
              <button
                type="button"
                onClick={install}
                className="tap-target tap-bounce shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-medium
                           bg-[var(--accent)] text-[var(--bg)]"
              >
                {t("components-InstallPrompt.install")}
              </button>
            )}
            <button
              type="button"
              onClick={dismiss}
              aria-label={t("components-InstallPrompt.dismiss")}
              className="tap-target tap-bounce shrink-0 size-8 grid place-items-center
                         text-[var(--ink-2)] text-lg leading-none"
            >
              ×
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
