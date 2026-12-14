import { useEffect, useRef, useState } from "react";
import type { PrensaBlock, PrensaBrief } from "@/lib/prensa-content";
import { Inline } from "./Inline";

interface IndexEntry {
  id: string;
  label: string;
}

function indexOf(brief: PrensaBrief): IndexEntry[] {
  return [
    { id: brief.summary.id, label: brief.summary.heading },
    ...brief.sections.map((s) => ({ id: s.id, label: s.heading })),
    { id: brief.team.id, label: brief.team.heading },
    { id: brief.questions.id, label: brief.questions.heading },
    { id: brief.contact.id, label: brief.contact.heading },
  ];
}

/** Sticky section index (lg+), highlighted by scroll position. */
function SectionIndex({ entries }: { entries: IndexEntry[] }) {
  const [active, setActive] = useState(entries[0]?.id ?? "");
  useEffect(() => {
    const els = entries.map((e) => document.getElementById(e.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (obs) => {
        const vis = obs.filter((o) => o.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-15% 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [entries]);
  return (
    <nav aria-label="Secciones del documento" className="pr-index">
      <p className="pr-kicker">Contenido</p>
      <ol>
        {entries.map((e, i) => (
          <li key={e.id}>
            <a
              href={`#${e.id}`}
              aria-current={active === e.id ? "location" : undefined}
              className={active === e.id ? "is-active" : undefined}
            >
              <span className="pr-index-n" aria-hidden>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span>{e.label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Block({ block }: { block: PrensaBlock }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p className="pr-p">
          <Inline text={block.text} />
        </p>
      );
    case "bullets":
      return (
        <ul className="pr-bullets">
          {block.items.map((t) => (
            <li key={t}>
              <Inline text={t} />
            </li>
          ))}
        </ul>
      );
    case "numbered":
      return (
        <ol className="pr-numbered">
          {block.items.map((t, i) => (
            <li key={t}>
              <span className="pr-numbered-n" aria-hidden>
                {i + 1}
              </span>
              <p>
                <Inline text={t} />
              </p>
            </li>
          ))}
        </ol>
      );
    case "sub":
      return (
        <div className="pr-sub">
          <h3 className="pr-h3">
            <span className="pr-sub-n">{block.n}.</span> {block.heading}
          </h3>
          <ul className="pr-bullets">
            {block.items.map((t) => (
              <li key={t}>
                <Inline text={t} />
              </li>
            ))}
          </ul>
        </div>
      );
    case "callout":
      return (
        <p className="pr-callout">
          <Inline text={block.text} />
        </p>
      );
  }
}

export function PrensaBriefView({ brief, onPrint }: { brief: PrensaBrief; onPrint: () => void }) {
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const [entries] = useState(() => indexOf(brief));
  useEffect(() => {
    h1Ref.current?.focus({ preventScroll: true });
  }, []);
  const { team, questions, contact } = brief;

  return (
    <>
      <section className="pr-hero" aria-labelledby="pr-title">
        <div className="pr-wrap pr-hero-grid">
          <div className="pr-hero-main">
            <p className="pr-kicker pr-dateline">
              {brief.dateline.map((d, i) => (
                <span key={d}>
                  {i > 0 && <span aria-hidden> · </span>}
                  {d}
                </span>
              ))}
            </p>
            <h1 id="pr-title" ref={h1Ref} tabIndex={-1} className="pr-h1">
              {brief.title}
            </h1>
            <div id={brief.summary.id} className="pr-summary">
              <h2 className="pr-kicker pr-accent">{brief.summary.heading}</h2>
              <p className="pr-lede">
                <Inline text={brief.summary.body} />
              </p>
            </div>
          </div>
          <aside className="pr-hero-aside" aria-label="Distribución">
            <p className="pr-restriction">
              <Inline text={brief.restriction} />
            </p>
            <button type="button" onClick={onPrint} className="pr-button pr-button--ghost pr-noprint">
              Imprimir / Guardar PDF
            </button>
          </aside>
        </div>
      </section>

      <div className="pr-wrap pr-layout">
        <SectionIndex entries={entries} />
        <div className="pr-content">
          {brief.sections.map((s) => (
            <section key={s.id} id={s.id} className="pr-section" aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`} className="pr-h2">
                {s.heading}
              </h2>
              <div className="pr-prose">
                {s.blocks.map((b, i) => (
                  <Block key={i} block={b} />
                ))}
              </div>
            </section>
          ))}

          <section id={team.id} className="pr-section" aria-labelledby={`${team.id}-h`}>
            <h2 id={`${team.id}-h`} className="pr-h2">
              {team.heading}
            </h2>
            <h3 className="pr-kicker pr-group-title">{team.partnersHeading}</h3>
            <ul className="pr-cards">
              {team.partners.map((p) => (
                <li key={p.name} className="pr-card">
                  <h4 className="pr-card-name">{p.name}</h4>
                  <p className="pr-card-role">{p.role}</p>
                  <p className="pr-card-bio">{p.bio}</p>
                </li>
              ))}
            </ul>
            <h3 className="pr-kicker pr-group-title">{team.advisorsHeading}</h3>
            <ul className="pr-orgs">
              {team.advisors.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </section>

          <section id={questions.id} className="pr-section" aria-labelledby={`${questions.id}-h`}>
            <h2 id={`${questions.id}-h`} className="pr-h2">
              {questions.heading}
            </h2>
            <div className="pr-qgroups">
              {questions.groups.map((g) => (
                <div key={g.title} className="pr-qgroup">
                  <h3 className="pr-kicker pr-group-title">{g.title}</h3>
                  <ol className="pr-questions" start={g.items[0]?.n}>
                    {g.items.map((item) => (
                      <li key={item.n} value={item.n}>
                        <span className="pr-q-n" aria-hidden>
                          {item.n}
                        </span>
                        <p>{item.text}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </section>

          <section id={contact.id} className="pr-section" aria-labelledby={`${contact.id}-h`}>
            <h2 id={`${contact.id}-h`} className="pr-h2">
              {contact.heading}
            </h2>
            <div className="pr-contact">
              <p className="pr-contact-line">
                <span className="pr-contact-name">{contact.name}</span>
                <span aria-hidden className="pr-sep">·</span>
                <a href={`mailto:${contact.email}`} className="pr-link">
                  {contact.email}
                </a>
                <span aria-hidden className="pr-sep">·</span>
                <a href={`https://${contact.site}`} className="pr-link">
                  {contact.site}
                </a>
              </p>
              <p className="pr-sources">
                <em>{contact.sourcesNote}</em>
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
