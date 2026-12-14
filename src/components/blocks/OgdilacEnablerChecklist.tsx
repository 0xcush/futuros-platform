import { useEffect, useState } from "react";
import { Traced } from "@/components/Traced";
import { useCitations } from "@/components/citations/CitationDrawer";
import { useT } from "@/i18n/I18nProvider";
import {
  citationsFor,
  enablerEvidenceId,
  hasOgdilac,
  summarizeEnablers,
  type OgdilacCatalog,
  type OgdilacSheet,
} from "@/lib/ogdilac-country";

function useJson<T>(path: string | null): { data: T | null; loaded: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(path == null);
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setLoaded(false);
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        setData(d as T);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return { data, loaded };
}

function Int({
  n, cite, label, geography,
}: { n: number; cite: string; label: string; geography: string }) {
  return <Traced cite={cite} display={String(n)} label={label} geography={geography} />;
}

/**
 * OGDILAC's digital-government enabler checklist and trust list, on the AI
 * governance page next to the AI instrument lists. The five enabler shares
 * are pillar indicators; this is the item-level evidence behind them.
 * Countries OGDILAC does not cover render nothing.
 */
export function OgdilacEnablerChecklist({ iso }: { iso: string }) {
  const t = useT();
  const { registerCitations } = useCitations();
  const covered = hasOgdilac(iso);
  const sheetQ = useJson<OgdilacSheet>(covered ? `/data/ogdilac/${iso}.json` : null);
  const catalogQ = useJson<OgdilacCatalog>(covered ? "/data/ogdilac/_catalog.json" : null);

  useEffect(() => {
    if (sheetQ.data) registerCitations(citationsFor(sheetQ.data, catalogQ.data ?? undefined));
  }, [sheetQ.data, catalogQ.data, registerCitations]);

  if (!covered || !sheetQ.data || !catalogQ.data) return null;

  const sheet = sheetQ.data;
  const catalog = catalogQ.data;
  const isoL = iso.toLowerCase();
  const summary = summarizeEnablers(sheet.enablers);

  return (
    <div className="mt-6 pt-4 border-t border-[var(--hairline)]">
      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-3">
        {t("components-OgdilacEnablerChecklist.kicker")}
      </div>

      <details className="py-2">
        <summary className="kicker text-[var(--ink-2)] cursor-pointer">
          {t("components-OgdilacEnablerChecklist.enablers")}{" "}
          <Int n={summary.total} cite={`ogdilac-enablers-${isoL}`} label={t("components-OgdilacEnablerChecklist.enablers")} geography={iso} />
          {" · "}
          {t("components-OgdilacEnablerChecklist.yes")}{" "}
          <Int n={summary.yes} cite={`ogdilac-enablers-${isoL}`} label={t("components-OgdilacEnablerChecklist.yes")} geography={iso} />
          {" · "}
          {t("components-OgdilacEnablerChecklist.developing")}{" "}
          <Int n={summary.developing} cite={`ogdilac-enablers-${isoL}`} label={t("components-OgdilacEnablerChecklist.developing")} geography={iso} />
          {" · "}
          {t("components-OgdilacEnablerChecklist.no")}{" "}
          <Int n={summary.no} cite={`ogdilac-enablers-${isoL}`} label={t("components-OgdilacEnablerChecklist.no")} geography={iso} />
          {" · "}
          {t("components-OgdilacEnablerChecklist.linked")}{" "}
          <Int n={summary.linked} cite={`ogdilac-enablers-${isoL}`} label={t("components-OgdilacEnablerChecklist.linked")} geography={iso} />
          {summary.other > 0 && (
            <>
              {" · "}
              {t("components-OgdilacEnablerChecklist.other")}{" "}
              <Int n={summary.other} cite={`ogdilac-enablers-${isoL}`} label={t("components-OgdilacEnablerChecklist.other")} geography={iso} />
            </>
          )}
          {summary.updated && (
            <span className="text-[var(--ink-3)]"> · {t("components-OgdilacEnablerChecklist.updated", { date: summary.updated })}</span>
          )}
        </summary>
        <div className="mt-2 space-y-3">
          {catalog.dimensions.map((dim) => {
            const rows = catalog.enablers
              .filter((e) => e.dimension_id === dim.id)
              .map((e) => ({ meta: e, cell: sheet.enablers.find((c) => c.id === e.id) }))
              .filter((r) => r.cell);
            if (!rows.length) return null;
            return (
              <div key={dim.id}>
                <div className="kicker text-[var(--ink-3)] mb-1">{dim.name}</div>
                <ul className="space-y-1.5">
                  {rows.map(({ meta, cell }) => (
                    <li key={meta.id} className="text-[12px]">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[var(--ink)]">{meta.name}</span>
                        <span className="kicker shrink-0" style={{ color: statusColor(cell!.status) }}>
                          {cell!.link?.startsWith("http") ? (
                            <Traced
                              cite={enablerEvidenceId(iso, meta.id)}
                              display={statusLabel(cell!.status, t)}
                              label={meta.name}
                              geography={iso}
                            />
                          ) : (
                            statusLabel(cell!.status, t)
                          )}
                        </span>
                      </div>
                      {meta.description && (
                        <p className="text-[11px] text-[var(--ink-3)] leading-snug mt-0.5">{meta.description}</p>
                      )}
                      {cell!.link ? (
                        <a href={cell!.link} target="_blank" rel="noreferrer" className="text-[11px] text-[var(--accent)] hover:underline break-all">
                          {t("components-OgdilacEnablerChecklist.evidence")}
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </details>

      <details className="border-t border-[var(--hairline)] py-2">
        <summary className="kicker text-[var(--ink-2)] cursor-pointer">
          {t("components-OgdilacEnablerChecklist.lotl")}{" "}
          <Int n={sheet.lotl.length} cite={`ogdilac-lotl-${isoL}`} label={t("components-OgdilacEnablerChecklist.lotl")} geography={iso} />
        </summary>
        {sheet.lotl.length === 0 ? (
          <p className="text-[12px] text-[var(--ink-3)] mt-1">{t("components-OgdilacEnablerChecklist.lotl_empty")}</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {sheet.lotl.map((row) => (
              <li key={row.name} className="text-[12px] text-[var(--ink)]">
                {row.name}
                {row.services.length > 0 && (
                  <span className="text-[var(--ink-3)]"> · {row.services.join(", ")}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

function statusLabel(status: string, t: (k: string) => string): string {
  if (status === "SI") return t("components-OgdilacEnablerChecklist.yes");
  if (status === "En Desarrollo") return t("components-OgdilacEnablerChecklist.developing");
  if (status === "NO") return t("components-OgdilacEnablerChecklist.no");
  return status;
}

function statusColor(status: string): string {
  if (status === "SI") return "var(--color-good)";
  if (status === "En Desarrollo") return "var(--warn)";
  return "var(--ink-3)";
}
