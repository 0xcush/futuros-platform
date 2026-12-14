import { useLang, useT } from "@/i18n/I18nProvider";

/**
 * Banner for surfaces whose *content* is authored in one language even though the
 * surrounding chrome is translated (case studies, persona profiles).
 *
 * Without it, an English or Portuguese reader can't tell an untranslated corpus from a
 * broken translation. Saying so is cheap and honest; it is not a substitute for
 * translating the corpus, and it renders only when the reader is not on the source
 * language.
 *
 * `when` overrides that default test for corpora that are not uniformly Spanish:
 * the country-profile news list is per-item multilingual, so an ES reader looking
 * at Brazilian headlines needs the notice just as much as an EN one. Callers that
 * pass it own the whole decision; callers that omit it keep the ES-corpus rule.
 *
 * `className` overrides the page-level spacing/typography for denser hosts (the
 * country-profile news list runs it at 11px with tighter margins). It replaces
 * only the layout classes; the route-level callers keep the default.
 */
export function SourceLanguageNotice({
  noticeKey,
  when,
  className = "mb-6 px-4 py-2.5 text-xs",
}: {
  noticeKey: string;
  when?: boolean;
  className?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  if (!(when ?? lang !== "es")) return null;
  return (
    <div
      className={`border-l-2 border-[var(--hairline)] bg-[var(--paper-2)] text-[var(--ink-2)] leading-relaxed ${className}`}
    >
      {t(noticeKey)}
    </div>
  );
}
