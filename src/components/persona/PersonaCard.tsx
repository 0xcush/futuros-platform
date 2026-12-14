import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type {
  PersonaIndexEntry,
  PersonaShadowIndexEntry,
} from "@/types/persona-profile";
import { countryName, paramAbbrev } from "@/lib/localize-geo";
import { EngagementChip } from "./EngagementChip";
import {
  fmtMandate,
  isStale,
  readinessBand,
  BAND_BG_CLASS,
} from "@/lib/shadow-store";
import { usePersonaCompareStore } from "@/store/personaCompareStore";
import { usePersonaImages } from "@/lib/queries";
import { useLang, useT } from "@/i18n/I18nProvider";

interface Props {
  entry: PersonaIndexEntry;
  shadow?: PersonaShadowIndexEntry | null;
}

export function PersonaCard({ entry, shadow }: Props) {
  const t = useT();
  const { lang } = useLang();
  // Out-of-roster ISO3s (Barbados, the Bahamas, one US-based profile) resolve
  // through EXTRA_COUNTRY_NAMES; the code itself is the last resort so a card
  // never reads "BRB" the way it did before.
  const country = countryName(entry.iso3, lang) || entry.iso3;
  const flag = entry.multilateral ? "◎" : "▣";
  const layerLabel = `L${entry.layer}`;
  const compareIds = usePersonaCompareStore((s) => s.ids);
  const toggleCompare = usePersonaCompareStore((s) => s.toggle);
  const inCompare = compareIds.includes(entry.id);
  const { data: imageManifest } = usePersonaImages();
  const imageSrc = (() => {
    const img = imageManifest?.entries?.[entry.id];
    if (!img || (img.status !== "ok" && img.status !== "cached")) return null;
    if (!img.src) return null;
    return `/${img.src}`;
  })();

  const r = shadow?.readiness;
  const band = r != null ? readinessBand(r) : null;
  const stale = shadow ? isStale(shadow.computed_at) : true;

  return (
    <div className="relative bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors">
      {/* compare toggle — 44×44 hit area on mobile via tap-target wrapper,
          visible chip stays 20×20 (density). */}
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleCompare(entry.id);
        }}
        title={inCompare ? t("components-persona-PersonaCard.compare_remove") : t("components-persona-PersonaCard.compare_add")}
        aria-label={inCompare ? t("components-persona-PersonaCard.compare_remove") : t("components-persona-PersonaCard.compare_add")}
        aria-pressed={inCompare}
        className="tap-target absolute top-0 right-0 z-10"
      >
        <span
          aria-hidden
          className={`w-5 h-5 rounded-[2px] border text-[10px] font-mono leading-none flex items-center justify-center transition-colors ${
            inCompare
              ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-contrast)]"
              : "border-[var(--hairline)] text-[var(--ink-3)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          }`}
        >
          {inCompare ? "✓" : "+"}
        </span>
      </button>

      <Link
        to="/personas/$id"
        params={{ id: entry.id }}
        className="tap-bounce block p-4"
      >
        <div className="flex items-start gap-3">
          <PersonaAvatar
            name={entry.name}
            imageSrc={imageSrc}
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1 pr-6">
              <span className="kicker">
                {flag} {entry.multilateral ? t("components-persona-PersonaCard.multilateral") : country} · {layerLabel}
              </span>
              <EngagementChip personaId={entry.id} compact />
            </div>
            <h3 className="font-medium text-[var(--ink)] leading-tight truncate">
              {entry.name}
            </h3>
            <p className="text-[12px] text-[var(--ink-2)] leading-snug line-clamp-2">
              {entry.title}
            </p>
            <p className="text-[11px] text-[var(--ink-3)] font-mono mt-1.5 uppercase tracking-wider">
              {entry.agency}
            </p>
          </div>
        </div>

        {/* shadow strip — readiness bar + mandate clock + top blocker */}
        {shadow && (
          <div className="mt-3 pt-3 border-t border-[var(--hairline-2)] space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] w-[68px] shrink-0">
                {t("components-persona-PersonaCard.readiness")}
              </span>
              <div className="flex-1 h-1.5 bg-[var(--paper-2)] rounded-[1px] overflow-hidden">
                <div
                  className={`h-full ${band ? BAND_BG_CLASS[band] : "bg-[var(--ink-3)]"}`}
                  style={{ width: `${Math.max(0, Math.min(100, r ?? 0))}%` }}
                />
              </div>
              <span className="text-[10px] font-mono text-[var(--ink-2)] w-[28px] text-right">
                {r ?? "—"}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-mono">
              <span className="uppercase tracking-wider text-[var(--ink-3)] w-[68px] shrink-0">
                {t("components-persona-PersonaCard.mandate")}
              </span>
              <span className="text-[var(--ink-2)]">
                {fmtMandate(shadow.mandate_days_left, lang)}
              </span>
              {shadow.top_blocker && (
                <span
                  title={t("components-persona-PersonaCard.top_blocker_title", { blocker: shadow.top_blocker })}
                  className="ml-auto truncate max-w-[55%] px-1.5 py-0.5 bg-[var(--warn)]/10 border border-[var(--warn)]/30 text-[var(--warn)] rounded-[2px]"
                >
                  ⚠ {shadow.top_blocker}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-1 items-center">
          {/* Eje chips. The old expression truncated the slug at its first
              hyphen, which is what produced "TRABAJO" for trabajo-economia and
              stripped the accents off INNOVACION/COHESION/EDUCACION — the slugs themselves were always canonical.
              `paramAbbrev` is the one-word localized form; the
              uppercase/tracking treatment is gone because real labels are
              longer than the truncations were and four of them have to share
              the card's width. */}
          {entry.parameter_affinity.slice(0, 4).map((p) => (
            <span
              key={p}
              className="text-[10px] px-1.5 py-0.5 font-mono whitespace-nowrap bg-[var(--paper-2)] text-[var(--ink-3)] border border-[var(--hairline)] rounded-[2px]"
            >
              {paramAbbrev(p, lang)}
            </span>
          ))}
          <span className="ml-auto flex items-center gap-1 text-[10px] font-mono text-[var(--ink-3)]">
            {shadow && (
              <span
                title={t("components-persona-PersonaCard.shadow_title", {
                  state: stale
                    ? t("components-persona-PersonaCard.shadow_state_stale")
                    : t("components-persona-PersonaCard.shadow_state_fresh"),
                  date: shadow.computed_at,
                })}
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  stale ? "bg-[var(--warn)]/60" : "bg-[var(--good)]/70"
                }`}
              />
            )}
            {entry.last_event_date && <span>· {entry.last_event_date}</span>}
          </span>
        </div>
      </Link>
    </div>
  );
}

/**
 * Standardized square avatar. When a photo is available, renders the image
 * cropped square with a hairline border + subtle bottom-vignette overlay so
 * all photos read uniformly regardless of source. Falls back to the original
 * monogram when no photo (or on load failure).
 */
export function PersonaAvatar({
  name,
  imageSrc,
  size = "md",
}: {
  name: string;
  imageSrc: string | null;
  size?: "md" | "lg";
}) {
  const [failed, setFailed] = useState(false);
  const monogram = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();

  const sizeCls = size === "lg" ? "w-20 h-20" : "w-12 h-12";
  const textCls = size === "lg" ? "text-2xl" : "text-lg";
  // Intrinsic px matched to the fixed-size container so the browser reserves
  // layout box before the bitmap arrives (zero CLS) without a separate request.
  const sidePx = size === "lg" ? 80 : 48;

  if (!imageSrc || failed) {
    return (
      <div className={`${sizeCls} shrink-0 bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] flex items-center justify-center text-[var(--accent)] font-mono ${textCls}`}>
        {monogram}
      </div>
    );
  }

  return (
    <div className={`relative ${sizeCls} shrink-0 overflow-hidden rounded-[2px] border border-[var(--hairline)] bg-[var(--paper-2)]`}>
      <img
        src={imageSrc}
        alt=""
        width={sidePx}
        height={sidePx}
        loading="lazy"
        decoding="async"
        // Up to ~500 avatars render on the personas grid at once; keep these
        // off the critical fetch queue so they never contend with first paint
        // on weak LATAM mobile networks.
        fetchPriority="low"
        onError={() => setFailed(true)}
        className="absolute inset-0 w-full h-full object-cover object-top"
        style={{ filter: "saturate(0.85) contrast(1.05)" }}
      />
      {/* subtle bottom vignette so the photo blends into the dark card */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(0,0,0,0.45) 100%)",
        }}
      />
    </div>
  );
}
