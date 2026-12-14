import { useT } from "@/i18n/I18nProvider";
import type { ReconstructionProject } from "@/types/colombia";

/**
 * Where site photographs go.
 *
 * Dated, geolocated photographs are the cheapest independent check on a
 * physical-progress percentage that exists — an interventoría number can be
 * optimistic, an empty lot cannot. The portfolio has no images yet, so this
 * renders labelled empty slots rather than stock imagery or a rendering: a
 * placeholder that looks like evidence is worse than one that admits it is
 * waiting for some.
 *
 * When `photos` arrives on the record the same grid renders it, no other change.
 */
export function PhotoGrid({ project }: { project: ReconstructionProject }) {
  const t = useT();
  const photos = project.photos ?? [];

  return (
    <section>
      <h2 className="kicker">{t("colombia-f.photos.kicker")}</h2>

      {photos.length > 0 ? (
        <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-3">
          {photos.map((src) => (
            <img
              key={src}
              src={src}
              alt={t("colombia-f.photos.alt", { project: project.name })}
              loading="lazy"
              className="w-full aspect-[4/3] object-cover border border-[var(--hairline)] rounded-[2px]"
            />
          ))}
        </div>
      ) : (
        <>
          <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="aspect-[4/3] border border-dashed border-[var(--hairline)] rounded-[2px] flex items-center justify-center"
              >
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                  {t("colombia-f.photos.slot")}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
            {t("colombia-f.photos.note")}
          </p>
        </>
      )}
    </section>
  );
}
