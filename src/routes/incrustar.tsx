/**
 * /incrustar — ES embed builder. Pick parameter / country / indicator / type /
 * theme; see a live <iframe> preview; copy a one-line snippet.
 *
 * The honesty contract is the point: the snippet embeds a real cited value with
 * its source chip, so any newspaper/NGO/government carries Futuros' source-trace
 * methodology into their own content.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { fetchParameter } from "@/lib/api";
import type { Indicator } from "@/types/parameter";
import { PARAMETERS } from "@/data/parameters";
import { COUNTRIES } from "@/data/geographies";
import { countryName, paramName } from "@/lib/localize-geo";
import { isEmbedTokenShape } from "@/lib/embed-token";

type EmbedType = "stat" | "chart";
type Theme = "light" | "dark";

const DEFAULT_ORIGIN = "https://futuros.xyz";

const DIMS: Record<EmbedType, { width: number; height: number }> = {
  stat: { width: 320, height: 180 },
  chart: { width: 360, height: 240 },
};

export function IncrustarPage() {
  const t = useT();
  const { lang } = useLang();
  const [param, setParam] = useState<string>(PARAMETERS[0]?.slug ?? "salud");
  const [iso, setIso] = useState<string>("MEX");
  const [indicatorId, setIndicatorId] = useState<string>("");
  const [type, setType] = useState<EmbedType>("stat");
  const [theme, setTheme] = useState<Theme>("dark");
  const [indicators, setIndicators] = useState<Indicator[]>([]);
  const [copied, setCopied] = useState(false);
  // Embed token pasted from /cuenta/embeds (the list endpoint never returns plaintext).
  const [et, setEt] = useState("");
  const etValid = isEmbedTokenShape(et);

  // Alphabetised on the RESOLVED country name, so the menu is in order in every
  // language (it used to be pinned to the Spanish collation at module level).
  const countryOptions = useMemo(
    () =>
      COUNTRIES.slice().sort((a, b) =>
        countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang),
      ),
    [lang],
  );

  // Load the selected cell's indicators so the indicator dropdown is real.
  useEffect(() => {
    let cancelled = false;
    fetchParameter(param, iso)
      .then((res) => {
        if (cancelled) return;
        const inds = res.payload.indicators ?? [];
        setIndicators(inds);
        // Keep the chosen indicator if still present, else default to first.
        setIndicatorId((prev) => (inds.some((i) => i.id === prev) ? prev : inds[0]?.id ?? ""));
      })
      .catch(() => {
        if (!cancelled) setIndicators([]);
      });
    return () => {
      cancelled = true;
    };
  }, [param, iso]);

  // Runtime origin so localhost previews load the local embed; the displayed
  // snippet defaults to the production origin.
  const runtimeOrigin = typeof window !== "undefined" ? window.location.origin : DEFAULT_ORIGIN;
  const { width, height } = DIMS[type];

  const query = useMemo(() => {
    const p = new URLSearchParams();
    p.set("param", param);
    p.set("iso", iso);
    if (indicatorId) p.set("indicator", indicatorId);
    p.set("theme", theme);
    p.set("lang", "es");
    return p.toString();
  }, [param, iso, indicatorId, theme]);

  const previewSrc = `${runtimeOrigin}/embed/${type}?${query}`;
  // The PREVIEW iframe is same-origin and rides the session cookie; only the
  // copied snippet carries the token, because it runs on someone else's site.
  const snippetSrc = `${DEFAULT_ORIGIN}/embed/${type}?${query}${etValid ? `&et=${et.trim()}` : ""}`;
  const snippet = `<iframe src="${snippetSrc}" width="${width}" height="${height}" style="border:0" loading="lazy" title="Futuros · ${param} ${iso}"></iframe>`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
      <div className="max-w-[68ch] mx-auto">
        {/* breadcrumb */}
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">
            {t("routes-incrustar.breadcrumb_atlas")}
          </Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-incrustar.breadcrumb_incrustar")}</span>
        </nav>

        <header className="mb-10">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-incrustar.title")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-3xl mb-4">
            {t("routes-incrustar.intro")}
          </p>
          <Link
            to="/metodologia"
            className="font-mono text-xs px-3 py-1.5 border border-cite/40 text-cite hover:bg-cite/10 inline-block"
          >
            {t("routes-incrustar.protocol_link")}
          </Link>
        </header>

        {/* controls */}
        <section className="panel-soft p-5 mb-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={t("routes-incrustar.field_parameter")}>
              <Select value={param} onChange={(v) => setParam(v)}>
                {PARAMETERS.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {paramName(p.slug, lang)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t("routes-incrustar.field_country")}>
              <Select value={iso} onChange={(v) => setIso(v)}>
                {countryOptions.map((c) => (
                  <option key={c.iso3} value={c.iso3}>
                    {countryName(c.iso3, lang)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t("routes-incrustar.field_indicator")}>
              <Select
                value={indicatorId}
                onChange={(v) => setIndicatorId(v)}
                disabled={!indicators.length}
              >
                {indicators.length === 0 && <option value="">—</option>}
                {indicators.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t("routes-incrustar.field_type")}>
              <Select value={type} onChange={(v) => setType(v as EmbedType)}>
                <option value="stat">{t("routes-incrustar.type_stat")}</option>
                <option value="chart">{t("routes-incrustar.type_chart")}</option>
              </Select>
            </Field>

            <Field label={t("routes-incrustar.field_theme")}>
              <Select value={theme} onChange={(v) => setTheme(v as Theme)}>
                <option value="dark">{t("routes-incrustar.theme_dark")}</option>
                <option value="light">{t("routes-incrustar.theme_light")}</option>
              </Select>
            </Field>
          </div>
          <label className="flex flex-col gap-1.5 mt-4">
            <span className="kicker text-ink-dim">{t("routes-incrustar.field_token")}</span>
            <input
              value={et}
              onChange={(e) => setEt(e.target.value)}
              placeholder="ft_embed_..."
              spellCheck={false}
              autoComplete="off"
              className="w-full text-sm font-mono bg-bg border border-line px-2.5 py-2 rounded-[2px] text-ink focus:border-accent focus:outline-none"
            />
            <span className="text-[11px] text-ink-dim leading-relaxed">
              {t("routes-incrustar.token_hint")}{" "}
              <Link to="/cuenta/embeds" className="text-accent hover:underline">
                {t("routes-incrustar.token_link")}
              </Link>
            </span>
          </label>
        </section>

        {/* live preview */}
        <section className="mb-6">
          <h2 className="kicker text-ink-dim mb-2">{t("routes-incrustar.preview_heading")}</h2>
          <div className="border border-line rounded-[2px] p-4 bg-bg-2 flex justify-center">
            <iframe
              key={previewSrc}
              src={previewSrc}
              width={width}
              height={height}
              style={{ border: 0 }}
              loading="lazy"
              title={`Futuros · ${param} ${iso}`}
            />
          </div>
          <p className="text-[11px] text-ink-dim font-mono mt-2">
            {width} × {height}px · /embed/{type}
          </p>
        </section>

        {/* snippet */}
        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h2 className="kicker text-ink-dim">{t("routes-incrustar.snippet_heading")}</h2>
            <button
              type="button"
              onClick={copy}
              className="font-mono text-xs px-3 py-1.5 border border-line text-ink hover:border-accent transition-colors"
            >
              {copied ? t("routes-incrustar.copied") : t("routes-incrustar.copy")}
            </button>
          </div>
          <textarea
            readOnly
            value={snippet}
            onFocus={(e) => e.currentTarget.select()}
            rows={3}
            className="w-full text-xs font-mono bg-bg border border-line p-3 rounded-[2px] text-ink-mute focus:border-accent focus:outline-none resize-none break-all"
          />
          <p className="text-[11px] text-ink-dim leading-relaxed mt-2">
            {t("routes-incrustar.snippet_note")}
          </p>
        </section>
      </div>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="kicker text-ink-dim">{label}</span>
      {children}
    </label>
  );
}

function Select({
  value,
  onChange,
  children,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="w-full text-sm bg-bg border border-line px-2.5 py-2 rounded-[2px] text-ink focus:border-accent focus:outline-none disabled:opacity-40"
    >
      {children}
    </select>
  );
}

export default IncrustarPage;
