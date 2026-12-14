/**
 * /biblioteca — long-form research library.
 *
 * Lists every markdown document baked from research/** and outputs/briefings.
 * Distinct from /investigacion/biblioteca (country × eje academic papers).
 */
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { COUNTRIES_ALPHA } from "@/data/geographies";
import { countryName } from "@/lib/localize-geo";
import { useResearchLibraryIndex } from "@/lib/queries";
import { CardGridSkeleton } from "@/components/ui/CardGridSkeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { SourceLanguageNotice } from "@/components/SourceLanguageNotice";
import { RESEARCH_TIPOS, type ResearchIndexEntry, type ResearchTipo } from "@/types/research-library";

type SortMode = "fecha" | "fuentes";

function tipoKey(tipo: ResearchTipo): string {
  return `routes-biblioteca.tipo.${tipo}`;
}

function formatInt(n: number, lang: string): string {
  return n.toLocaleString(lang);
}

function RigorBadges({ doc, t }: { doc: ResearchIndexEntry; t: (k: string) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {doc.tiene_anexo_verificacion && (
        <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] border border-[var(--accent)]/40 px-1.5 py-0.5 rounded-[2px]">
          {t("routes-biblioteca.badge.anexo")}
        </span>
      )}
      {doc.tiene_revision_pares && (
        <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] border border-[var(--accent)]/40 px-1.5 py-0.5 rounded-[2px]">
          {t("routes-biblioteca.badge.pares")}
        </span>
      )}
      {doc.tiene_falsadores && (
        <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-2)] border border-[var(--hairline)] px-1.5 py-0.5 rounded-[2px]">
          {t("routes-biblioteca.badge.falsadores")}
        </span>
      )}
    </div>
  );
}

function DocumentCard({ doc, t, lang }: { doc: ResearchIndexEntry; t: (k: string, p?: Record<string, string | number>) => string; lang: string }) {
  return (
    <div className="relative group">
    <Link
      to="/biblioteca/$slug"
      params={{ slug: doc.slug }}
      className="block border border-[var(--hairline)] bg-[var(--paper)] rounded-[2px] px-4 py-3 pr-16 hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors"
    >
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className="kicker text-[var(--ink-3)]">
          {t(tipoKey(doc.tipo))} · {doc.fecha}
        </span>
        <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)] shrink-0">
          {t("routes-biblioteca.stat.words_n", { n: formatInt(doc.palabras, lang) })}
          {" · "}
          {t("routes-biblioteca.stat.sources_n", { n: String(doc.fuentes) })}
          {" · "}
          {t("routes-biblioteca.stat.dois_n", { n: String(doc.dois) })}
        </span>
      </div>
      <h2 className="text-[15px] leading-snug text-[var(--ink)] mb-1.5">{doc.titulo}</h2>
      <p className="text-[13px] leading-6 text-[var(--ink-2)]">{doc.resumen}</p>
      <RigorBadges doc={doc} t={t} />
    </Link>
    <a
      href={`/research/pdf/${doc.slug}.pdf`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={t("routes-biblioteca.card.pdf_title")}
      className="absolute bottom-3 right-3 font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)] hover:text-[var(--accent)] focus-visible:text-[var(--accent)]"
    >
      {t("routes-biblioteca.card.pdf")}
    </a>
    </div>
  );
}

export function BibliotecaPage() {
  const t = useT();
  const { lang } = useLang();
  const { data, isPending, isError, error } = useResearchLibraryIndex();
  const [query, setQuery] = useState("");
  const [tipo, setTipo] = useState<string>("ALL");
  const [pais, setPais] = useState<string>("ALL");
  const [sort, setSort] = useState<SortMode>("fecha");

  const docs = data?.documents ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs
      .filter((d) => {
        if (tipo !== "ALL" && d.tipo !== tipo) return false;
        if (pais !== "ALL" && !d.paises.includes(pais)) return false;
        if (!q) return true;
        const hay = `${d.titulo} ${d.resumen} ${d.slug} ${d.etiquetas.join(" ")} ${d.path}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (sort === "fuentes") return b.fuentes - a.fuentes || b.fecha.localeCompare(a.fecha);
        return b.fecha.localeCompare(a.fecha) || a.slug.localeCompare(b.slug);
      });
  }, [docs, query, tipo, pais, sort]);

  const tiposPresent = useMemo(() => {
    const set = new Set(docs.map((d) => d.tipo));
    return RESEARCH_TIPOS.filter((x) => set.has(x));
  }, [docs]);

  return (
    <div className="min-h-[100svh] flex flex-col">
      <TopNav crumb={t("nav.biblioteca")} />
      <main className="flex-1 px-4 sm:px-5 py-5 pb-24 max-w-[1400px] w-full mx-auto">
        <SourceLanguageNotice noticeKey="routes-biblioteca.source_notice" />
        <header className="mb-5 border-b border-[var(--hairline)] pb-5">
          <div className="kicker text-[var(--ink-3)]">{t("routes-biblioteca.kicker")}</div>
          <h1 className="text-[var(--ink)] text-2xl font-medium tracking-tight mt-1">
            {t("routes-biblioteca.title")}
          </h1>
          <p className="text-sm text-[var(--ink-2)] mt-1.5 max-w-2xl">{t("routes-biblioteca.lead")}</p>
          <div className="mt-3 flex flex-wrap gap-4 font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)]">
            <span>{t("routes-biblioteca.stat.docs", { n: String(data?.count ?? docs.length) })}</span>
            <Link to="/investigacion/biblioteca" className="hover:text-[var(--accent)]">
              {t("routes-biblioteca.link_papers")}
            </Link>
          </div>
        </header>

        {isError && (
          <p className="text-[var(--accent)] font-mono text-sm mb-4">
            {t("routes-biblioteca.error")}: {error instanceof Error ? error.message : String(error)}
          </p>
        )}

        <div className="flex flex-col gap-3 mb-4">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("routes-biblioteca.search")}
            className="w-full bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-3 py-2 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]"
            aria-label={t("routes-biblioteca.search")}
          />
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
              aria-label={t("routes-biblioteca.filter.tipo")}
            >
              <option value="ALL">{t("routes-biblioteca.filter.all_tipos")}</option>
              {tiposPresent.map((x) => (
                <option key={x} value={x}>
                  {t(tipoKey(x))}
                </option>
              ))}
            </select>
            <select
              value={pais}
              onChange={(e) => setPais(e.target.value)}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
              aria-label={t("routes-biblioteca.filter.pais")}
            >
              <option value="ALL">{t("routes-biblioteca.filter.all_paises")}</option>
              {COUNTRIES_ALPHA.map((c) => (
                <option key={c.iso3} value={c.iso3}>
                  {countryName(c.iso3, lang)} ({c.iso3})
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--ink-2)]"
              aria-label={t("routes-biblioteca.filter.sort")}
            >
              <option value="fecha">{t("routes-biblioteca.sort.fecha")}</option>
              <option value="fuentes">{t("routes-biblioteca.sort.fuentes")}</option>
            </select>
          </div>
          <div className="font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)]">
            {t("routes-biblioteca.count", { filtered: String(filtered.length), total: String(docs.length) })}
          </div>
        </div>

        {isPending && <CardGridSkeleton count={6} columns={2} />}

        {!isPending && filtered.length === 0 && (
          <EmptyState
            glyph="¶"
            kicker={t("routes-biblioteca.empty.kicker")}
            body={t("routes-biblioteca.empty.body")}
          />
        )}

        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((doc) => (
            <li key={doc.slug}>
              <DocumentCard doc={doc} t={t} lang={lang} />
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
