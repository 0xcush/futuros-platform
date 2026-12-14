import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useCitationsOptional } from "./CitationDrawer";
import { useSourceTraceOptional } from "../SourceTrace";
import {
  deepLinkFor,
  inferSourceKey,
  internalChipLabel,
  isExternalCitationId,
  isGenericSourceKey,
  sourceFor,
} from "../../lib/source-registry";
import { linkGradeFor, type CitationLinkGrade } from "../../lib/cite-link-grade";
import type { Citation } from "../../types/parameter";
import { useSourceFreshness } from "../../lib/source-freshness";
import { track } from "@/lib/analytics";
import { useT } from "@/i18n/I18nProvider";

/** The traced figure a citation backs — the number as the page renders it, plus
 *  whatever the call site knows about it. Fills the popover's snapshot and the
 *  provenance drawer's value block. Absent for prose citations. */
export interface CitedFigure {
  /** The figure exactly as rendered ("67,3", "45.7", "US$1.2M"). */
  value: string;
  /** Unit, only when it is NOT already part of `value` (else it prints twice). */
  unit?: string;
  /** Geography label or ISO3 the figure describes. */
  geography?: string;
  /** Human label of what the number is ("Esperanza de vida"). */
  label?: string;
}

export interface CiteView {
  id: string;
  dangling: boolean;
  unresolved: boolean;
  external: boolean;
  drawerOnly: boolean;
  /** How specific a link this citation can honestly offer. A "portal" grade
   *  (homepage-only reconstruction) routes the click to the drawer instead of
   *  presenting a landing page as the record link. */
  linkGrade: CitationLinkGrade;
  yr?: number;
  url?: string;
  title: string;
  publisher: string;
  label: string;
  cite: Citation | null;
}

type CiteT = (key: string, vars?: Record<string, string | number>) => string;
type CiteRegistry = { resolve: (id: string) => Citation | undefined } | null | undefined;

/**
 * Resolve the fields the hover card prints. Exported so tests can pin the
 * tooltip content without mounting the portal.
 */
export function resolveCiteView(
  id: string,
  year: number | undefined,
  strict: boolean | undefined,
  citations: CiteRegistry,
  t: CiteT,
): CiteView {
  const resolved = citations?.resolve(id) ?? null;
  // Replayable provenance (letter F): never invent a syntheticCitation chip.
  // Missing catalog record → dangling/unresolved; the figure does not get a
  // plausible-looking empty retrieved_at fallback.
  const dangling = Boolean(!resolved);
  const cite: Citation | null = resolved;
  const meta = sourceFor(id);
  const key = inferSourceKey(id);
  const unresolved = !resolved || key === "UNKNOWN";
  const external = isExternalCitationId(id);
  const resolvedSource = resolved?.source?.trim() ?? "";
  const preferRecord = !external && isGenericSourceKey(key) && resolvedSource !== "";
  const yr = year ?? cite?.year;
  const url = !resolved ? undefined : cite?.url || deepLinkFor(id);
  // Dangling views floor to "portal": without a record there is nothing a
  // consumer may present as a specific link, whatever the bucket's template.
  const linkGrade = resolved ? linkGradeFor(id, cite?.url) : "portal";
  const title = !resolved
    ? t("components-citations-CiteRef.dangling_title")
    : cite?.title || (preferRecord ? resolvedSource : meta.full);
  const publisher = external
    ? cite?.source || meta.full
    : preferRecord
      ? resolvedSource
      : meta.full;
  const label = external
    ? (cite?.source || meta.acronym).slice(0, 22)
    : internalChipLabel(id, resolved?.source);
  // A portal-grade link (no URL of its own, and the registry can only
  // reconstruct a landing page) opens the provenance drawer, never a homepage
  // in a new tab.
  const drawerOnly = !dangling && (unresolved || !url || url === "#" || linkGrade === "portal");
  return { id, dangling, unresolved, external, drawerOnly, linkGrade, yr, url, title, publisher, label, cite };
}

