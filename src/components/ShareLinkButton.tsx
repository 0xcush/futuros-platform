import { useCallback, useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/Toast";

interface Props {
  /** "icon" = compact glyph in TopNav; "default" = labelled button. */
  variant?: "icon" | "default";
  className?: string;
}

/**
 * Share the current URL. Tries the native Web Share API first (iOS / Android
 * give the system share sheet — AirDrop, Messages, Slack, …). Falls back to
 * clipboard when the API is unavailable or the user cancels mid-flow.
 */
export function ShareLinkButton({ variant = "default", className = "" }: Props) {
  const t = useT();
  const { lang } = useLang();
  const [copied, setCopied] = useState(false);

  const onClick = useCallback(async () => {
    if (typeof window === "undefined") return;
    // The sender's language lives in their localStorage, so a bare href opens in Spanish
    // for the recipient. Pin it explicitly — the recipient should read what the sender saw.
    const shared = new URL(window.location.href);
    shared.searchParams.set("lang", lang);
    const url = shared.toString();
    const title = document.title || "Futuros";

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ url, title });
        haptic.success();
        return;
      } catch {
        // User cancelled (AbortError) or platform refused — fall through to clipboard.
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      haptic.tick();
      toast(t("common.copied"), { tone: "success" });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy this link:", url);
    }
  }, [t, lang]);

  const label = copied ? `✓ ${t("common.copied")}` : t("common.share");

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        className={`tap-bounce font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors ${className}`}
      >
        {copied ? "✓" : "↗"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`tap-bounce font-mono text-[10px] tracking-[0.18em] uppercase border border-[var(--hairline)] px-2 py-1 text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors ${className}`}
    >
      {label}
    </button>
  );
}
