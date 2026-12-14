import { useEffect, useState } from "react";
import type { AffectedZone } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  clearReports,
  downloadJson,
  newDemoId,
  pushReport,
  readReports,
  type CaseReportDraft,
} from "./demo-queue";

/**
 * «Reportar una persona» — the intake a family would use, as a demo.
 *
 * Three steps because the first one has to work on a phone with one bar of
 * signal in Chocó: location, then the person, then the report. Everything is
 * written to this browser's localStorage and can be exported as JSON. Nothing
 * is transmitted, and the form deliberately captures no name, no document
 * number and no phone number — see the note in `demo-queue.ts` for why a public
 * index must not hold those, and the design note rendered at the bottom of this
 * component for what a real deployment does with them instead.
 */

const AGE_RANGES = ["0-12", "13-17", "18-29", "30-44", "45-59", "60+"];
const RELATIONS = ["familiar", "vecino", "institucion"] as const;
const CHANNELS = ["whatsapp", "llamada", "presencial"] as const;

type Draft = Omit<CaseReportDraft, "id" | "ts" | "lang" | "synthetic">;

const EMPTY: Draft = {
  initials: "",
  age_range: "18-29",
  sex: "NR",
  dept_code: "66",
  municipality: "",
  last_seen: "",
  reporter_relation: "familiar",
  contact_channel: "whatsapp",
};

const labelClass = "block text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] mb-1";
const inputClass =
  "w-full bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)] outline-none";

