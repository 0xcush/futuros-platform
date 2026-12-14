/**
 * /prensa/$slug · a confidential press brief (strategic pillar: Gobernanza y
 * Democracia, as public outreach).
 *
 * Password-gated per slug: a password unlocks an httpOnly cookie scoped to
 * /api/prensa and to that slug, and the brief is served by
 * GET /api/prensa/content behind it. Nothing of any brief lives in this
 * bundle: these files carry chrome strings only. Spanish only, outside the
 * login wall and the app chrome, noindex. See docs/plataforma/prensa.md.
 */
import { useEffect } from "react";
import { useParams } from "@tanstack/react-router";
import { PrensaBriefView } from "@/components/prensa/PrensaBriefView";
import { CONTACT_EMAIL, PrensaGate } from "@/components/prensa/PrensaGate";
import { usePrensa } from "@/components/prensa/usePrensa";
import "@/components/prensa/prensa.css";

const SITE = "https://futuros.xyz";

/** A confidential page: keep it out of search indexes while mounted. */
function useNoindex() {
  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
    }
    const prev = meta.getAttribute("content");
    meta.setAttribute("content", "noindex, nofollow");
    return () => {
      if (created) meta?.remove();
      else if (prev != null) meta?.setAttribute("content", prev);
    };
  }, []);
}

/** Spanish only, whatever the reader's app language is. */
function useSpanishDocument() {
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.getAttribute("lang");
    html.setAttribute("lang", "es");
    return () => {
      if (prev) html.setAttribute("lang", prev);
    };
  }, []);
}

function Header({ onLock }: { onLock?: () => void }) {
  return (
    <header className="pr-header">
      <div className="pr-wrap pr-header-row">
        <a href={SITE} className="pr-wordmark" aria-label="Futuros, ir a futuros.xyz">
          Futuros
        </a>
        <div className="pr-header-tools pr-noprint">
          {onLock && (
            <>
              <span className="pr-kicker pr-header-label">Documento confidencial</span>
              <button type="button" onClick={onLock} className="pr-textbutton">
                Salir
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function PrensaPage() {
  const { slug } = useParams({ strict: false }) as { slug?: string };
  const { state, unlock, lock } = usePrensa(slug ?? "");
  useNoindex();
  useSpanishDocument();

  const brief = state.view === "page" ? state.brief : null;

  return (
    // data-ph-mask: session recordings mask the brief text on this page.
    <div className="pr-root" lang="es" data-ph-mask>
      {brief && (
        <div className="pr-band" role="note">
          <div className="pr-wrap">{brief.band}</div>
        </div>
      )}
      <Header onLock={brief ? () => void lock() : undefined} />

      {(state.view === "checking" || state.view === "loading") && (
        <main className="pr-gate" aria-busy>
          <p className="pr-wrap pr-status" role="status">
            {state.view === "loading" ? "Abriendo el documento…" : "Comprobando el acceso…"}
          </p>
        </main>
      )}

      {state.view === "notfound" && (
        <main className="pr-gate">
          <div className="pr-wrap pr-notfound">
            <h1 className="pr-gate-title">Documento no encontrado</h1>
            <p className="pr-p">
              Revisa el enlace que recibiste o escribe a{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="pr-link">
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </div>
        </main>
      )}

      {state.view === "gate" && (
        <PrensaGate preparedFor={state.preparedFor} busy={state.busy} message={state.message} onUnlock={(pw) => void unlock(pw)} />
      )}

      {brief && (
        <main>
          <PrensaBriefView brief={brief} onPrint={() => window.print()} />
        </main>
      )}

      <footer className="pr-footer">
        <div className="pr-wrap">
          {brief ? (
            <p className="pr-notice">{brief.notice}</p>
          ) : (
            <p className="pr-footer-meta">
              <a href={SITE} className="pr-link">
                futuros.xyz
              </a>
            </p>
          )}
        </div>
      </footer>
    </div>
  );
}
