import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import type {
  AllocatorDeltaIndex,
  AllocatorRolodex,
  InstrumentDeltaDoc,
} from "@/types/allocator";

/**
 * /asignadores — consultation panel for large-scale capital allocators (and
 * governance decision-makers): regulatory instrument deltas with permalinks,
 * central-bank / GEMs citations, and the cited-public-roles rolodex by
 * country x policy axis. A narrow linkable surface, deliberately NOT a
 * trading terminal: no quotes, no order books, no market data.
 *
 * Data: public/data/allocator/** (committed, baked deterministically by
 * scripts/allocator/bake-allocator-deltas.ts, validated by
 * scripts/allocator/citation-validator.ts). Existing central-bank figures
 * come from the committed per-country citation shards
 * (public/data/citations/<ISO3>.json).
 */

interface CitationRow {
  id: string;
  source: string;
  title: string;
  url?: string;
  year?: number;
}

/** Central-bank citation-id prefixes already minted in the platform corpus. */
const CB_PREFIXES = ["banxico-", "bcb-", "banrep-", "bcrp-", "bcch-", "bccr-", "bcu-"];

const STATUS_TONE: Record<string, string> = {
  delta: "text-[var(--accent)]",
  "no-delta": "text-[var(--ink-2)]",
  blocked: "text-[var(--warn)]",
};

