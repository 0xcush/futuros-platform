/**
 * /investigacion · the Futuros Institute invitation (strategic pillars:
 * Gobernanza y Democracia, Inteligencia de Frontera).
 *
 * A soft gate: a shared password unlocks an httpOnly cookie scoped to
 * /api/investigacion, and the program text is served by
 * GET /api/investigacion/content behind it. Nothing of the program lives in
 * this bundle: these files carry chrome strings (src/i18n/*\/routes-instituto.json)
 * and geometry only. State machine: src/components/instituto/useInstituto.ts.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { TopNav } from "@/components/TopNav";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useAuthStore } from "@/auth/session-store";
import type { InstitutoContent, InstitutoLang } from "@/lib/instituto-content";
import { CeremonyRing } from "@/components/instituto/CeremonyRing";
import { CornerFrame } from "@/components/instituto/CornerFrame";
import { CycleStrip } from "@/components/instituto/CycleStrip";
import { Flywheel } from "@/components/instituto/FlywheelRing";
import { GapGauge } from "@/components/instituto/GapGauge";
import { GATE_MESSAGE, GateForm } from "@/components/instituto/GateForm";
import { GridField } from "@/components/instituto/GridField";
import { IntakeForm } from "@/components/instituto/IntakeForm";
import { createSubmitter, type Submitter } from "@/components/instituto/intake-submit";
import { ThemeList, ThemeRing } from "@/components/instituto/ThemeRing";
import { TimelineAxis } from "@/components/instituto/TimelineAxis";
import { useInstituto } from "@/components/instituto/useInstituto";
import { useMedia } from "@/components/instituto/useScrollStep";
import {
  CLOSING_MS,
  REDUCED_FADE_MS,
  intakeFromStored,
  markedThemes,
  toggleInterest,
  type InstState,
} from "@/components/instituto/state";
import { emptyFormState, type FormState } from "@server/research-intake/ia-research-intake";
import "@/styles/instituto.css";

/** v3 intake draft; the former join-form draft key (futuros_inv_draft) is dropped on load. */
const DRAFT_KEY = "futuros_inv_intake_draft";
const LEGACY_DRAFT_KEY = "futuros_inv_draft";
const MISSING_ARC = 9;

const SECTIONS = [
  { id: "proposito", n: "I", key: "instituto.ui.section_purpose" },
  { id: "brecha", n: "II", key: "instituto.ui.section_gap" },
  { id: "temas", n: "III", key: "instituto.ui.section_themes" },
  { id: "volante", n: "IV", key: "instituto.ui.section_flywheel" },
  { id: "ciclo", n: "V", key: "instituto.ui.section_cycle" },
  { id: "calendario", n: "VI", key: "instituto.ui.section_calendar" },
  { id: "tu-lugar", n: "VII", key: "instituto.ui.section_join" },
] as const;

function readDraft(): unknown {
  try {
    sessionStorage.removeItem(LEGACY_DRAFT_KEY);
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeDraft(d: FormState | null): void {
  try {
    if (d) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* private mode or quota: the draft simply does not survive a reload */
  }
}

/** A private invitation: keep it out of search indexes while mounted. */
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

/** One opacity fade via WAAPI: the global reduced-motion CSS zeroes CSS animations, not this. */
function useFadeIn<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!active || !el || typeof el.animate !== "function") return;
    const a = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_FADE_MS, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
    return () => a.cancel();
  }, [active]);
  return ref;
}

/** Title with its emphasised word wrapped, matched case-insensitively. */
function Emphasis({ title, word }: { title: string; word: string }) {
  const i = word ? title.toLowerCase().indexOf(word.toLowerCase()) : -1;
  if (i < 0) return <>{title}</>;
  return (
    <>
      {title.slice(0, i)}
      <em className="inst-em">{title.slice(i, i + word.length)}</em>
      {title.slice(i + word.length)}
    </>
  );
}

