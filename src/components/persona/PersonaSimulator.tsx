import { useMemo, useState } from "react";
import { PARAMETERS } from "@/data/parameters";
import { paramName } from "@/lib/localize-geo";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { Lang } from "@/i18n/I18nProvider";
import type {
  PersonaProfile,
  PersonaShadow,
  Sentiment,
} from "@/types/persona-profile";
import type { ParameterSlug } from "@futuros/shared";

type TFunc = (k: string, params?: Record<string, string | number>) => string;

interface Props {
  profile: PersonaProfile;
  shadow: PersonaShadow | null;
}

const SENT_COLOR: Record<Sentiment, string> = {
  favorable: "text-[var(--accent)] border-[var(--accent)]/40 bg-[var(--accent)]/10",
  neutral:   "text-[var(--ink-2)] border-[var(--hairline)] bg-[var(--paper-2)]",
  skeptical: "text-[var(--warn)] border-[var(--warn)]/40 bg-[var(--warn)]/10",
  unknown:   "text-[var(--ink-3)] border-[var(--hairline)] border-dashed bg-[var(--paper-2)]",
};

/**
 * Deterministic "likely response" synthesizer — grounded only in the
 * persona's stated position for the chosen parameter. No LLM, no
 * hallucination beyond the public record.
 */
function synthesize(
  profile: PersonaProfile,
  shadow: PersonaShadow | null,
  param: ParameterSlug,
  t: TFunc,
  lang: Lang
): {
  confidence: "high" | "medium" | "low";
  lines: string[];
  evidence: { excerpt: string; source: string; date?: string; url?: string } | null;
} {
  const position = profile.positions.find((p) => p.parameter === param);
  const recentEvent = profile.public_record
    .filter((e) => (e.parameters ?? []).includes(param))
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  const role = profile.role;
  const roleLabel = profile.title;
  const onMandate = shadow?.mandate_days_left;
  const blocker = shadow?.top_blocker;
  const hooks = shadow?.active_hooks ?? [];

  if (!position) {
    return {
      confidence: "low",
      lines: [
        t("components-persona-PersonaSimulator.no_position", {
          param: paramName(param, lang),
          name: profile.name,
        }),
        t("components-persona-PersonaSimulator.forecast_high_variance", { role }),
        blocker
          ? t("components-persona-PersonaSimulator.active_blocker", { blocker })
          : t("components-persona-PersonaSimulator.no_blocker"),
      ],
      evidence: null,
    };
  }

  const opener = (() => {
    switch (position.sentiment) {
      case "favorable":
        return t("components-persona-PersonaSimulator.opener_favorable", {
          name: profile.name,
          excerpt: position.excerpt,
        });
      case "skeptical":
        return t("components-persona-PersonaSimulator.opener_skeptical", {
          name: profile.name,
          excerpt: position.excerpt,
        });
      case "neutral":
        return t("components-persona-PersonaSimulator.opener_neutral", {
          name: profile.name,
          excerpt: position.excerpt,
        });
      default:
        return t("components-persona-PersonaSimulator.opener_inconclusive", {
          excerpt: position.excerpt,
        });
    }
  })();

  const onWindow = onMandate != null
    ? onMandate < 90
      ? t("components-persona-PersonaSimulator.window_short", { days: onMandate })
      : onMandate < 365
        ? t("components-persona-PersonaSimulator.window_medium", { days: onMandate })
        : t("components-persona-PersonaSimulator.window_long", {
            years: Math.round(onMandate / 365),
          })
    : t("components-persona-PersonaSimulator.window_indefinite");

  const onBlocker = blocker
    ? t("components-persona-PersonaSimulator.blocker_detected", { blocker })
    : null;

  const onHooks = hooks.length > 0
    ? t("components-persona-PersonaSimulator.active_hooks", {
        hooks: hooks.slice(0, 3).join("; "),
      })
    : null;

  const onRoleLeverage = (() => {
    if (role === "presidente" || role === "vicepresidente") {
      return t("components-persona-PersonaSimulator.leverage_president", {
        role: roleLabel,
      });
    }
    if (role === "ministro" || role === "viceministro") {
      return t("components-persona-PersonaSimulator.leverage_minister", {
        role: roleLabel,
      });
    }
    if (role === "multilateral-lead" || role === "consejero") {
      return t("components-persona-PersonaSimulator.leverage_multilateral", {
        role: roleLabel,
      });
    }
    if (role === "periodista" || role === "academico" || role === "investigador") {
      return t("components-persona-PersonaSimulator.leverage_media", {
        role: roleLabel,
      });
    }
    return null;
  })();

  const lines = [opener, onWindow];
  if (onBlocker) lines.push(onBlocker);
  if (onHooks) lines.push(onHooks);
  if (onRoleLeverage) lines.push(onRoleLeverage);
  if (recentEvent) {
    lines.push(
      t("components-persona-PersonaSimulator.recent_event", {
        title: recentEvent.title,
        date: recentEvent.date,
        source: recentEvent.source,
      })
    );
  }

  const confidence: "high" | "medium" | "low" =
    position.sentiment === "unknown" ? "low" :
    recentEvent && (Date.now() - Date.parse(recentEvent.date)) < 365 * 24 * 3600 * 1000 ? "high" :
    "medium";

  return {
    confidence,
    lines,
    evidence: {
      excerpt: position.excerpt,
      source: position.source,
      date: position.date,
      url: position.url,
    },
  };
}

