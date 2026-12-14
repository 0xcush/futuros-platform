import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import { useResearchDocument } from "@/lib/queries";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { SourceLanguageNotice } from "@/components/SourceLanguageNotice";
import { ChatMarkdown } from "@/components/chat/ChatMarkdown";
import { extractMarkdownHeadings, stripFrontmatter, stripLeadingH1 } from "@/lib/research-markdown";
import type { ResearchTipo } from "@/types/research-library";

const GITHUB_BLOB = "https://github.com/futurosxyz/futuros/blob/main";
const SITE = "https://futuros.xyz";

function tipoKey(tipo: ResearchTipo): string {
  return `routes-biblioteca.tipo.${tipo}`;
}

function citationFor(titulo: string, fecha: string, slug: string): string {
  const year = fecha.slice(0, 4) || "s.f.";
  return `Futuros. ${year}. ${titulo}. ${SITE}/biblioteca/${slug}`;
}

export function BibliotecaDetailPage() {
  const t = useT();
  const { lang } = useLang();
  const { slug } = useParams({ strict: false }) as { slug: string };
  const { data, isPending, isError, error } = useResearchDocument(slug);
  const articleRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const body = useMemo(() => (data ? stripLeadingH1(stripFrontmatter(data.markdown)) : ""), [data]);
  const headings = useMemo(
    () => (data ? extractMarkdownHeadings(data.markdown).filter((h) => h.level > 1) : []),
    [data],
  );
  const cite = data ? citationFor(data.titulo, data.fecha, data.slug) : "";

  useEffect(() => {
    const root = articleRef.current;
    if (!root || headings.length === 0) return;
    const nodes = root.querySelectorAll("h4");
    headings.forEach((h, i) => {
      const el = nodes[i];
      if (!el) return;
      el.id = h.id;
      el.classList.add("scroll-mt-20");
    });
  }, [body, headings]);

  const copyCite = async () => {
    if (!cite) return;
    try {
      await navigator.clipboard.writeText(cite);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard may be denied */
    }
  };

  if (isError) {
    return (
      <Shell crumb={t("nav.biblioteca")}>
        <p className="text-[var(--accent)] font-mono text-sm">
          {t("routes-biblioteca.detail.error")}: {error instanceof Error ? error.message : String(error)}
        </p>
        <Link to="/biblioteca" className="mt-4 inline-block text-[13px] text-[var(--accent)] hover:underline">
          ← {t("routes-biblioteca.detail.back")}
        </Link>
      </Shell>
    );
  }

  if (isPending || !data) {
    return (
      <Shell crumb={t("nav.biblioteca")}>
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="skeleton h-3 w-40" />
          <div className="skeleton h-8 w-3/4" />
          <ListSkeleton rows={10} />
        </div>
      </Shell>
    );
  }

  return (
    <div className="min-h-[100svh] flex flex-col">
      <TopNav crumb={`${t("nav.biblioteca")} · ${data.titulo}`} />
      <main className="flex-1 px-4 sm:px-5 py-5 pb-24 max-w-[1400px] w-full mx-auto">
        <SourceLanguageNotice noticeKey="routes-biblioteca.source_notice" />
        <Link
          to="/biblioteca"
          className="font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)] hover:text-[var(--accent)]"
        >
          ← {t("routes-biblioteca.detail.back")}
        </Link>

        <header className="mt-4 mb-6 border-b border-[var(--hairline)] pb-5">
          <div className="kicker text-[var(--ink-3)] mb-2">
            {t(tipoKey(data.tipo))} · {data.fecha}
          </div>
          <h1 className="text-[var(--ink)] text-2xl sm:text-3xl font-medium tracking-tight max-w-4xl">
            {data.titulo}
          </h1>
          <p className="text-[14px] leading-relaxed text-[var(--ink-2)] mt-3 max-w-3xl">{data.resumen}</p>
          <div className="mt-3 flex flex-wrap gap-3 font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)]">
            <span>{t("routes-biblioteca.stat.words_n", { n: data.palabras.toLocaleString(lang) })}</span>
            <span>{t("routes-biblioteca.stat.sources_n", { n: data.fuentes })}</span>
            <span>{t("routes-biblioteca.stat.dois_n", { n: data.dois })}</span>
            <span>{t("routes-biblioteca.stat.tables_n", { n: data.tablas })}</span>
          </div>
          {(data.tiene_anexo_verificacion || data.tiene_revision_pares || data.tiene_falsadores) && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {data.tiene_anexo_verificacion && (
                <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] border border-[var(--accent)]/40 px-1.5 py-0.5 rounded-[2px]">
                  {t("routes-biblioteca.badge.anexo")}
                </span>
              )}
              {data.tiene_revision_pares && (
                <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--accent)] border border-[var(--accent)]/40 px-1.5 py-0.5 rounded-[2px]">
                  {t("routes-biblioteca.badge.pares")}
                </span>
              )}
              {data.tiene_falsadores && (
                <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-2)] border border-[var(--hairline)] px-1.5 py-0.5 rounded-[2px]">
                  {t("routes-biblioteca.badge.falsadores")}
                </span>
              )}
            </div>
          )}
          {data.paises.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {data.paises.map((iso) => (
                <span
                  key={iso}
                  className="font-mono text-[10px] tracking-[0.12em] uppercase text-[var(--ink-3)] border border-[var(--hairline)] px-1.5 py-0.5 rounded-[2px]"
                >
                  {countryName(iso, lang)}
                </span>
              ))}
            </div>
          )}
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] gap-8">
          <aside className="lg:sticky lg:top-16 lg:self-start min-w-0">
            {headings.length > 0 && (
              <details open className="mb-6 lg:block">
                <summary className="kicker text-[var(--ink-3)] cursor-pointer list-none mb-2">
                  {t("routes-biblioteca.detail.toc")}
                </summary>
                <nav aria-label={t("routes-biblioteca.detail.toc")} className="flex flex-col gap-1 max-h-[70vh] overflow-y-auto">
                  {headings.map((h) => (
                    <a
                      key={h.id}
                      href={`#${h.id}`}
                      className="text-[12px] leading-5 text-[var(--ink-2)] hover:text-[var(--accent)]"
                      style={{ paddingLeft: `${(h.level - 1) * 0.75}rem` }}
                    >
                      {h.text}
                    </a>
                  ))}
                </nav>
              </details>
            )}

            <div className="border border-[var(--hairline)] rounded-[2px] px-3 py-2.5 mb-4">
              <div className="kicker text-[var(--ink-3)] mb-2">{t("routes-biblioteca.detail.cite")}</div>
              <pre className="text-[12px] leading-5 text-[var(--ink-2)] whitespace-pre-wrap font-sans">{cite}</pre>
              <button
                type="button"
                onClick={() => void copyCite()}
                className="mt-2 font-mono text-[10px] tracking-[0.14em] uppercase text-[var(--accent)] hover:underline"
              >
                {copied ? t("routes-biblioteca.detail.copied") : t("routes-biblioteca.detail.copy")}
              </button>
            </div>

            <a
              href={`/research/pdf/${data.slug}.pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-sm border border-[var(--rule)] px-3 py-2 font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M8 1v9m0 0L4.5 6.5M8 10l3.5-3.5M2 13h12" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {t("routes-biblioteca.detail.pdf")}
            </a>

            <a
              href={`${GITHUB_BLOB}/${data.path}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)] hover:text-[var(--accent)]"
            >
              {t("routes-biblioteca.detail.github")}
            </a>
          </aside>

          <article ref={articleRef} className="min-w-0 overflow-x-auto">
            <ChatMarkdown source={body} lang={lang} />
          </article>
        </div>
      </main>
    </div>
  );
}

function Shell({ crumb, children }: { crumb: string; children: ReactNode }) {
  return (
    <div className="min-h-[100svh] flex flex-col">
      <TopNav crumb={crumb} />
      <main className="flex-1 px-4 sm:px-5 py-5 pb-24 max-w-[1400px] w-full mx-auto">{children}</main>
    </div>
  );
}
