import { useEffect, useMemo, useState } from "react";
import type { ColombiaDeptCode, DamnificadoHousehold } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  addDraft,
  clearDrafts,
  downloadJson,
  newDraftId,
  onLocalRegistroChange,
  readDrafts,
  removeDraft,
  type RegistroDraft,
} from "./local-registro";
import { Pill, fmtDateTime } from "./ui";

const DEPT_CODES = Object.keys(COLOMBIA_DEPT_NAMES) as ColombiaDeptCode[];
const DWELLINGS: DamnificadoHousehold["dwelling_status"][] = ["destruida", "danada", "habitable"];
const NEED_TAGS = [
  "agua",
  "alimentos",
  "medicamentos",
  "carpa",
  "colchonetas",
  "kit_aseo",
  "atencion_psicosocial",
  "documentos_perdidos",
  "negocio_afectado",
];

type Step = 0 | 1 | 2;

/**
 * «Registrar hogar» — the field-capture wizard.
 *
 * Three steps because a census brigade fills this standing in a street, not at a
 * desk: where, who, what was lost. It writes to the device and nowhere else, so
 * it keeps working with no signal — which is not a nice-to-have in Chocó, it is
 * the difference between a census that happens and one that waits for a
 * connection that does not come. Sync is an explicit later action (export the
 * queue), never a silent background upload the operator cannot verify.
 *
 * Demo only: nothing captured here leaves the browser.
 */