function SectionHead({ id, kicker, title, children }: { id: string; kicker: string; title: string; children?: ReactNode }) {
  return (
    <header className="inst-head">
      <div className="kicker inst-accent">{kicker}</div>
      <h2 id={id} className="inst-h2">
        {title}
      </h2>
      {children}
    </header>
  );
}

function sectionKicker(t: (k: string) => string, index: number): string {
  const s = SECTIONS[index]!;
  return `${s.n} · ${t(s.key)}`;
}

/** Scroll-spy rail (lg+), after como-funciona's stage rail. */
function SectionRail() {
  const t = useT();
  const [active, setActive] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return (
    <nav aria-label={t("instituto.ui.sections")} className="inst-rail">
      <ol>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} aria-current={active === s.id ? "location" : undefined} className={active === s.id ? "is-active" : undefined}>
              <span className="inst-rail-n">{s.n}</span>
              <span className="inst-rail-label">{t(s.key)}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Footer({ authed, unlocked, onLock }: { authed: boolean; unlocked: boolean; onLock: () => void }) {
  const t = useT();
  return (
    <footer className="inst-footer">
      <div className="inst-wrap inst-footer-row">
        <p className="inst-footer-text">{t("instituto.ui.footer")}</p>
        <div className="inst-footer-tools">
          <LanguageSwitcher />
          {authed && (
            <Link to="/investigacion/biblioteca" className="inst-link tap-target">
              {t("instituto.ui.library")}
            </Link>
          )}
          {unlocked && (
            <button type="button" onClick={onLock} className="inst-link tap-target">
              {t("instituto.ui.logout")}
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}

function Gate({ state, authed, onUnlock }: { state: InstState; authed: boolean; onUnlock: (pw: string) => void }) {
  const t = useT();
  const message = state.message
    ? t(GATE_MESSAGE[state.message])
    : !state.available
      ? t("instituto.gate.error.unavailable")
      : null;
  return (
    <main className="inst-gate">
      <GridField />
      <div className="inst-wrap inst-gate-grid">
        <div className="inst-gate-copy">
          <div className="kicker inst-accent">{t("instituto.gate.kicker")}</div>
          <h1 className="inst-h1">{t("instituto.gate.title")}</h1>
          <p className="inst-lede">{t("instituto.gate.lede")}</p>
          <GateForm onSubmit={onUnlock} busy={state.busy} message={message} autoFocus />
          {authed && (
            <Link to="/investigacion/biblioteca" className="inst-link inst-gate-library tap-target">
              {t("instituto.gate.library")}
            </Link>
          )}
        </div>
        <CornerFrame className="inst-gate-ring">
          <CeremonyRing phase="closed" tone="dark" />
        </CornerFrame>
      </div>
    </main>
  );
}

function Ceremony({ state, onSkip }: { state: InstState; onSkip: () => void }) {
  const t = useT();
  const skipRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    skipRef.current?.focus({ preventScroll: true });
    // Esc and Enter skip; so do the scroll gestures and scroll keys. A window
    // `scroll` listener is avoided on purpose: the gate unmounting can clamp
    // the scroll position and fire one, which would skip a ceremony nobody asked to skip.
    const SKIP_KEYS = new Set(["Escape", "Enter", " ", "PageDown", "PageUp", "ArrowDown", "ArrowUp", "End", "Home"]);
    const onKey = (e: KeyboardEvent) => {
      if (SKIP_KEYS.has(e.key)) {
        e.preventDefault();
        onSkip();
      }
    };
    const opts = { passive: true } as const;
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onSkip, opts);
    window.addEventListener("touchmove", onSkip, opts);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onSkip);
      window.removeEventListener("touchmove", onSkip);
    };
  }, [onSkip]);

  const live =
    state.phase === "accepted"
      ? t("instituto.ceremony.granted")
      : state.phase === "welcome"
        ? `${t("instituto.ceremony.welcome")} ${t("instituto.ceremony.agenda")}`
        : "";

  return (
    <div className={`inst-ceremony is-${state.phase}`} data-theme="dark" onClick={onSkip}>
      <GridField />
      <button
        ref={skipRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSkip();
        }}
        className="inst-skip inst-link tap-target"
      >
        {t("instituto.ceremony.skip")} <span aria-hidden>→</span>
      </button>
      <div className="inst-ceremony-stage">
        <CeremonyRing phase={state.phase} mode={state.mode} tone="dark" className="inst-ceremony-ring" />
        <div className="inst-ceremony-text">
          <p className="inst-beat inst-beat--granted kicker">{t("instituto.ceremony.granted")}</p>
          <p className="inst-beat inst-beat--welcome">
            <span className="inst-ceremony-welcome">{t("instituto.ceremony.welcome")}</span>
            <span className="inst-ceremony-agenda">{t("instituto.ceremony.agenda")}</span>
          </p>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </div>
  );
}