export function ReportWizard({ zones }: { zones: AffectedZone[] }) {
  const t = useT();
  const { lang } = useLang();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [queue, setQueue] = useState<CaseReportDraft[]>([]);
  const [justSaved, setJustSaved] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setQueue(readReports());
    refresh();
    window.addEventListener("futuros:queue", refresh as EventListener);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("futuros:queue", refresh as EventListener);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const municipalities = zones
    .filter((z) => z.municipality && z.dept_code === draft.dept_code)
    .map((z) => z.municipality as string)
    .sort((a, b) => a.localeCompare(b, "es"));

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const canAdvance =
    step === 0 ? Boolean(draft.municipality) : step === 1 ? draft.initials.trim().length >= 2 : true;

  const submit = () => {
    const id = newDemoId("REP");
    pushReport({
      ...draft,
      id,
      ts: new Date().toISOString(),
      lang,
      synthetic: true,
    });
    setJustSaved(id);
    setDraft(EMPTY);
    setStep(0);
  };

  const steps = [
    t("colombia.d.des.wizard.step1"),
    t("colombia.d.des.wizard.step2"),
    t("colombia.d.des.wizard.step3"),
  ];

  return (
    <section className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-3 items-start">
      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-5 py-4">
        <div className="kicker">{t("colombia.d.des.wizard.title")}</div>
        <p className="text-xs text-[var(--ink-2)] mt-1.5 leading-relaxed max-w-[68ch]">
          {t("colombia.d.des.wizard.intent")}
        </p>

        <ol className="flex flex-wrap items-center gap-2 mt-3 border-t border-[var(--hairline-2)] pt-3">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              <span
                className={`font-mono text-[10px] uppercase tracking-[0.12em] ${
                  i === step ? "text-[var(--accent)]" : "text-[var(--ink-3)]"
                }`}
              >
                {i + 1}. {s}
              </span>
              {i < steps.length - 1 && <span className="w-px h-3 bg-[var(--hairline)]" aria-hidden />}
            </li>
          ))}
        </ol>

        <div className="mt-4 grid gap-3">
          {step === 0 && (
            <>
              <label className="block">
                <span className={labelClass}>{t("colombia.d.des.wizard.field.dept")}</span>
                <select
                  value={draft.dept_code}
                  onChange={(e) => set({ dept_code: e.target.value, municipality: "" })}
                  className={inputClass}
                >
                  {Object.entries(COLOMBIA_DEPT_NAMES).map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>{t("colombia.d.des.wizard.field.municipality")}</span>
                <select
                  value={draft.municipality}
                  onChange={(e) => set({ municipality: e.target.value })}
                  className={inputClass}
                >
                  <option value="">{t("colombia.d.des.wizard.field.municipality_pick")}</option>
                  {municipalities.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {step === 1 && (
            <>
              <label className="block">
                <span className={labelClass}>{t("colombia.d.des.wizard.field.initials")}</span>
                <input
                  value={draft.initials}
                  onChange={(e) => set({ initials: e.target.value.slice(0, 5).toUpperCase() })}
                  placeholder="J.M."
                  maxLength={5}
                  className={inputClass}
                />
                <span className="block font-mono text-[9px] text-[var(--ink-3)] mt-1">
                  {t("colombia.d.des.wizard.field.initials_help")}
                </span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClass}>{t("colombia.d.des.wizard.field.age")}</span>
                  <select
                    value={draft.age_range}
                    onChange={(e) => set({ age_range: e.target.value })}
                    className={inputClass}
                  >
                    {AGE_RANGES.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>{t("colombia.d.des.wizard.field.sex")}</span>
                  <select
                    value={draft.sex}
                    onChange={(e) => set({ sex: e.target.value as Draft["sex"] })}
                    className={inputClass}
                  >
                    <option value="F">{t("colombia.d.sex.F")}</option>
                    <option value="M">{t("colombia.d.sex.M")}</option>
                    <option value="NR">{t("colombia.d.sex.NR")}</option>
                  </select>
                </label>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <label className="block">
                <span className={labelClass}>{t("colombia.d.des.wizard.field.last_seen")}</span>
                <textarea
                  value={draft.last_seen}
                  onChange={(e) => set({ last_seen: e.target.value.slice(0, 400) })}
                  rows={3}
                  placeholder={t("colombia.d.des.wizard.field.last_seen_ph")}
                  className={`${inputClass} resize-y`}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClass}>{t("colombia.d.des.wizard.field.relation")}</span>
                  <select
                    value={draft.reporter_relation}
                    onChange={(e) => set({ reporter_relation: e.target.value })}
                    className={inputClass}
                  >
                    {RELATIONS.map((r) => (
                      <option key={r} value={r}>
                        {t(`colombia.d.des.wizard.relation.${r}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClass}>{t("colombia.d.des.wizard.field.channel")}</span>
                  <select
                    value={draft.contact_channel}
                    onChange={(e) => set({ contact_channel: e.target.value })}
                    className={inputClass}
                  >
                    {CHANNELS.map((c) => (
                      <option key={c} value={c}>
                        {t(`colombia.d.des.wizard.channel.${c}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-4 border-t border-[var(--hairline-2)] pt-3">
          {step > 0 && (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="border border-[var(--hairline)] px-3 py-1 font-mono text-[11px] tracking-[0.16em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-colors rounded-[2px]"
            >
              {t("colombia.d.des.wizard.back")}
            </button>
          )}
          {step < 2 ? (
            <button
              type="button"
              disabled={!canAdvance}
              onClick={() => setStep((s) => s + 1)}
              className="border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] px-3 py-1 font-mono text-[11px] tracking-[0.16em] uppercase disabled:opacity-40 rounded-[2px]"
            >
              {t("colombia.d.des.wizard.next")}
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              className="border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)] px-3 py-1 font-mono text-[11px] tracking-[0.16em] uppercase rounded-[2px]"
            >
              {t("colombia.d.des.wizard.submit")}
            </button>
          )}
          {justSaved && (
            <span className="font-mono text-[10px] text-[var(--good)]">
              {t("colombia.d.des.wizard.queued", { id: justSaved })}
            </span>
          )}
        </div>

        <p className="text-xs text-[var(--ink-2)] mt-4 border-t border-[var(--hairline-2)] pt-3 leading-relaxed max-w-[68ch]">
          <span className="kicker text-[var(--ink-3)] block mb-1">
            {t("colombia.d.des.wizard.design_note_title")}
          </span>
          {t("colombia.d.des.wizard.design_note")}
        </p>
      </div>

      <aside className="grid gap-3">
        <DemoBanner detail={t("colombia.d.demo.queue")} />
        <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="kicker">{t("colombia.d.des.wizard.queue_title")}</span>
            <span className="font-mono text-[10px] text-[var(--ink-3)]">{queue.length}</span>
          </div>
          {queue.length === 0 ? (
            <p className="text-xs text-[var(--ink-3)] mt-2">{t("colombia.d.des.wizard.queue_empty")}</p>
          ) : (
            <ul className="grid gap-1.5 mt-2 max-h-[280px] overflow-y-auto">
              {queue.map((r) => (
                <li key={r.id} className="border border-[var(--hairline-2)] rounded-[2px] px-2 py-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[11px] text-[var(--ink)]">{r.initials}</span>
                    <span className="font-mono text-[9px] text-[var(--ink-3)]">{r.id}</span>
                  </div>
                  <div className="kicker text-[var(--ink-3)] truncate">
                    {r.municipality} · {r.age_range}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button
              type="button"
              disabled={queue.length === 0}
              onClick={() => downloadJson(`colombia-reportes-${new Date().toISOString().slice(0, 10)}.json`, queue)}
              className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-2)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40 rounded-[2px] transition-colors"
            >
              {t("colombia.d.des.wizard.export")}
            </button>
            <button
              type="button"
              disabled={queue.length === 0}
              onClick={() => clearReports()}
              className="border border-[var(--hairline)] px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--bad)] hover:border-[var(--bad)] disabled:opacity-40 rounded-[2px] transition-colors"
            >
              {t("colombia.d.des.wizard.clear")}
            </button>
          </div>
        </div>
      </aside>
    </section>
  );
}
