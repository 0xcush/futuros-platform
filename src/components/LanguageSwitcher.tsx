import { LANGS, useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { registerAnalytics, track } from "@/lib/analytics";

interface Props {
  className?: string;
  variant?: "default" | "compact" | "ghost";
}

export function LanguageSwitcher({ className = "", variant = "default" }: Props) {
  const { lang, setLang } = useLang();
  const t = useT();

  const onPick = (next: Lang) => {
    if (next === lang) return;
    track("language_switch", { from: lang, to: next });
    registerAnalytics({ lang: next });
    setLang(next);
  };

  // Per STYLE_GUIDE.md §3: language switcher inherits the same metrics as the
  // surrounding TopNav links — 10px mono, 0.18em tracking, gap-3, no box, no
  // separators. Active = accent text only.
  return (
    <div className={`inline-flex items-center gap-3 ${className}`} role="group" aria-label={t("nav.language")}>
      {LANGS.map((code) => {
        const active = code === lang;
        return (
          <button
            key={code}
            type="button"
            onClick={() => onPick(code)}
            aria-pressed={active}
            aria-label={t("nav.language_switch_to", { code: code.toUpperCase() })}
            className={`tap-bounce font-mono text-[10px] tracking-[0.18em] uppercase leading-none transition-colors focus:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-[var(--accent)] ${
              active
                ? "text-[var(--accent)]"
                : "text-[var(--ink-2)] hover:text-[var(--ink)]"
            }`}
          >
            {code}
          </button>
        );
      })}
    </div>
  );
}