function Skeleton({ late, onRetry }: { late: boolean; onRetry: () => void }) {
  const t = useT();
  return (
    <section className="inst-purpose" aria-busy={!late}>
      <div className="inst-sky" data-theme="dark">
        <div className="inst-wrap inst-sky-grid">
          <div>
            <div className="inst-skel inst-skel--kicker" />
            <div className="inst-skel inst-skel--title" />
            <div className="inst-skel inst-skel--title is-short" />
            <p className="kicker inst-skel-status" role="status">
              {late ? t("instituto.ceremony.late") : t("instituto.ceremony.loading")}
            </p>
            {late && (
              <button type="button" onClick={onRetry} className="inst-cta tap-target">
                {t("instituto.ceremony.retry")}
              </button>
            )}
          </div>
          <CornerFrame className="inst-hero-ring">
            <CeremonyRing phase="welcome" mode="reduced" tone="dark" />
          </CornerFrame>
        </div>
      </div>
    </section>
  );
}

function Program({
  content,
  lang,
  reduced,
  state,
  h1Ref,
  draft,
  setDraft,
  inst,
  submitter,
}: {
  content: InstitutoContent;
  lang: InstitutoLang;
  reduced: boolean;
  state: InstState;
  h1Ref: React.RefObject<HTMLHeadingElement | null>;
  draft: FormState;
  setDraft: (update: (d: FormState) => FormState) => void;
  inst: ReturnType<typeof useInstituto>;
  submitter: Submitter;
}) {
  const t = useT();
  const [activeTheme, setActiveTheme] = useState<number | null>(null);
  const [closed, setClosed] = useState(false);
  const closingRef = useRef<HTMLHeadingElement>(null);
  const { program, gap, themes, flywheel, cycle, timeline, join } = content;
  const receipt = state.receipt;
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), [lang]);

  // The closing beat runs ~1.2 s on the ring, then the closing words appear.
  useEffect(() => {
    if (!receipt) return;
    if (reduced) {
      setClosed(true);
      return;
    }
    const id = window.setTimeout(() => setClosed(true), CLOSING_MS);
    return () => window.clearTimeout(id);
  }, [receipt, reduced]);

  useEffect(() => {
    if (closed) closingRef.current?.focus({ preventScroll: true });
  }, [closed]);

  // Only reached on 200 persisted:true (new row or a duplicate of this session's id).
  const onSaved = () => {
    const themesSent = markedThemes(draft);
    writeDraft(null);
    setDraft(() => emptyFormState());
    inst.joined({ date: new Date().toISOString().slice(0, 10), themes: themesSent });
  };

  const selected = markedThemes(draft);
  const ringSelected = receipt ? receipt.themes : selected;
  const receiptDate = receipt ? dateFmt.format(new Date(`${receipt.date}T12:00:00Z`)) : "";

  return (
    <>
      <section id="proposito" className="inst-purpose" aria-labelledby="inst-h1">
        <div className="inst-sky" data-theme="dark">
          <GridField />
          <div className="inst-wrap inst-sky-grid">
            <div className="inst-sky-copy">
              <div className="kicker inst-accent">{program.kicker}</div>
              <h1 id="inst-h1" ref={h1Ref} tabIndex={-1} className="inst-h1">
                <Emphasis title={program.title} word={program.titleEmphasis} />
              </h1>
            </div>
            <CornerFrame className="inst-hero-ring">
              <CeremonyRing phase="welcome" mode="reduced" tone="dark" />
            </CornerFrame>
          </div>
          <div className="inst-horizon" aria-hidden />
        </div>
        <div className="inst-wrap inst-ground">
          <p className="inst-lede">{program.lede}</p>
          <ul className="inst-meta">
            {program.meta.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <a href="#tu-lugar" className="inst-cta tap-target">
            {t("instituto.ui.join_cta")} <span aria-hidden>→</span>
          </a>
        </div>
      </section>

      <section id="brecha" className="inst-section" aria-labelledby="inst-h-gap">
        <div className="inst-wrap inst-split">
          <SectionHead id="inst-h-gap" kicker={gap.kicker || sectionKicker(t, 1)} title={gap.title}>
            <p className="inst-body inst-measure">{gap.body}</p>
          </SectionHead>
          <GapGauge gap={gap} lang={lang} />
        </div>
      </section>

      <section id="temas" className="inst-section" aria-labelledby="inst-h-themes">
        <div className="inst-wrap">
          <SectionHead id="inst-h-themes" kicker={sectionKicker(t, 2)} title={themes.title} />
          <div className="inst-themes">
            <div className="inst-themes-ring">
              <ThemeRing themes={themes} selected={selected} active={activeTheme} />
            </div>
            <ThemeList
              themes={themes}
              selected={selected}
              onActive={setActiveTheme}
              onToggle={(n) => setDraft((d) => toggleInterest(d, n))}
            />
          </div>
        </div>
      </section>

      <section id="volante" className="inst-section" aria-labelledby="inst-h-fly">
        <div className="inst-wrap">
          <SectionHead id="inst-h-fly" kicker={sectionKicker(t, 3)} title={flywheel.title} />
          <Flywheel flywheel={flywheel} reduced={reduced} />
        </div>
      </section>

      <section id="ciclo" className="inst-section" aria-labelledby="inst-h-cycle">
        <div className="inst-wrap">
          <SectionHead id="inst-h-cycle" kicker={sectionKicker(t, 4)} title={cycle.title} />
          <CycleStrip cycle={cycle} />
        </div>
      </section>

      <section id="calendario" className="inst-section" aria-labelledby="inst-h-cal">
        <div className="inst-wrap">
          <SectionHead id="inst-h-cal" kicker={sectionKicker(t, 5)} title={timeline.title} />
          <TimelineAxis timeline={timeline} lang={lang} />
        </div>
      </section>

      <section id="tu-lugar" className="inst-section inst-join-section" data-theme="dark" aria-labelledby="inst-h-join">
        <GridField />
        <div className="inst-wrap inst-join-grid">
          <div className="inst-join-aside">
            <SectionHead id="inst-h-join" kicker={join.kicker || sectionKicker(t, 6)} title={join.title} />
            <CornerFrame className="inst-join-ring">
              <CeremonyRing
                phase={state.phase === "whole" ? "whole" : "welcome"}
                mode={reduced ? "reduced" : "full"}
                tone="dark"
                selected={ringSelected}
                missing={MISSING_ARC}
                youLabel={t("instituto.ceremony.you")}
              />
            </CornerFrame>
          </div>
          <div className="inst-join-main">
            {receipt && closed ? (
              <div className="inst-closing" aria-live="polite">
                <h3 ref={closingRef} tabIndex={-1} className="inst-h2">
                  {join.closingTitle}
                </h3>
                <p className="inst-lede">{join.closingBody}</p>
                <p className="kicker inst-accent">
                  {t(receipt.themes.length === 1 ? "instituto.ceremony.receipt_one" : "instituto.ceremony.receipt_other", {
                    date: receiptDate,
                    n: receipt.themes.length,
                  })}
                </p>
              </div>
            ) : receipt ? (
              <div className="inst-closing is-pending" aria-hidden />
            ) : (
              <IntakeForm
                themes={themes.items}
                form={draft}
                setForm={setDraft}
                lang={lang}
                submitter={submitter}
                reauth={inst.reauth}
                onSaved={onSaved}
              />
            )}
          </div>
        </div>
      </section>
    </>
  );
}

