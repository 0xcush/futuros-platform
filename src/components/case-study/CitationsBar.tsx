import type { Citation } from "@/types/parameter";
import { CiteRef } from "@/components/citations/CiteRef";
import { useT } from "@/i18n/I18nProvider";

export function CitationsBar({ citations }: { citations: Citation[] }) {
  const t = useT();
  if (!citations.length) return null;
  return (
    <footer className="border-t border-[var(--hairline)] bg-[var(--paper-2)] mt-8 px-5 py-4">
      <div className="kicker text-[var(--ink-3)] mb-2">
        {t("components-case-study.sources", { count: citations.length })}
      </div>
      <ol className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-[var(--ink-2)]">
        {citations.map((c) => (
          <li key={c.id} className="flex items-baseline gap-2 leading-snug">
            <span className="min-w-0">
              <CiteRef id={c.id} year={c.year}>
                <span className="text-[var(--ink)]">{c.source}</span>
                {c.year ? ` · ${c.year}` : ""} · {c.title}
              </CiteRef>
              {c.url && (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent)] hover:underline ml-1"
                  aria-label={t("components-case-study.open_source_aria", { source: c.source })}
                >
                  ↗
                </a>
              )}
            </span>
          </li>
        ))}
      </ol>
    </footer>
  );
}
