import { useLang, useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import type { GradingCount, SatelliteAoi, SatelliteProduct } from "./satellite-data";
import { useRealColombiaCitations, useSatelliteDamage } from "./useSatelliteDamage";
import { STATUS_COLOR, STATUS_LABEL_KEYS, countLabel, formatCount, formatDay } from "./satellite-labels";

/**
 * «Evaluación satelital» — the EMSR916 activation surface, rendered.
 *
 * This is the only damage evidence on the page that does not come from the
 * government: the EU's Rapid Mapping service grading building damage from
 * orbit, AOI by AOI. The panel shows exactly what the service has published —
 * which areas were tasked, which products have delivered, and the counts CEMS
 * itself attaches to each grading product — and nothing more. Pending products
 * are shown as pending: five of eight AOI products were still undelivered at
 * bake time, and that gap *is* the current state of the assessment.
 *
 * Two obligations shape the rendering. Every figure wears `<Traced/>` with the
 * Copernicus citation, like every other real number on the platform. And the
 * `© Unión Europea` attribution line is rendered verbatim because the CEMS
 * licence requires it on any reproduction of the data — it is a legal
 * condition, not a courtesy credit.
 */
export function SatellitePanel() {
  const t = useT();
  const { lang } = useLang();
  useRealColombiaCitations();

  const q = useSatelliteDamage();

  if (q.isLoading) {
    return (
      <section>
        <h2 className="kicker">{t("colombia-p.kicker")}</h2>
        <p className="mt-2 text-xs text-[var(--ink-3)]">{t("colombia-p.loading")}</p>
      </section>
    );
  }
  if (q.isError || !q.data) {
    return (
      <section>
        <h2 className="kicker">{t("colombia-p.kicker")}</h2>
        <p className="mt-2 text-xs text-[var(--bad)]">{t("colombia-p.error")}</p>
      </section>
    );
  }

  const file = q.data;
  const act = file.activation;
  const { gdacs, unosat } = file.related;

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="kicker">{t("colombia-p.kicker")}</h2>
        {act && (
          <a
            href={act.activation_url}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-[10px] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
          >
            {act.code} ↗
          </a>
        )}
      </div>

      <p className="mt-2 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
        {t("colombia-p.intro")}
      </p>

      {act ? (
        <>
          {/* Activation meta strip */}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-[var(--ink-3)]">
            <span>
              {t("colombia-p.meta.activated")}{" "}
              <span className="text-[var(--ink-2)]">{formatDay(act.activated_at, lang)} · 2026</span>
            </span>
            <span>
              {t("colombia-p.meta.authority")} <span className="text-[var(--ink-2)]">{act.authority}</span>
            </span>
            {gdacs && (
              <a href={gdacs.url} target="_blank" rel="noreferrer" className="hover:text-[var(--ink)] transition-colors">
                GDACS{" "}
                <span style={{ color: gdacs.alert_level === "Red" ? "var(--bad)" : "var(--warn)" }}>
                  {t("colombia-p.meta.alert")} {gdacs.alert_level}
                </span>{" "}
                ↗
              </a>
            )}
            {act.charter_url && (
              <a href={act.charter_url} target="_blank" rel="noreferrer" className="hover:text-[var(--ink)] transition-colors">
                {t("colombia-p.meta.charter")} {act.charter_number} ↗
              </a>
            )}
            {act.situational_report_url && (
              <a
                href={act.situational_report_url}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[var(--ink)] transition-colors"
              >
                {t("colombia-p.meta.sitrep")} ↗
              </a>
            )}
            {unosat && (
              <a href={unosat.url} target="_blank" rel="noreferrer" className="hover:text-[var(--ink)] transition-colors">
                {t("colombia-p.meta.unosat")} ↗
              </a>
            )}
          </div>

          {/* AOI cards */}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {file.aois.map((aoi) => (
              <AoiCard key={aoi.aoi_number} aoi={aoi} />
            ))}
          </div>
        </>
      ) : (
        /* Empty-but-real: the activation could not be baked; say why, verbatim. */
        <div className="mt-3 border border-[var(--hairline)] rounded-[2px] px-2.5 py-2">
          <div className="kicker">{t("colombia-p.empty_kicker")}</div>
          <p className="mt-1 text-xs text-[var(--ink-2)] leading-relaxed">{file.ingest.note}</p>
        </div>
      )}

      {/* Method note + mandatory attribution */}
      <p className="mt-3 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
        {t("colombia-p.method")}
      </p>
      <p className="mt-1.5 font-mono text-[10px] text-[var(--ink-3)]">
        {file.attribution} · {t("colombia-p.retrieved")} {formatDay(file.ingest.retrieved_at, lang)} 2026
      </p>
    </section>
  );
}

function AoiCard({ aoi }: { aoi: SatelliteAoi }) {
  return (
    <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[13px] text-[var(--ink)] truncate">{aoi.aoi}</span>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
          AOI{String(aoi.aoi_number).padStart(2, "0")}
        </span>
      </div>

      <div className="mt-2 flex flex-col gap-1.5">
        {aoi.products.map((p) => (
          <ProductRow key={p.id} product={p} />
        ))}
      </div>

      {aoi.grading_counts && aoi.grading_counts.length > 0 && (
        <div className="border-t border-[var(--hairline-2)] pt-2 mt-2 flex flex-col gap-1">
          {aoi.grading_counts.map((row, i) => (
            <CountRow key={i} row={row} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One product line: status dot, type, and the date that matters for its state
 * — delivery date once delivered, expected date while pending.
 */
function ProductRow({ product }: { product: SatelliteProduct }) {
  const t = useT();
  const { lang } = useLang();
  const delivered = product.status === "completed";

  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: STATUS_COLOR[product.status] }}
        aria-hidden
      />
      <span className="text-xs text-[var(--ink)] truncate">
        {product.type_label}
        {product.monitoring ? ` · ${t("colombia-p.product.monitoring")}` : ""}
        <span className="ml-1 font-mono text-[9px] text-[var(--ink-3)]">v{product.version}</span>
      </span>
      <span className="ml-auto font-mono text-[10px] text-[var(--ink-3)] shrink-0">
        {delivered
          ? formatDay(product.published_at, lang)
          : `${t(STATUS_LABEL_KEYS[product.status])} · ${formatDay(product.expected_at, lang)}`}
      </span>
      {product.download_url && (
        <a
          href={product.download_url}
          target="_blank"
          rel="noreferrer"
          className="font-mono text-[10px] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors shrink-0"
          title={product.name}
        >
          ZIP↓
        </a>
      )}
    </div>
  );
}

/**
 * One published figure. The affected count is the claim that matters and is
 * always Traced; the denominator rides along as "de N" only when the service
 * actually published one — never a computed share of an "NA".
 */
function CountRow({ row }: { row: GradingCount }) {
  const t = useT();
  const { lang } = useLang();
  const unit = row.unit ? ` ${row.unit}` : "";
  const primary = row.affected ?? row.total;
  if (primary === null) return null;

  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[11px] text-[var(--ink-2)] truncate">{countLabel(row, t)}</span>
      <span className="font-mono text-xs tabular-nums text-[var(--ink)] shrink-0">
        <Traced value={primary} display={`${formatCount(primary, lang)}${unit}`} cite={row.citation} year={2026} />
        {row.affected !== null && row.total !== null && (
          <span className="text-[var(--ink-3)] text-[10px]">
            {" "}
            {t("colombia-p.count.of")} {formatCount(row.total, lang) /* @traced-display — denominator of the same cited claim; the CEMS chip renders on the primary value one line up */}
            {unit}
          </span>
        )}
      </span>
    </div>
  );
}