/**
 * <CiteRef/> — the one citation reference used across the whole platform.
 *
 * The cited STAT or PHRASE is the link: a light underline under those words,
 * never a `[CEPAL]` / `[WB]` chip after the number. Hover (desktop) or focus /
 * tap (the same trigger) opens the provenance card; click opens the source.
 *
 * The underline carries the provenance code (blue solid = Futuros corpus, gold
 * dashed = outside it, dotted = no external page to open) so the signal costs
 * the reader no reading flow.
 *
 * `children` is the underlined body. Without children there is nothing to
 * attach the citation to, so the marker renders nothing — no fallback chip.
 * When one span is backed by several sources, pass `ids`; the card lists them
 * in order (the first id is the click / deep-link target).
 *
 * Resolution order for the citation record: the in-memory registry (real
 * citations.json record, with the human title + retrieval date) → a synthetic
 * record reconstructed from the source registry by id alone. So a marker renders
 * fully even on a surface that never registered the payload (embeds, widgets).
 *
 * `strict` opts a surface out of the synthetic fallback: when the caller KNOWS
 * its payload's citations were registered (e.g. ParameterPage blocks), an id
 * that fails registry resolution is a dangling reference — the narrative points
 * at a record that no longer exists in the payload. Fabricating a synthetic
 * record there would present a made-up title/URL/vintage as evidence, so the
 * marker renders unlinked instead, and the hover card says the record is
 * unavailable.
 */
export function CiteRef({
  id,
  ids,
  year,
  className,
  strict,
  figure,
  children,
}: {
  /** citation_id — anchor into citations.json + the source registry. */
  id: string;
  /** Extra sources for the same span; listed in the same tooltip. */
  ids?: string[];
  /** Optional vintage override (else inferred from the record / id). */
  year?: number;
  className?: string;
  /** The surface registers its payload's citations → an unresolved id is a
   *  dangling reference; render an unlinked marker, never a synthetic record. */
  strict?: boolean;
  /** The figure this citation backs — powers the popover snapshot and the
   *  drawer's value block. Omit for prose citations. */
  figure?: CitedFigure;
  /** The underlined body (the figure or the cited phrase). Required — without
   *  it there is no chip fallback. */
  children?: ReactNode;
}) {
  const citations = useCitationsOptional();
  const trace = useSourceTraceOptional();
  const t = useT();
  const allIds = (ids?.length ? ids : [id]).filter(Boolean);
  const primaryId = allIds[0] ?? id;
  const view = resolveCiteView(primaryId, year, strict, citations, t);
  const extras = allIds.slice(1).map((extraId) => resolveCiteView(extraId, undefined, strict, citations, t));
  const { dangling, unresolved, external, drawerOnly, yr, url, title, publisher, label, cite } = view;

  const triggerRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [openCard, setOpenCard] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const cardId = useId();

  const clearHide = useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: r.left, top: r.bottom + 6 });
  }, []);

  const show = useCallback(() => {
    clearHide();
    place();
    setOpenCard(true);
  }, [clearHide, place]);

  const scheduleHide = useCallback(() => {
    clearHide();
    hideTimer.current = setTimeout(() => setOpenCard(false), 140);
  }, [clearHide]);

  useLayoutEffect(() => {
    if (!openCard) return;
    const el = triggerRef.current;
    const card = cardRef.current;
    if (!el || !card) return;
    const r = el.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const margin = 8;
    let left = r.left;
    if (left + box.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - box.width - margin);
    }
    left = Math.max(margin, left);
    let top = r.bottom + 6;
    if (top + box.height > window.innerHeight - margin && r.top - box.height - 6 > margin) {
      top = r.top - box.height - 6;
    }
    setPos((p) => (p.left === left && p.top === top ? p : { left, top }));
  }, [openCard]);

  useEffect(() => {
    if (!openCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenCard(false);
    };
    const onScroll = () => setOpenCard(false);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [openCard]);

  useEffect(() => () => clearHide(), [clearHide]);

  const fireTrack = useCallback(() => {
    track("source_click", { citation: primaryId, source: cite?.source ?? publisher, year: yr });
  }, [primaryId, cite?.source, publisher, yr]);

  const openDrawer = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      fireTrack();
      trace?.open({
        citationId: primaryId,
        value: figure?.value ?? "",
        unit: figure?.unit,
        geography: figure?.geography,
        year: yr,
        label: figure?.label ?? cite?.title,
      });
    },
    [
      fireTrack,
      trace,
      primaryId,
      yr,
      cite?.title,
      figure?.value,
      figure?.unit,
      figure?.geography,
      figure?.label,
    ],
  );

  // No children → nothing to underline. Never fall back to a [SOURCE] chip.
  if (children == null) return null;

  const markerClass = [
    "cite-ref",
    "cite-ref--inline",
    external ? "cite-ref--external" : "",
    unresolved ? "cite-ref--unresolved" : "",
    dangling ? "cite-ref--dangling" : "",
    !dangling && drawerOnly ? "cite-ref--drawer" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const sourceAria = dangling
    ? `${label}: ${title}`
    : external
      ? t("components-citations-CiteRef.aria_external", { title })
      : unresolved
        ? t("components-citations-CiteRef.aria_cite_unresolved", { label, title })
        : t("components-citations-CiteRef.aria_cite", { label, title });
  const extraAria = extras.map((x) => x.title).filter(Boolean).join("; ");
  const ariaLabel =
    figure?.value
      ? `${figure.value}${figure.unit ? ` ${figure.unit}` : ""} — ${sourceAria}${extraAria ? `; ${extraAria}` : ""}`
      : extraAria
        ? `${sourceAria}; ${extraAria}`
        : sourceAria;

  const hoverHandlers = {
    onMouseEnter: show,
    onMouseLeave: scheduleHide,
    onFocus: show,
    onBlur: scheduleHide,
  };

  const card =
    openCard && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={cardRef}
            id={cardId}
            role="tooltip"
            className="cite-card"
            style={{ left: pos.left, top: pos.top }}
            onMouseEnter={clearHide}
            onMouseLeave={scheduleHide}
          >
            <CiteCardSource view={view} t={t} openDrawer={openDrawer} fireTrack={fireTrack} />
            {extras.map((extra) => (
              <div key={extra.id} className="cite-card__more">
                <CiteCardSource
                  view={extra}
                  t={t}
                  openDrawer={openDrawer}
                  fireTrack={fireTrack}
                />
              </div>
            ))}
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <a
        ref={triggerRef as React.RefObject<HTMLAnchorElement>}
        href={dangling || drawerOnly ? undefined : url}
        onClick={dangling ? (e) => e.preventDefault() : drawerOnly ? openDrawer : fireTrack}
        target={dangling || drawerOnly ? undefined : "_blank"}
        rel="noopener noreferrer"
        role={dangling ? undefined : drawerOnly ? "button" : undefined}
        tabIndex={0}
        className={markerClass}
        aria-label={ariaLabel}
        aria-describedby={openCard ? cardId : undefined}
        {...hoverHandlers}
      >
        {children}
      </a>
      {card}
    </>
  );
}

