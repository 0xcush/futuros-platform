import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";

/**
 * /governance/cribado — Bhutan GNH + NZ LSF + Humphrey policy screen.
 * Deterministic; human override required to export. Demo proposal shows mixed ejes.
 */

const DEMO = `Fondo regional de cómputo renovable: empleo formal en centros de datos,
energía renovable y restauración de biodiversidad, con riesgo de dependencia
tecnológica y posibles emisiones si la red sigue fósil. No es LatamGPT ni cribado
como geografía.`;

interface EjeRow {
  eje: string;
  tone: string;
  hits: string[];
  note: string;
}

interface ScreenResult {
  rubric: string;
  overall: string;
  human_override_required: boolean;
  export_allowed: boolean;
  ejes: EjeRow[];
  warnings: string[];
}

export function CribadoPage() {
  const t = useT();
  const [text, setText] = useState(DEMO);
  const [result, setResult] = useState<ScreenResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [override, setOverride] = useState(false);

  async function run() {
    setBusy(true);
    setErr(null);
    setOverride(false);
    try {
      const res = await fetch("/api/policy-screen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal: text }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setResult((await res.json()) as ScreenResult);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "error");
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell crumb={t("routes-governance-cribado.crumb")} title={t("routes-governance-cribado.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-governance-cribado.intro")}</p>
      <p className="text-sm opacity-65 max-w-[820px] mb-4">
        {t("routes-governance-cribado.rubricLink")}{" "}
        <a href="/docs/plataforma/cribado-politicas" className="text-[var(--color-accent)] hover:underline">
          cribado-politicas.md
        </a>
        {" · "}
        <Link to="/confianza" className="text-[var(--color-accent)] hover:underline">
          /confianza
        </Link>
      </p>

      <label className="block text-sm font-medium mb-1" htmlFor="cribado-proposal">
        {t("routes-governance-cribado.proposal")}
      </label>
      <textarea
        id="cribado-proposal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        className="w-full max-w-[820px] border border-[var(--hairline)] bg-[var(--paper)] p-3 text-sm mb-3 font-mono"
      />
      <div className="flex flex-wrap gap-2 mb-6">
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy || !text.trim()}
          className="font-mono text-xs px-3 py-1.5 border border-[var(--color-accent)] text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10 disabled:opacity-40"
        >
          {busy ? "…" : t("routes-governance-cribado.run")}
        </button>
        <button
          type="button"
          onClick={() => setText(DEMO)}
          className="font-mono text-xs px-3 py-1.5 border border-[var(--hairline)] opacity-70 hover:opacity-100"
        >
          {t("routes-governance-cribado.demo")}
        </button>
      </div>

      {err && <p className="text-sm text-red-600 mb-4">{err}</p>}

      {result && (
        <div className="max-w-[860px]">
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm mb-4 pb-4 border-b border-[var(--hairline)]">
            <span>
              {t("routes-governance-cribado.overall")}: <strong className="font-mono">{result.overall}</strong>
            </span>
            <span className="font-mono text-xs opacity-60">{result.rubric}</span>
            <span className="text-xs opacity-70">
              {t("routes-governance-cribado.overrideRequired")}:{" "}
              {result.human_override_required ? "true" : "false"}
            </span>
            <span className="text-xs opacity-70">
              {t("routes-governance-cribado.exportAllowed")}:{" "}
              {override ? "true (human)" : String(result.export_allowed)}
            </span>
          </div>

          {result.warnings.length > 0 && (
            <ul className="text-xs opacity-70 mb-4 list-disc pl-5">
              {result.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          <h2 className="text-base font-semibold mb-2">{t("routes-governance-cribado.ejes")}</h2>
          <div className="overflow-x-auto mb-6">
            <table className="text-sm border-collapse min-w-full">
              <thead>
                <tr className="border-b border-[var(--hairline)] text-left">
                  <th className="py-2 pr-3">{t("routes-governance-cribado.col_eje")}</th>
                  <th className="py-2 px-2">{t("routes-governance-cribado.col_tone")}</th>
                  <th className="py-2 pl-2">{t("routes-governance-cribado.col_note")}</th>
                </tr>
              </thead>
              <tbody>
                {result.ejes.map((e) => (
                  <tr key={e.eje} className="border-b border-[var(--hairline)]/40">
                    <td className="py-1.5 pr-3 font-mono text-xs">{e.eje}</td>
                    <td className="py-1.5 px-2 font-mono text-xs">{e.tone}</td>
                    <td className="py-1.5 pl-2 text-xs opacity-75">{e.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <label className="flex items-start gap-2 text-sm max-w-[640px] mb-2">
            <input
              type="checkbox"
              checked={override}
              onChange={(e) => setOverride(e.target.checked)}
              className="mt-1"
            />
            <span>{t("routes-governance-cribado.overrideCopy")}</span>
          </label>
          <button
            type="button"
            disabled={!override}
            className="font-mono text-xs px-3 py-1.5 border border-[var(--hairline)] disabled:opacity-35"
            title={!override ? t("routes-governance-cribado.overrideHint") : undefined}
          >
            {t("routes-governance-cribado.export")}
          </button>
        </div>
      )}
    </PageShell>
  );
}