export function InstitutoPage() {
  const t = useT();
  const { lang } = useLang();
  const inst = useInstituto(lang);
  const { state, content, reduced } = inst;
  const authed = useAuthStore((s) => s.status) === "authed";
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const focusH1 = useRef(false);
  const prevView = useRef(state.view);
  const [draft, setDraftState] = useState<FormState>(() => intakeFromStored(readDraft()));
  // One submitter per page session: its submission_id is reused on every retry of
  // one intake and replaced right after a save, so a later intake in this session
  // (another person, after Salir, after a relock) never reuses a stored id.
  const [submitter] = useState<Submitter>(() => createSubmitter({ fetch: (input, init) => fetch(input, init) }));
  const wide = useMedia("(min-width: 640px)");
  const fadeRef = useFadeIn<HTMLDivElement>(state.view === "page" && state.mode === "reduced");

  useNoindex();

  // This path skips the root auth guard, so the session (for the library link) loads here.
  useEffect(() => {
    void useAuthStore.getState().ensureLoaded();
  }, []);

  useEffect(() => {
    if (state.receipt) return;
    writeDraft(draft);
  }, [draft, state.receipt]);

  // Leaving the ceremony (or a reduced-motion unlock) hands focus to the H1.
  useEffect(() => {
    if (state.view === "page" && (prevView.current === "ceremony" || prevView.current === "gate")) {
      focusH1.current = true;
      window.scrollTo({ top: 0 });
    }
    prevView.current = state.view;
  }, [state.view]);
  useEffect(() => {
    if (focusH1.current && state.view === "page" && content && h1Ref.current) {
      focusH1.current = false;
      h1Ref.current.focus({ preventScroll: true });
    }
  }, [state.view, content]);

  const setDraft = (update: (d: FormState) => FormState) => setDraftState(update);
  const unlocked = state.view === "page" || state.view === "ceremony";
  const dark = state.view !== "page";

  return (
    // data-ph-mask: session recordings mask the gated program text on this page.
    <div className={`inst-root min-h-svh${dark ? " inst-dark" : ""}`} data-theme={dark ? "dark" : undefined} data-ph-mask>
      <div className="inst-topbar" data-theme="dark">
        {/* Below sm TopNav hides the wordmark whenever a crumb is passed, so on
            phones the label rides in `extras` and the wordmark stays. */}
        <TopNav
          crumb={wide ? t("instituto.ui.crumb") : undefined}
          extras={wide ? undefined : <span className="kicker text-[var(--ink-2)]">{t("instituto.ui.crumb")}</span>}
          hideNav
          hideTools
          hideLive
        />
      </div>

      {state.view === "checking" && (
        <main className="inst-gate" aria-busy>
          <p className="sr-only" role="status">
            {t("instituto.gate.checking")}
          </p>
        </main>
      )}

      {state.view === "gate" && <Gate state={state} authed={authed} onUnlock={(pw) => void inst.unlock(pw)} />}

      {state.view === "ceremony" && <Ceremony state={state} onSkip={inst.skip} />}

      {state.view === "page" && (
        <div ref={fadeRef} className={`inst-page${state.mode === "reduced" ? "" : " inst-page--in"}`}>
          <SectionRail />
          <main>
            {content ? (
              <Program
                content={content}
                lang={lang}
                reduced={reduced}
                state={state}
                h1Ref={h1Ref}
                draft={draft}
                setDraft={setDraft}
                inst={inst}
                submitter={submitter}
              />
            ) : (
              <Skeleton late={state.content === "late" || state.content === "error"} onRetry={() => void inst.retry()} />
            )}
          </main>
        </div>
      )}

      {state.view !== "checking" && state.view !== "ceremony" && (
        <Footer authed={authed} unlocked={unlocked} onLock={() => void inst.lock()} />
      )}
    </div>
  );
}