function CiteCardSource({
  view,
  t,
  openDrawer,
  fireTrack,
}: {
  view: CiteView;
  t: CiteT;
  openDrawer: (e: React.MouseEvent) => void;
  fireTrack: () => void;
}) {
  const { dangling, external, drawerOnly, linkGrade, yr, url, title, publisher, cite } = view;
  // Freshness stamp: the citation's own retrieval date, else the source-level
  // last_refreshed from the ledger. Both are harvest dates ("consultado") —
  // absent for external/dangling ids rather than fabricated.
  const ledger = useSourceFreshness(dangling || external ? undefined : view.id);
  const consulted = dangling || external ? "" : (cite?.retrieved_at || ledger?.last_refreshed || "").slice(0, 10);
  if (dangling) {
    return (
      <>
        <div className="cite-card__title">{title}</div>
        <div className="cite-card__meta">{publisher}</div>
      </>
    );
  }
  return (
    <>
      <a
        href={drawerOnly ? undefined : url}
        onClick={drawerOnly ? openDrawer : fireTrack}
        target={drawerOnly ? undefined : "_blank"}
        rel="noopener noreferrer"
        className="cite-card__title"
      >
        <span className="cite-card__quote">{title}</span>
        {!drawerOnly && <span aria-hidden className="cite-card__out"> ↗</span>}
      </a>
      <div className="cite-card__meta">
        {external && (
          <span className="cite-card__tag">
            {t("components-citations-CiteRef.external_tag")} ·{" "}
          </span>
        )}
        {publisher}
        {yr ? ` · ${yr}` : ""}
      </div>
      {consulted && (
        <div className="cite-card__meta">
          {t("components-citations-CiteRef.retrieved")} {consulted}
        </div>
      )}
      {drawerOnly && (
        <div className="cite-card__hint">
          {linkGrade === "portal"
            ? t("components-citations-CiteRef.portal_hint")
            : t("components-citations-CiteRef.drawer_hint")}
        </div>
      )}
    </>
  );
}
