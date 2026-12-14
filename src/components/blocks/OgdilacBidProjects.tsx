import { useEffect, useState } from "react";
import { Traced } from "@/components/Traced";
import { useCitations } from "@/components/citations/CitationDrawer";
import { useT } from "@/i18n/I18nProvider";
import {
  activeBidProjects,
  citationsFor,
  hasOgdilac,
  projectCitationId,
  type OgdilacSheet,
} from "@/lib/ogdilac-country";

const SHOW = 8;

/**
 * Open IDB projects from the OGDILAC country sheet, listed next to Futuros
 * pilots. The count does not enter the composite.
 */
export function OgdilacBidProjects({ iso }: { iso: string }) {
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
  const open = activeBidProjects(sheet.projects);
  if (open.length === 0) return null;
  const shown = open.slice(0, SHOW);
  const rest = open.length - shown.length;

  return (
    <div className="mt-4 pt-3 border-t border-[var(--hairline)]">
      <div className="kicker text-[var(--ink-3)] mb-2">
        {t("components-OgdilacBidProjects.kicker")}{" "}
        <Traced
          cite={`ogdilac-projects-${iso.toLowerCase()}`}
          display={String(open.length)}
          label={t("components-OgdilacBidProjects.kicker")}
          geography={iso}
        />
      </div>
      <ul className="space-y-1.5">
        {shown.map((project) => (
          <li key={project.id} className="text-[12px]">
            <a
              href={project.url || sheet.ficha}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--ink)] hover:text-[var(--accent)] hover:underline"
            >
              {project.name}
            </a>
            <div className="text-[11px] text-[var(--ink-3)]">
              <Traced
                cite={projectCitationId(project.id)}
                display={project.id}
                label={project.name}
                geography={iso}
                year={project.year ?? undefined}
              />
              {" · "}
              {project.status}
              {project.sector ? ` · ${project.sector}` : ""}
              {project.year != null ? ` · ${project.year}` : ""}
            </div>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="text-[11px] text-[var(--ink-3)] mt-1">
          {t("components-OgdilacBidProjects.more", { n: rest })}
        </p>
      )}
    </div>
  );
}
