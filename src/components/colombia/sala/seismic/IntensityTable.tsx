import { useMemo } from "react";
import { Traced } from "@/components/Traced";
import { useLang, useT } from "@/i18n/I18nProvider";
import { mmiRoman, mmiToken } from "./seismic-deep-model";
import { useRegisterRealCitations, useShakemapDepartments } from "./useSeismicDeepData";

/**
 * Max instrumental intensity (MMI) per affected department — the honest
 * substitute for a ShakeMap polygon overlay. Painting the intensity field onto
 * the department choropleth would double-encode its fill (severity vs MMI) and
 * means editing DeptMap, which another module owns; a table beside the map keeps
 * both readings intact. Values are sampled from the ShakeMap grid at municipal
 * seats, so each row also names the seat where the department's max occurred.
 */
export function IntensityTable() {
  const t = useT();
  const { lang } = useLang();
  const departments = useShakemapDepartments();
  useRegisterRealCitations();

  const fmtMmi = useMemo(
    () => new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    [lang],
  );

  const rows = departments.data?.departments;
  const sampled = rows?.reduce((n, d) => n + d.municipalities_sampled, 0) ?? 0;

  return (
    <div>
      <h2 className="kicker text-[var(--accent)]">{t("colombia-l.intensity.title")}</h2>

      {!rows ? (
        <div className="mt-2 kicker text-[var(--ink-3)]">{t("colombia-a.loading")}</div>
      ) : rows.length === 0 ? (
        <div className="mt-2 border border-[var(--hairline)] rounded-[2px] px-3 py-2 kicker text-[var(--ink-3)]">
          {t("colombia-l.intensity.empty")}
        </div>
      ) : (
        <ul className="mt-2 border border-[var(--hairline)] rounded-[2px] divide-y divide-[var(--hairline-2)]">
          {rows.map((d) => (
            <li key={d.dept_code} className="flex items-center gap-2 px-2.5 py-1.5">
              <span
                className="w-2.5 h-2.5 shrink-0 border border-[var(--hairline)]"
                style={{ backgroundColor: mmiToken(d.max_mmi) }}
                aria-hidden
              />
              <span className="text-[13px] text-[var(--ink)] truncate">{d.dept_name}</span>
              <span className="font-mono text-[10px] text-[var(--ink-3)] truncate">
                {t("colombia-l.intensity.at", { municipality: d.at_municipality })}
              </span>
              <span className="ml-auto font-mono text-[11px] text-[var(--ink)] tabular-nums shrink-0">
                <Traced
                  display={`${mmiRoman(d.max_mmi)} · ${fmtMmi.format(d.max_mmi)}`}
                  cite="col-usgs-shakemap-us6000tjl2"
                />
              </span>
            </li>
          ))}
        </ul>
      )}

      {rows && rows.length > 0 && (
        <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--ink-3)]">
          {t("colombia-l.intensity.method", { n: sampled })}
        </p>
      )}
    </div>
  );
}
