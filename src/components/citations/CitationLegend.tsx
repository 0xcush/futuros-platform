import { useT } from "@/i18n/I18nProvider";

/**
 * <CitationLegend/> — the visible key for the provenance colour code.
 *
 * The platform distinguishes two kinds of evidence and must never let a reader
 * confuse them:
 *
 *   BLUE, solid underline  — the figure comes from the Futuros corpus and
 *                            deep-links to its specific source record.
 *   GOLD, dashed underline — the figure came from outside the corpus (a live
 *                            web lookup); it is not verified against a source
 *                            record.
 *
 * Colour is doubled by the underline style so the distinction survives
 * colour-blindness, greyscale printing and a low-contrast projector — the three
 * conditions under which this platform is actually read in a room.
 *
 * Presentational and self-contained: mount it on any surface that shows both
 * kinds to a reader who has not seen the code before. Styling lives in
 * `.cite-legend` in `src/styles/global.css`.
 */
export function CitationLegend({ className }: { className?: string }) {
  const t = useT();
  return (
    <div
      className={`cite-legend ${className ?? ""}`.trim()}
      role="note"
      aria-label={t("components-citations-CiteRef.legend_aria")}
    >
      <span className="cite-legend__item">
        <span aria-hidden className="cite-legend__swatch" />
        <span className="cite-legend__label">
          {t("components-citations-CiteRef.legend_corpus")}
        </span>
      </span>
      <span className="cite-legend__item">
        <span aria-hidden className="cite-legend__swatch cite-legend__swatch--external" />
        <span className="cite-legend__label cite-legend__label--external">
          {t("components-citations-CiteRef.legend_external")}
        </span>
      </span>
    </div>
  );
}