export function PersonaSimulator({ profile, shadow }: Props) {
  const t = useT();
  const { lang } = useLang();
  const sentLabel: Record<Sentiment, string> = {
    favorable: t("components-persona-PersonaSimulator.sentiment_favorable"),
    neutral: t("components-persona-PersonaSimulator.sentiment_neutral"),
    skeptical: t("components-persona-PersonaSimulator.sentiment_skeptical"),
    unknown: t("components-persona-PersonaSimulator.sentiment_unknown"),
  };
  const declared = useMemo(
    () => new Set(profile.positions.map((p) => p.parameter)),
    [profile.positions]
  );
  const initial = (profile.parameter_affinity[0] ?? PARAMETERS[0].slug) as ParameterSlug;
  const [param, setParam] = useState<ParameterSlug>(initial);

  const result = synthesize(profile, shadow, param, t, lang);
  const position = profile.positions.find((p) => p.parameter === param);
  const sent: Sentiment = position?.sentiment ?? "unknown";

  return (
    <section>
      <h2 className="kicker mb-2">
        {t("components-persona-PersonaSimulator.heading", {
          name: profile.name.split(" ")[0],
        })}
      </h2>
      <p className="text-[12px] text-[var(--ink-3)] mb-3">
        {t("components-persona-PersonaSimulator.description")}
      </p>

      <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <label className="kicker">
            {t("components-persona-PersonaSimulator.label_parameter")}
          </label>
          <select
            value={param}
            onChange={(e) => setParam(e.target.value as ParameterSlug)}
            className="px-3 py-1.5 text-[13px] bg-[var(--paper-2)] border border-[var(--hairline)] rounded-[2px] font-mono"
          >
            {PARAMETERS.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.icon} {paramName(p.slug, lang)}{" "}
                {declared.has(p.slug)
                  ? ""
                  : t("components-persona-PersonaSimulator.no_record_suffix")}
              </option>
            ))}
          </select>
          <span
            className={`ml-auto px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border rounded-[2px] ${SENT_COLOR[sent]}`}
          >
            {sentLabel[sent]}
          </span>
          <span
            title={t("components-persona-PersonaSimulator.confidence_tooltip")}
            className="text-[10px] font-mono text-[var(--ink-3)] uppercase"
          >
            {t("components-persona-PersonaSimulator.confidence_label")}{" "}
            {result.confidence}
          </span>
        </div>

        <ol className="space-y-2 text-[13px] text-[var(--ink)] leading-relaxed list-decimal list-inside marker:text-[var(--ink-3)] marker:font-mono">
          {result.lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>

        {result.evidence && (
          <div className="mt-4 pt-3 border-t border-[var(--hairline-2)]">
            <p className="kicker mb-1">
              {t("components-persona-PersonaSimulator.evidence_source_label")}
            </p>
            <p className="text-[11px] font-mono text-[var(--ink-2)] flex flex-wrap items-center gap-1.5">
              <span>{result.evidence.source}</span>
              {result.evidence.date && <span>· {result.evidence.date}</span>}
              {result.evidence.url && (
                <a
                  href={result.evidence.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-[var(--accent)] hover:text-[var(--accent-2)]"
                >
                  ↗ {t("components-persona-PersonaSimulator.verify")}
                </a>
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