export function AsignadoresPage() {
  const t = useT();
  const { lang } = useLang();
  const search = useSearch({ strict: false }) as { c?: string };
  const [index, setIndex] = useState<AllocatorDeltaIndex | null>(null);
  const [docs, setDocs] = useState<Record<string, InstrumentDeltaDoc>>({});
  const [rolodex, setRolodex] = useState<AllocatorRolodex | null>(null);
  const [cbCitations, setCbCitations] = useState<CitationRow[] | null>(null);
  const [country, setCountry] = useState<string>((search.c ?? "").toUpperCase());

  useEffect(() => {
    let live = true;
    fetch("/data/allocator/instrument-deltas/_index.json")
      .then((r) => r.json())
      .then((d: AllocatorDeltaIndex) => {
        if (!live) return;
        setIndex(d);
        for (const row of d.docs) {
          fetch(`/data/allocator/instrument-deltas/${row.id}.json`)
            .then((r) => r.json())
            .then((doc: InstrumentDeltaDoc) => {
              if (live) setDocs((prev) => ({ ...prev, [doc.id]: doc }));
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    fetch("/data/allocator/rolodex.json")
      .then((r) => r.json())
      .then((d: AllocatorRolodex) => {
        if (live) setRolodex(d);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!country) {
      setCbCitations(null);
      return;
    }
    let live = true;
    fetch(`/data/citations/${country}.json`)
      .then((r) => r.json())
      .then((rows: CitationRow[]) => {
        if (!live) return;
        setCbCitations(
          rows.filter((row) => CB_PREFIXES.some((p) => row.id.startsWith(p))),
        );
      })
      .catch(() => {
        if (live) setCbCitations([]);
      });
    return () => {
      live = false;
    };
  }, [country]);

  const countries = useMemo(() => {
    const set = new Set<string>();
    for (const row of index?.docs ?? []) set.add(row.iso3);
    for (const e of rolodex?.entries ?? []) set.add(e.iso3);
    return [...set].sort();
  }, [index, rolodex]);

  const axisLabel = (slug: string): string => {
    const ax = rolodex?.axes[slug];
    if (!ax) return slug;
    return lang === "en" ? ax.label_en : lang === "pt" ? ax.label_pt : ax.label_es;
  };

  const visibleDocs = (index?.docs ?? []).filter(
    (row) => !country || row.iso3 === country,
  );
  const visibleRolodex = (rolodex?.entries ?? []).filter(
    (e) => !country || e.iso3 === country,
  );
  const rolodexByAxis = useMemo(() => {
    const grouped: Record<string, typeof visibleRolodex> = {};
    for (const e of visibleRolodex) (grouped[e.axis] ??= []).push(e);
    return grouped;
  }, [visibleRolodex]);

  const statusLabel: Record<string, string> = {
    delta: t("routes-asignadores.status_delta"),
    "no-delta": t("routes-asignadores.status_no_delta"),
    blocked: t("routes-asignadores.status_blocked"),
  };
  const kindLabel: Record<string, string> = {
    amended: t("routes-asignadores.kind_amended"),
    added: t("routes-asignadores.kind_added"),
    repealed: t("routes-asignadores.kind_repealed"),
  };

  return (
    <PageShell crumb={t("routes-asignadores.crumb")} title={t("routes-asignadores.title")} width="narrow">
      <p className="text-[var(--ink-2)] mb-2 max-w-[70ch]">{t("routes-asignadores.intro")}</p>
      <p className="kicker text-[var(--ink-3)] mb-6 max-w-[75ch]">{t("routes-asignadores.honesty")}</p>

      <div className="flex flex-wrap gap-2 mb-8" role="group" aria-label={t("routes-asignadores.filter_aria")}>
        <button
          type="button"
          onClick={() => setCountry("")}
          className={`kicker border px-2 py-1 transition-colors ${!country ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--hairline)] hover:border-[var(--accent)]"}`}
        >
          {t("routes-asignadores.filter_all")}
        </button>
        {countries.map((iso) => (
          <button
            key={iso}
            type="button"
            onClick={() => setCountry(iso === country ? "" : iso)}
            className={`kicker border px-2 py-1 transition-colors ${country === iso ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--hairline)] hover:border-[var(--accent)]"}`}
          >
            {countryName(iso, lang)}
          </button>
        ))}
      </div>

      {/* A. Instrument deltas */}
      <h2 className="text-xl font-semibold mb-1">{t("routes-asignadores.section_deltas")}</h2>
      <p className="kicker text-[var(--ink-3)] mb-4">{t("routes-asignadores.section_deltas_sub")}</p>
      {visibleDocs.length === 0 && (
        <p className="text-[var(--ink-2)] mb-6">{t("routes-asignadores.empty_country")}</p>
      )}
      <div className="space-y-6 mb-10">
        {visibleDocs.map((row) => {
          const doc = docs[row.id];
          // "N modificaciones registradas" counts the authority's full chain,
          // but only some entries carry parsed provision-level changes (the
          // rest are index-listed acts whose detail lives in the official
          // PDF). Saying only the total would let a reader take the whole
          // chain as parsed, so the shortfall is stated. Quiet when every
          // recorded amendment is detailed.
          const historyDetailed =
            doc?.history?.filter((h) => h.changes.length > 0).length ?? 0;
          return (
            <article key={row.id} className="border border-[var(--hairline)] p-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-1">
                <span className={`kicker ${STATUS_TONE[row.status] ?? ""}`}>
                  {statusLabel[row.status] ?? row.status}
                </span>
                <span className="kicker text-[var(--ink-3)]">
                  {countryName(row.iso3, lang)} · {axisLabel(row.axis)}
                </span>
              </div>
              <h3 className="font-semibold">{row.instrument}</h3>
              <p className="kicker text-[var(--ink-3)] mb-2">{row.authority}</p>
              <p className="text-sm text-[var(--ink-2)] mb-3 max-w-[70ch]">{row.subject_es}</p>

              {doc?.status === "delta" && doc.latest_delta && (
                <>
                  <p className="text-sm mb-2">
                    <span className="font-medium">{doc.latest_delta.amending_act}</span>
                    {doc.latest_delta.effective && (
                      <span className="text-[var(--ink-2)]">
                        {" "}· {t("routes-asignadores.effective")} {doc.latest_delta.effective}
                      </span>
                    )}
                  </p>
                  <ul className="text-sm space-y-1 mb-3">
                    {doc.latest_delta.changes.map((ch, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="kicker text-[var(--ink-3)] shrink-0 w-24">{kindLabel[ch.kind] ?? ch.kind}</span>
                        <span>
                          {ch.provision}
                          {ch.new_text_excerpt && (
                            <span className="block text-[var(--ink-2)] text-xs mt-0.5 max-w-[65ch]">
                              "{ch.new_text_excerpt}"
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-[var(--ink-2)] mb-2">
                    {doc.version_before && (
                      <>
                        <a className="underline hover:text-[var(--accent)]" href={doc.version_before.url} target="_blank" rel="noreferrer">
                          {t("routes-asignadores.version_before")}
                        </a>
                        {" · "}
                      </>
                    )}
                    {doc.version_after && (
                      <a className="underline hover:text-[var(--accent)]" href={doc.version_after.url} target="_blank" rel="noreferrer">
                        {t("routes-asignadores.version_after")}
                      </a>
                    )}
                    {doc.history && doc.history.length > 1 && (
                      <>
                        <span> · {t("routes-asignadores.history_n", { n: doc.history.length })}</span>
                        {historyDetailed < doc.history.length && (
                          <span>
                            {" "}· {t("routes-asignadores.history_detail_n", { d: historyDetailed })}
                          </span>
                        )}
                      </>
                    )}
                  </p>
                </>
              )}

              {doc?.status === "blocked" && (
                <div className="border-l-2 border-[var(--warn)] pl-3 mb-3">
                  <p className="kicker text-[var(--warn)] mb-1">{t("routes-asignadores.blocked_label")}</p>
                  <p className="text-xs text-[var(--ink-2)] max-w-[65ch]">{doc.blocked_reason_es}</p>
                  {doc.history?.[0]?.amending_act_url && (
                    <p className="text-xs mt-1">
                      <a className="underline hover:text-[var(--accent)]" href={doc.history[0].amending_act_url} target="_blank" rel="noreferrer">
                        {doc.history[0].amending_act}
                      </a>
                    </p>
                  )}
                </div>
              )}

              {doc && (
                <p className="text-xs text-[var(--ink-3)]">
                  {t("routes-asignadores.citations")}:{" "}
                  {doc.citations.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && " · "}
                      <a className="underline hover:text-[var(--accent)]" href={c.url} target="_blank" rel="noreferrer" title={c.title}>
                        {c.source}
                        {c.kind === "gems" && ` (${t("routes-asignadores.gems_tag")})`}
                      </a>
                    </span>
                  ))}
                  {" · "}
                  {t("routes-asignadores.retrieved")} {doc.retrieved_at}
                </p>
              )}
            </article>
          );
        })}
      </div>

      {/* B. Central-bank figures already cited in the corpus */}
      <h2 className="text-xl font-semibold mb-1">{t("routes-asignadores.section_cb")}</h2>
      <p className="kicker text-[var(--ink-3)] mb-4">{t("routes-asignadores.section_cb_sub")}</p>
      {!country && <p className="text-[var(--ink-2)] mb-6">{t("routes-asignadores.cb_pick_country")}</p>}
      {country && cbCitations !== null && (
        <div className="mb-10">
          {cbCitations.length === 0 ? (
            <p className="text-[var(--ink-2)] mb-6">{t("routes-asignadores.cb_empty")}</p>
          ) : (
            <ul className="text-sm space-y-1">
              {cbCitations.slice(0, 12).map((c) => (
                <li key={c.id}>
                  {c.url ? (
                    <a className="underline hover:text-[var(--accent)]" href={c.url} target="_blank" rel="noreferrer">
                      {c.title}
                    </a>
                  ) : (
                    c.title
                  )}
                  <span className="kicker text-[var(--ink-3)]"> · {c.source}{c.year ? ` · ${c.year}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* C. Rolodex by policy axis */}
      <h2 className="text-xl font-semibold mb-1">{t("routes-asignadores.section_rolodex")}</h2>
      <p className="kicker text-[var(--ink-3)] mb-4">{t("routes-asignadores.section_rolodex_sub")}</p>
      <div className="space-y-6 mb-8">
        {Object.entries(rolodexByAxis).map(([axis, entries]) => (
          <section key={axis}>
            <h3 className="kicker text-[var(--ink-2)] mb-2">{axisLabel(axis)}</h3>
            <div className="space-y-3">
              {entries.map((e) => (
                <div key={e.id} className="border border-[var(--hairline)] p-4">
                  <p className="font-medium text-sm">
                    {e.institution}
                    <span className="kicker text-[var(--ink-3)]"> · {countryName(e.iso3, lang)}</span>
                  </p>
                  <p className="text-sm text-[var(--ink-2)]">{e.office_es}</p>
                  {e.incumbent && (
                    <p className="text-sm mt-1">
                      {e.incumbent.name}{" "}
                      <a
                        className="kicker underline text-[var(--ink-3)] hover:text-[var(--accent)]"
                        href={e.incumbent.url}
                        target="_blank"
                        rel="noreferrer"
                        title={e.incumbent.cited_from}
                      >
                        {t("routes-asignadores.incumbent_cited")} ({e.incumbent.retrieved_at})
                      </a>
                    </p>
                  )}
                  {e.notes_es && (
                    <p className="text-xs text-[var(--ink-3)] mt-1 max-w-[65ch]">{e.notes_es}</p>
                  )}
                  <p className="text-xs mt-1">
                    <a className="underline hover:text-[var(--accent)]" href={e.directory_url} target="_blank" rel="noreferrer">
                      {t("routes-asignadores.directory")}
                    </a>
                    {e.linked_persona && (
                      <>
                        {" · "}
                        <Link
                          to={"/personas/$id" as never}
                          params={{ id: e.linked_persona } as never}
                          className="underline hover:text-[var(--accent)]"
                        >
                          {t("routes-asignadores.persona_profile")}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <p className="kicker text-[var(--ink-3)] max-w-[75ch]">{t("routes-asignadores.method_note")}</p>
    </PageShell>
  );
}