export function RegisterWizard({
  municipalities,
  onClose,
}: {
  /** Municipality names already in the registry, offered as suggestions. */
  municipalities: string[];
  onClose: () => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const [step, setStep] = useState<Step>(0);
  const [drafts, setDrafts] = useState<RegistroDraft[]>(() => readDrafts());
  const [saved, setSaved] = useState<string | null>(null);

  const [deptCode, setDeptCode] = useState<ColombiaDeptCode>("66");
  const [municipality, setMunicipality] = useState("");
  const [members, setMembers] = useState(1);
  const [headAlias, setHeadAlias] = useState("");
  const [shelterId, setShelterId] = useState("");
  const [dwelling, setDwelling] = useState<DamnificadoHousehold["dwelling_status"]>("danada");
  const [needs, setNeeds] = useState<string[]>([]);
  const [note, setNote] = useState("");

  useEffect(() => onLocalRegistroChange(() => setDrafts(readDrafts())), []);

  const canAdvance = useMemo(() => {
    if (step === 0) return municipality.trim().length > 1;
    if (step === 1) return members >= 1;
    return true;
  }, [step, municipality, members]);

  const toggleNeed = (tag: string) =>
    setNeeds((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]));

  const save = () => {
    const draft: RegistroDraft = {
      id: newDraftId(),
      ts: new Date().toISOString(),
      dept_code: deptCode,
      municipality: municipality.trim(),
      members,
      dwelling_status: dwelling,
      needs,
      shelter_id: shelterId.trim() || undefined,
      head_alias: headAlias.trim() || undefined,
      note: note.trim() || undefined,
      lang,
      synthetic: true,
    };
    addDraft(draft);
    setSaved(draft.id);
    setStep(0);
    setMunicipality("");
    setMembers(1);
    setHeadAlias("");
    setShelterId("");
    setDwelling("danada");
    setNeeds([]);
    setNote("");
  };

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)]">
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[var(--hairline)]">
        <div>
          <div className="kicker">{t("colombia.c.wizard.kicker")}</div>
          <h3 className="text-sm text-[var(--ink)] mt-0.5">{t("colombia.c.wizard.title")}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="font-mono text-[11px] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
          aria-label={t("colombia.c.wizard.close")}
        >
          ✕
        </button>
      </div>

      <div className="px-4 py-3 border-b border-[var(--hairline-2)]">
        <DemoBanner detail={t("colombia.c.wizard.demo_detail")} />
        <p className="text-xs text-[var(--ink-2)] leading-relaxed mt-2">
          {t("colombia.c.wizard.offline_note")}
        </p>
      </div>

      {/* Step rail */}
      <div className="flex items-center gap-1.5 px-4 py-2 border-b border-[var(--hairline-2)]">
        {([0, 1, 2] as Step[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStep(s)}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-[2px] border transition-colors ${
              step === s
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
                : "border-[var(--hairline)] text-[var(--ink-3)] hover:text-[var(--ink)]"
            }`}
          >
            <span className="font-mono text-[10px]">{s + 1}</span>
            <span className="text-[11px]">{t(`colombia.c.wizard.step.${s}`)}</span>
          </button>
        ))}
      </div>

      <div className="px-4 py-3 grid gap-3">
        {step === 0 && (
          <>
            <Field label={t("colombia.c.wizard.dept")}>
              <select
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value as ColombiaDeptCode)}
                className="w-full border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--ink)]"
              >
                {DEPT_CODES.map((code) => (
                  <option key={code} value={code}>
                    {COLOMBIA_DEPT_NAMES[code]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("colombia.c.wizard.municipality")}>
              <input
                list="colombia-c-municipios"
                value={municipality}
                onChange={(e) => setMunicipality(e.target.value)}
                placeholder={t("colombia.c.wizard.municipality_ph")}
                className="w-full border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--ink)]"
              />
              <datalist id="colombia-c-municipios">
                {municipalities.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            <Field label={t("colombia.c.wizard.members")}>
              <input
                type="number"
                min={1}
                max={30}
                value={members}
                onChange={(e) => setMembers(Math.max(1, Number(e.target.value) || 1))}
                className="w-full border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs font-mono text-[var(--ink)]"
              />
            </Field>
            <Field label={t("colombia.c.wizard.head_alias")} hint={t("colombia.c.wizard.head_alias_hint")}>
              <input
                value={headAlias}
                onChange={(e) => setHeadAlias(e.target.value.toUpperCase())}
                placeholder="TITULAR-XXXX"
                className="w-full border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs font-mono text-[var(--ink)]"
              />
            </Field>
            <Field label={t("colombia.c.wizard.shelter")} hint={t("colombia.c.wizard.shelter_hint")}>
              <input
                value={shelterId}
                onChange={(e) => setShelterId(e.target.value)}
                placeholder="ALB-66001-01"
                className="w-full border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs font-mono text-[var(--ink)]"
              />
            </Field>
          </>
        )}

        {step === 2 && (
          <>
            <Field label={t("colombia.c.wizard.dwelling")}>
              <div className="flex flex-wrap gap-1.5">
                {DWELLINGS.map((d) => (
                  <Pill key={d} active={dwelling === d} onClick={() => setDwelling(d)}>
                    {t(`colombia.c.dwelling.${d}`)}
                  </Pill>
                ))}
              </div>
            </Field>
            <Field label={t("colombia.c.wizard.needs")}>
              <div className="flex flex-wrap gap-1.5">
                {NEED_TAGS.map((tag) => (
                  <Pill key={tag} active={needs.includes(tag)} onClick={() => toggleNeed(tag)}>
                    {t(`colombia.c.need.${tag}`)}
                  </Pill>
                ))}
              </div>
            </Field>
            <Field label={t("colombia.c.wizard.note")}>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="w-full border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--ink)]"
              />
            </Field>
          </>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[var(--hairline-2)]">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep((s) => (s > 0 ? ((s - 1) as Step) : s))}
          className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-3)] disabled:opacity-40 hover:text-[var(--accent)] transition-colors"
        >
          ← {t("colombia.c.wizard.back")}
        </button>
        {step < 2 ? (
          <button
            type="button"
            disabled={!canAdvance}
            onClick={() => setStep((s) => ((s + 1) as Step))}
            className="border border-[var(--hairline)] px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-2)] hover:text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-40 transition-colors"
          >
            {t("colombia.c.wizard.next")} →
          </button>
        ) : (
          <button
            type="button"
            disabled={!municipality.trim()}
            onClick={save}
            className="border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent-2)] disabled:opacity-40 transition-colors"
          >
            {t("colombia.c.wizard.save")}
          </button>
        )}
      </div>

      {/* Device queue */}
      <div className="px-4 py-3 border-t border-[var(--hairline)] bg-[var(--bg-soft)]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="kicker">{t("colombia.c.wizard.queue", { n: drafts.length })}</span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              disabled={drafts.length === 0}
              onClick={() =>
                downloadJson(`registro-colombia-borradores-${new Date().toISOString().slice(0, 10)}.json`, {
                  synthetic: true,
                  exported_at: new Date().toISOString(),
                  count: drafts.length,
                  drafts,
                })
              }
              className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-2)] hover:text-[var(--accent)] disabled:opacity-40 transition-colors"
            >
              {t("colombia.c.wizard.export")}
            </button>
            <span className="w-px h-3 bg-[var(--hairline)]" />
            <button
              type="button"
              disabled={drafts.length === 0}
              onClick={() => clearDrafts()}
              className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] hover:text-[var(--bad)] disabled:opacity-40 transition-colors"
            >
              {t("colombia.c.wizard.clear")}
            </button>
          </span>
        </div>

        {saved && (
          <p className="text-[11px] text-[var(--good)] mt-1.5">{t("colombia.c.wizard.saved")}</p>
        )}

        {drafts.length > 0 && (
          <ul className="grid gap-1 mt-2">
            {drafts.slice(0, 6).map((d) => (
              <li
                key={d.id}
                className="flex items-center justify-between gap-2 border border-[var(--hairline-2)] rounded-[2px] px-2 py-1 bg-[var(--paper)]"
              >
                <span className="min-w-0">
                  <span className="block text-xs text-[var(--ink)] truncate">
                    {d.municipality} · {COLOMBIA_DEPT_NAMES[d.dept_code]}
                  </span>
                  <span className="block kicker text-[var(--ink-3)] truncate">
                    {fmtDateTime(d.ts, lang)} · {t("colombia.c.wizard.draft_members", { n: d.members })} ·{" "}
                    {t(`colombia.c.dwelling.${d.dwelling_status}`)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => removeDraft(d.id)}
                  className="font-mono text-[10px] text-[var(--ink-3)] hover:text-[var(--bad)] transition-colors shrink-0"
                  aria-label={t("colombia.c.wizard.delete")}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</span>
      <span className="block mt-1">{children}</span>
      {hint && <span className="block text-[10px] text-[var(--ink-3)] mt-0.5">{hint}</span>}
    </label>
  );
}
