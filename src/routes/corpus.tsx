import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang } from "@/i18n/I18nProvider";

/**
 * /corpus — public captura-máxima scoreboard.
 *
 * Renders `public/data/corpus-scoreboard.json` (machine spine). No invented
 * 10× claim: `ten_x_claim` is shown as written. Competitor delta is a
 * provenance × breadth snapshot, not a marketing page.
 */

interface Landed {
  id: string;
  what: string;
  geos?: number;
  note?: string;
  path?: string;
}

interface Scoreboard {
  generated_at: string;
  goal: string;
  pr?: string;
  corpus: {
    parameter_cache_cells?: number;
    adm1_point_cells?: number;
    sesnsp_adm1_series_files?: number;
    citations?: number;
  };
  landed_this_wave: Landed[];
  competitors?: { doc?: string; verdict?: string };
  blockers_remaining: string[];
  ten_x_claim: string;
}

const COPY = {
  es: {
    nav: "Corpus",
    h1: "Captura máxima · scoreboard del corpus",
    intro:
      "Estado machine-readable del corpus LATAM frente a índices de un solo producto. La cifra 10× solo se marca cuando el árbol actual la prueba.",
    spine: "Espina JSON",
    cells: "celdas parameter-cache",
    citations: "citas",
    adm1: "celdas ADM1",
    sesnsp: "series SESNSP ADM1",
    landed: "Aterrizado en esta ola",
    geos: "geos",
    blockers: "Bloqueadores restantes",
    claim: "Claim 10×",
    competitors: "Competidores",
    loading: "Cargando scoreboard…",
    error: "No se pudo leer /data/corpus-scoreboard.json",
  },
  en: {
    nav: "Corpus",
    h1: "Max capture · corpus scoreboard",
    intro:
      "Machine-readable LATAM corpus state versus single-product indexes. The 10× figure is marked only when the current tree proves it.",
    spine: "JSON spine",
    cells: "parameter-cache cells",
    citations: "citations",
    adm1: "ADM1 cells",
    sesnsp: "SESNSP ADM1 series",
    landed: "Landed this wave",
    geos: "geos",
    blockers: "Remaining blockers",
    claim: "10× claim",
    competitors: "Competitors",
    loading: "Loading scoreboard…",
    error: "Could not read /data/corpus-scoreboard.json",
  },
  pt: {
    nav: "Corpus",
    h1: "Captura máxima · scoreboard do corpus",
    intro:
      "Estado machine-readable do corpus LATAM frente a índices de um só produto. O 10× só é marcado quando a árvore atual o prova.",
    spine: "Espinha JSON",
    cells: "células parameter-cache",
    citations: "citações",
    adm1: "células ADM1",
    sesnsp: "séries SESNSP ADM1",
    landed: "Aterrissado nesta onda",
    geos: "geos",
    blockers: "Bloqueadores restantes",
    claim: "Claim 10×",
    competitors: "Competidores",
    loading: "Carregando scoreboard…",
    error: "Não foi possível ler /data/corpus-scoreboard.json",
  },
} as const;

type LangKey = keyof typeof COPY;

export function CorpusPage() {
  const { lang } = useLang();
  const t = COPY[(lang as LangKey) in COPY ? (lang as LangKey) : "es"];
  const [board, setBoard] = useState<Scoreboard | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/data/corpus-scoreboard.json")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((j: Scoreboard) => {
        if (!cancelled) setBoard(j);
      })
      .catch(() => {
        if (!cancelled) setErr(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <PageShell crumb={t.nav} title={t.h1} width="narrow">
      <p className="text-[14px] text-ink-mute leading-relaxed mb-8">{t.intro}</p>

      <nav className="font-mono text-[11px] text-ink-mute mb-6 flex gap-2">
        <Link to="/datos-abiertos" className="hover:text-ink">
          datos-abiertos
        </Link>
        <span>/</span>
        <span className="text-ink">{t.nav}</span>
      </nav>

      {err && <p className="text-sm text-ink-mute">{t.error}</p>}
      {!board && !err && <p className="text-sm text-ink-mute">{t.loading}</p>}

      {board && (
        <>
          <div className="font-mono text-[12px] text-ink-dim mb-6 space-y-1">
            <div>
              {t.spine}:{" "}
              <a className="underline hover:text-ink" href="/data/corpus-scoreboard.json">
                /data/corpus-scoreboard.json
              </a>
            </div>
            <div>
              generated_at · {board.generated_at}
              {board.pr ? (
                <>
                  {" · "}
                  <a className="underline hover:text-ink" href={board.pr} target="_blank" rel="noreferrer">
                    PR
                  </a>
                </>
              ) : null}
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 mb-10 font-mono text-[13px]">
            <div>
              <dt className="text-ink-dim text-[11px]">{t.cells}</dt>
              <dd className="text-ink">{board.corpus.parameter_cache_cells ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-ink-dim text-[11px]">{t.citations}</dt>
              <dd className="text-ink">{board.corpus.citations ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-ink-dim text-[11px]">{t.adm1}</dt>
              <dd className="text-ink">{board.corpus.adm1_point_cells ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-ink-dim text-[11px]">{t.sesnsp}</dt>
              <dd className="text-ink">{board.corpus.sesnsp_adm1_series_files ?? "—"}</dd>
            </div>
          </dl>

          <section className="mb-10">
            <h2 className="text-lg font-medium mb-3">{t.claim}</h2>
            <p className="font-mono text-[14px] text-ink border-t border-line pt-3">{board.ten_x_claim}</p>
          </section>

          {board.competitors?.verdict && (
            <section className="mb-10">
              <h2 className="text-lg font-medium mb-3">{t.competitors}</h2>
              <p className="text-[14px] text-ink-mute leading-relaxed border-t border-line pt-3">
                {board.competitors.verdict}
              </p>
            </section>
          )}

          <section className="mb-10">
            <h2 className="text-lg font-medium mb-3">{t.landed}</h2>
            <ul className="border-t border-line divide-y divide-line">
              {board.landed_this_wave.map((row) => (
                <li key={row.id} className="py-3">
                  <div className="font-mono text-[11px] text-ink-dim">{row.id}</div>
                  <div className="text-[14px] text-ink mt-0.5">{row.what}</div>
                  <div className="font-mono text-[11px] text-ink-mute mt-1">
                    {row.geos != null ? `${row.geos} ${t.geos}` : null}
                    {row.note ? `${row.geos != null ? " · " : ""}${row.note}` : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-medium mb-3">{t.blockers}</h2>
            <ul className="border-t border-line divide-y divide-line">
              {board.blockers_remaining.map((b) => (
                <li key={b} className="py-2.5 text-[14px] text-ink-mute">
                  {b}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </PageShell>
  );
}
