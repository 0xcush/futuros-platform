import { useEffect, useState } from "react";
import { Traced } from "@/components/Traced";
import { useCitations } from "@/components/citations/CitationDrawer";
import { useT } from "@/i18n/I18nProvider";
import {
  citationsFor,
  hasOgdilac,
  type OgdilacRecord,
  type OgdilacSheet,
} from "@/lib/ogdilac-country";

/**
 * OGDILAC's AI governance and regulation catalogues, on the AI governance
 * page. Records without an official link stay out of the linked lists.
 * Public-sector systems are named only: that catalogue has no URLs.
 */
export function OgdilacInstrumentLists({ iso }: { iso: string }) {
  const t = useT();
  const { registerCitations } = useCitations();
  const [sheet, setSheet] = useState<OgdilacSheet | null>(null);

  useEffect(() => {
    if (!hasOgdilac(iso)) {
      setSheet(null);
      return;
    }
    let cancelled = false;
    fetch(`/data/ogdilac/${iso}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: OgdilacSheet | null) => {
        if (cancelled) return;
        setSheet(data);
        if (data) registerCitations(citationsFor(data));
      })
      .catch(() => {
        if (!cancelled) setSheet(null);
      });
    return () => {
      cancelled = true;
    };
  }, [iso, registerCitations]);

  if (!sheet) return null;
  const governance = sheet.governance.filter((row) => row.link);
  const regulation = sheet.regulation.filter((row) => row.link);
  if (governance.length === 0 && regulation.length === 0 && sheet.systems.length === 0) return null;

  return (
    <div className="mt-6 pt-4 border-t border-[var(--hairline)]">
      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)] mb-3">
        {t("components-OgdilacInstrumentLists.kicker")}
      </div>
      <LinkedList
        title={t("components-OgdilacInstrumentLists.governance")}
        cite={`ogdilac-aigov-${iso.toLowerCase()}`}
        iso={iso}
        rows={governance}
      />
      <LinkedList
        title={t("components-OgdilacInstrumentLists.regulation")}
        cite={`ogdilac-aireg-${iso.toLowerCase()}`}
        iso={iso}
        rows={regulation}
      />
      <p className="mt-3 text-[12px] text-[var(--ink-3)]">
        {t("components-OgdilacInstrumentLists.systems")}{" "}
        <Traced
          cite={`ogdilac-aisys-${iso.toLowerCase()}`}
          display={String(sheet.systems.length)}
          label={t("components-OgdilacInstrumentLists.systems")}
          geography={iso}
        />
        {". "}
        {t("components-OgdilacInstrumentLists.systems_note")}
      </p>
    </div>
  );
}

function LinkedList({
  title, cite, iso, rows,
}: {
  title: string;
  cite: string;
  iso: string;
  rows: OgdilacRecord[];
}) {
  if (rows.length === 0) return null;
  return (
    <div className="mb-3">
      <div className="text-[13px] text-[var(--ink)] mb-1">
        {title}{" "}
        <Traced cite={cite} display={String(rows.length)} label={title} geography={iso} />
      </div>
      <ul className="space-y-1 max-h-64 overflow-auto">
        {rows.map((row) => (
          <li key={row.id} className="text-[12px]">
            <a
              href={row.link!}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] hover:underline"
            >
              {row.name}
            </a>
            {row.year != null && <span className="text-[var(--ink-3)]"> · {row.year}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
