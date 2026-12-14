// VII · the research intake (schema ia-research-intake-v3), lifted from the
// standalone draft form and set into the landing's join section.
//
// Copy, catalog, option lists, limits and validation come from the shared pure
// module (server/research-intake/ia-research-intake.ts) that the API uses too,
// so client and server rules cannot drift. The intake copy is Spanish only; the
// landing chrome around it (spanish-only note, relock prompt, honeypot label)
// is es/en/pt. Ranking and checkbox labels use the landing's theme titles in
// the page language (VERTICALS ids 1..10 map 1:1 to theme n); the module's
// short labels are the fallback.
//
// Submit logic (in-flight guard, one submission_id per page session, outcome
// mapping) lives in ./intake-submit.ts. The confirmation (closing ceremony) is
// the parent's, reached only on 200 persisted:true. No analytics, no logging of
// field values; the form is excluded from session replay (ph-no-capture).

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { InstitutoContent, InstitutoLang } from "@/lib/instituto-content";
import {
  AVAILABILITY,
  disabledForOthers,
  disabledForSlot,
  FIELD_COPY,
  FORM_COPY,
  INTAKE_COUNTRIES,
  LIMITS,
  normalizeAmount,
  PUBLICATION_FORMAT,
  RATE_BASIS,
  RESTRICTIONS,
  VERTICALS,
  validateForm,
  verticalOptionLabel,
  visibleConditionals,
  type FormState,
  type Option,
  type RankingChoices,
  type RankingSlot,
  type RestrictionValue,
  type UiFieldKey,
} from "@server/research-intake/ia-research-intake";
import { GATE_MESSAGE, GateForm } from "./GateForm";
import { liveErrors, orderedErrors, type FieldErrors, type Submitter } from "./intake-submit";
import type { GateMessage } from "./state";

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------

const PREFIX = "inv-intake";
const fieldId = (k: UiFieldKey) => `${PREFIX}-${k}`;
const helpId = (k: UiFieldKey) => `${PREFIX}-${k}-help`;
const errorId = (k: UiFieldKey) => `${PREFIX}-${k}-error`;
const optionId = (k: UiFieldKey, v: string | number) => `${PREFIX}-${k}-${v}`;
const RANKING_HELP_ID = `${PREFIX}-ranking-help`;
const SAVE_FAILED_ID = `${PREFIX}-save-failed`;
const SUMMARY_HEADING_ID = `${PREFIX}-summary-heading`;
/** The intake copy is Spanish; country names follow it. */
const FORM_LANG = "es";

/**
 * Element that receives focus from the error summary: the control, or the first
 * option of a group. For other_verticals, with the current state, the target is
 * the first checked box that overlaps the ranking (the one to uncheck), else the
 * first checked box, else the first enabled box: a ranked, unchecked box is
 * disabled and focus() on it does nothing.
 */
export function focusTargetId(k: UiFieldKey, state?: FormState): string {
  switch (k) {
    case "other_verticals": {
      if (state) {
        const ranked = disabledForOthers([state.vertical_choice_1, state.vertical_choice_2, state.vertical_choice_3]);
        const checked = (id: number) => state.other_verticals.includes(id);
        const target =
          VERTICALS.find((v) => checked(v.id) && ranked.has(v.id)) ??
          VERTICALS.find((v) => checked(v.id)) ??
          VERTICALS.find((v) => !ranked.has(v.id));
        if (target) return optionId(k, target.id);
      }
      return optionId(k, VERTICALS[0]!.id);
    }
    case "availability":
      return optionId(k, AVAILABILITY[0]!.value);
    case "rate_basis":
      return optionId(k, RATE_BASIS[0]!.value);
    case "publication_format":
      return optionId(k, PUBLICATION_FORMAT[0]!.value);
    case "institutional_restrictions":
      return optionId(k, RESTRICTIONS[0]!.value);
    default:
      return fieldId(k);
  }
}

/** Failed submit: focus the error summary (announced via role=alert), then its first error link. */
export function focusSummary(
  box: { focus(): void; querySelector(selector: string): { focus(): void } | null } | null,
): void {
  if (!box) return;
  box.focus();
  box.querySelector("a[href]")?.focus();
}

/** "3. <theme title>" from the landing content, else the module's short label. */
export function verticalLabels(themes: InstitutoContent["themes"]["items"]): Map<number, string> {
  const out = new Map<number, string>();
  for (const v of VERTICALS) {
    const title = themes.find((it) => it.n === v.id)?.title?.trim();
    out.set(v.id, title ? `${v.id}. ${title}` : verticalOptionLabel(v));
  }
  return out;
}

function countryOptions(): Array<{ code: string; label: string }> {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([FORM_LANG], { type: "region" });
  } catch {
    names = null;
  }
  return INTAKE_COUNTRIES.map((code) => ({ code, label: names?.of(code) ?? code })).sort((a, b) =>
    a.label.localeCompare(b.label, FORM_LANG),
  );
}

function describedBy(k: UiFieldKey, errors: FieldErrors, extra: string[] = []): string {
  const ids = [...extra];
  if (FIELD_COPY[k].help) ids.push(helpId(k));
  if (errors[k]) ids.push(errorId(k));
  return ids.join(" ");
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function Marker({ required }: { required: boolean }) {
  return (
    <span className="inst-marker">
      {required ? FORM_COPY.requiredMarker : FORM_COPY.optionalMarker}
    </span>
  );
}

function Help({ k }: { k: UiFieldKey }) {
  if (!FIELD_COPY[k].help) return null;
  return (
    <p id={helpId(k)} className="inst-hint">
      {FIELD_COPY[k].help}
    </p>
  );
}

function FieldError({ k, errors }: { k: UiFieldKey; errors: FieldErrors }) {
  const msg = errors[k];
  if (!msg) return null;
  return (
    <p id={errorId(k)} className="inst-error">
      <span className="font-medium">{FORM_COPY.errorPrefix}</span> {msg}
    </p>
  );
}

function TextField(props: {
  k: UiFieldKey;
  value: string;
  required: boolean;
  errors: FieldErrors;
  onChange: (v: string) => void;
  multiline?: boolean;
  maxLength?: number;
  type?: "text" | "email" | "tel";
  extra?: Record<string, string | boolean>;
  className?: string;
}) {
  const { k, value, required, errors, onChange, multiline, maxLength, type = "text", extra, className } = props;
  const common = {
    id: fieldId(k),
    name: k,
    value,
    maxLength,
    "aria-describedby": describedBy(k, errors) || undefined,
    "aria-invalid": errors[k] ? true : undefined,
    "aria-required": required ? true : undefined,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    ...extra,
  };
  return (
    <div className="inst-field">
      <label htmlFor={fieldId(k)} className="inst-label">
        {FIELD_COPY[k].label}
        <Marker required={required} />
      </label>
      <Help k={k} />
      {multiline ? (
        <textarea {...common} rows={5} className={className ?? "inst-input inst-textarea"} />
      ) : (
        <input {...common} type={type} className={className ?? "inst-input"} />
      )}
      <FieldError k={k} errors={errors} />
    </div>
  );
}

function Group(props: { k: UiFieldKey; required: boolean; errors: FieldErrors; children: ReactNode; grid?: boolean }) {
  const { k, required, errors, children, grid } = props;
  return (
    <fieldset className="inst-fieldset" aria-describedby={describedBy(k, errors) || undefined}>
      <legend className="inst-label">
        {FIELD_COPY[k].label}
        <Marker required={required} />
      </legend>
      <Help k={k} />
      <div className={grid ? "inst-checks" : "inst-radios"}>{children}</div>
      <FieldError k={k} errors={errors} />
    </fieldset>
  );
}

function RadioGroup<V extends string>(props: {
  k: UiFieldKey;
  options: readonly Option<V>[];
  value: V | "";
  errors: FieldErrors;
  onChange: (v: V) => void;
}) {
  const { k, options, value, errors, onChange } = props;
  return (
    <Group k={k} required errors={errors}>
      {options.map((o) => (
        <label key={o.value} htmlFor={optionId(k, o.value)} className={`inst-radio${value === o.value ? " is-on" : ""}`}>
          <input
            type="radio"
            id={optionId(k, o.value)}
            name={k}
            value={o.value}
            checked={value === o.value}
            aria-invalid={errors[k] ? true : undefined}
            onChange={() => onChange(o.value)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </Group>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${PREFIX}-s-${id}`} className="inst-form-section">
      <h3 id={`${PREFIX}-s-${id}`} className="inst-form-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

const SLOTS: readonly { slot: RankingSlot; key: "vertical_choice_1" | "vertical_choice_2" | "vertical_choice_3" }[] = [
  { slot: 1, key: "vertical_choice_1" },
  { slot: 2, key: "vertical_choice_2" },
  { slot: 3, key: "vertical_choice_3" },
];

// ---------------------------------------------------------------------------
// Form
// ---------------------------------------------------------------------------

export function IntakeForm({
  themes,
  form,
  setForm,
  lang,
  submitter,
  reauth,
  onSaved,
}: {
  themes: InstitutoContent["themes"]["items"];
  form: FormState;
  setForm: (update: (f: FormState) => FormState) => void;
  lang: InstitutoLang;
  /** One per page session (its submission_id is reused on every retry, and replaced after a save). */
  submitter: Submitter;
  reauth: (password: string) => Promise<GateMessage | null>;
  onSaved: (duplicate: boolean) => void;
}) {
  const t = useT();
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [sending, setSending] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  /** The failure was the body size (client check or a 413), not a transient error. */
  const [tooLarge, setTooLarge] = useState(false);
  const websiteRef = useRef<HTMLInputElement | null>(null);
  const [summaryTick, setSummaryTick] = useState(0);
  const [relock, setRelock] = useState(false);
  const [relockBusy, setRelockBusy] = useState(false);
  const [relockMsg, setRelockMsg] = useState<GateMessage | null>(null);
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const submitButtonRef = useRef<HTMLButtonElement | null>(null);
  const countries = useMemo(countryOptions, []);
  const labels = useMemo(() => verticalLabels(themes), [themes]);

  useEffect(() => {
    if (summaryTick > 0) focusSummary(summaryRef.current);
  }, [summaryTick]);

  // A failed save: the button was disabled while sending, so focus fell to <body>.
  useEffect(() => {
    if (saveFailed && !sending) submitButtonRef.current?.focus();
  }, [saveFailed, sending]);

  const allErrors = useMemo(() => validateForm(form), [form]);
  const errors: FieldErrors = useMemo(
    () => (attempted ? { ...serverErrors, ...allErrors } : liveErrors(form)),
    [attempted, serverErrors, allErrors, form],
  );
  const summary = attempted ? orderedErrors(errors) : [];
  const visible = visibleConditionals(form);
  const choices: RankingChoices = [form.vertical_choice_1, form.vertical_choice_2, form.vertical_choice_3];
  const rankedIds = disabledForOthers(choices);
  const amountGiven = normalizeAmount(form.rate_amount) !== null;

  function set<K extends UiFieldKey>(k: K, v: FormState[K]) {
    setForm((s) => ({ ...s, [k]: v }));
    if (serverErrors[k]) setServerErrors(({ [k]: _drop, ...rest }) => rest);
    if (saveFailed) setSaveFailed(false);
    if (tooLarge) setTooLarge(false);
  }

  function toggleOther(id: number, checked: boolean) {
    setForm((s) => ({
      ...s,
      other_verticals: checked ? [...s.other_verticals, id] : s.other_verticals.filter((x) => x !== id),
    }));
  }

  function toggleRestriction(v: RestrictionValue, checked: boolean) {
    setForm((s) => ({
      ...s,
      institutional_restrictions: checked
        ? [...s.institutional_restrictions, v]
        : s.institutional_restrictions.filter((x) => x !== v),
    }));
  }

  async function send() {
    if (submitter.inFlight) return;
    setSaveFailed(false);
    setTooLarge(false);
    if (Object.keys(validateForm(form)).length > 0) {
      setAttempted(true);
      setSummaryTick((n) => n + 1);
      return;
    }
    setSending(true);
    const out = await submitter.submit(form, lang, websiteRef.current?.value ?? "");
    setSending(false);
    if (out.kind === "saved") onSaved(out.duplicate);
    else if (out.kind === "invalid") {
      setServerErrors(out.errors);
      setAttempted(true);
      setSummaryTick((n) => n + 1);
    } else if (out.kind === "locked") {
      setRelockMsg(null);
      setRelock(true);
    } else if (out.kind === "too_large") {
      setTooLarge(true);
      setSaveFailed(true);
    } else if (out.kind === "failed") setSaveFailed(true);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending || relock) return;
    void send();
  }

  async function onRelock(password: string) {
    setRelockBusy(true);
    const msg = await reauth(password);
    setRelockBusy(false);
    if (msg) {
      setRelockMsg(msg);
      return;
    }
    setRelock(false);
    void send();
  }

  function focusField(k: UiFieldKey) {
    const el = document.getElementById(focusTargetId(k, form));
    if (!el) return;
    el.focus();
    el.scrollIntoView?.({ block: "center" });
  }

  return (
    // The whole intake sits on a light card (light token scope) inside the dark band.
    <div className="inst-join inst-intake-card" data-theme="light">
      {lang !== "es" && (
        <p className="kicker inst-accent mb-4" lang={lang}>
          {t("instituto.form.spanish_only")}
        </p>
      )}
      <div lang="es" className="inst-intake-intro">
        {FORM_COPY.intro.map((p) => (
          <p key={p.slice(0, 24)}>{p}</p>
        ))}
      </div>

      <form
        noValidate
        onSubmit={onSubmit}
        lang="es"
        className="inst-form ph-no-capture"
        data-ph-mask
        aria-busy={sending || undefined}
        inert={relock || undefined}
      >
        {summary.length > 0 && (
          <div ref={summaryRef} tabIndex={-1} role="alert" aria-labelledby={SUMMARY_HEADING_ID} className="inst-summary">
            <p id={SUMMARY_HEADING_ID} className="inst-summary-title">
              {FORM_COPY.errorSummaryHeading}
            </p>
            <ul>
              {summary.map(({ key, message }) => (
                <li key={key}>
                  <a
                    href={`#${focusTargetId(key, form)}`}
                    onClick={(ev) => {
                      ev.preventDefault();
                      focusField(key);
                    }}
                    className="inline-flex min-h-[44px] items-center"
                  >
                    {FIELD_COPY[key].label}: {message}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ---- Contacto ---- */}
        <Section id="contact" title={FORM_COPY.sections.contact}>
          <div className="inst-form-grid">
            <TextField
              k="email"
              type="email"
              value={form.email}
              required
              errors={errors}
              maxLength={LIMITS.email + 6}
              extra={{ autoComplete: "email", inputMode: "email", spellCheck: false }}
              onChange={(v) => set("email", v)}
            />
            <TextField
              k="whatsapp"
              type="tel"
              value={form.whatsapp}
              required
              errors={errors}
              maxLength={32}
              extra={{ autoComplete: "tel", inputMode: "tel" }}
              onChange={(v) => set("whatsapp", v)}
            />
            <div className="inst-field">
              <label htmlFor={fieldId("country")} className="inst-label">
                {FIELD_COPY.country.label}
                <Marker required />
              </label>
              <Help k="country" />
              <select
                id={fieldId("country")}
                name="country"
                autoComplete="country"
                value={form.country}
                aria-describedby={describedBy("country", errors) || undefined}
                aria-invalid={errors.country ? true : undefined}
                aria-required
                onChange={(e) => set("country", e.target.value)}
                className="inst-input inst-select"
              >
                <option value="" disabled>
                  {FORM_COPY.countryPlaceholder}
                </option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
                <option value="other">{FORM_COPY.countryOtherOption}</option>
              </select>
              <FieldError k="country" errors={errors} />
            </div>
            {visible.country_other && (
              <TextField
                k="country_other"
                value={form.country_other}
                required
                errors={errors}
                maxLength={LIMITS.country_other}
                extra={{ autoComplete: "country-name" }}
                onChange={(v) => set("country_other", v)}
              />
            )}
            <TextField
              k="institution"
              value={form.institution}
              required
              errors={errors}
              maxLength={LIMITS.institution}
              extra={{ autoComplete: "organization" }}
              onChange={(v) => set("institution", v)}
            />
            <TextField
              k="role"
              value={form.role}
              required
              errors={errors}
              maxLength={LIMITS.role}
              extra={{ autoComplete: "organization-title" }}
              onChange={(v) => set("role", v)}
            />
          </div>
        </Section>

        {/* ---- Sobre ti ---- */}
        <Section id="about" title={FORM_COPY.sections.about}>
          <TextField
            k="full_name"
            value={form.full_name}
            required
            errors={errors}
            maxLength={LIMITS.full_name}
            extra={{ autoComplete: "name" }}
            onChange={(v) => set("full_name", v)}
          />
        </Section>

        {/* ---- Verticales ---- */}
        <Section id="verticals" title={FORM_COPY.sections.verticals}>
          <p id={RANKING_HELP_ID} className="inst-intake-help">
            {FORM_COPY.rankingHelp}
          </p>
          {SLOTS.map(({ slot, key }) => {
            const value = form[key];
            const disabled = disabledForSlot(slot, choices);
            const required = slot === 1;
            return (
              <div key={key} className="inst-field">
                <label htmlFor={fieldId(key)} className="inst-label">
                  {FIELD_COPY[key].label}
                  <Marker required={required} />
                </label>
                <Help k={key} />
                <select
                  id={fieldId(key)}
                  name={key}
                  value={value === null ? "" : String(value)}
                  aria-describedby={describedBy(key, errors, [RANKING_HELP_ID])}
                  aria-invalid={errors[key] ? true : undefined}
                  aria-required={required ? true : undefined}
                  onChange={(e) => set(key, e.target.value === "" ? null : Number(e.target.value))}
                  className="inst-input inst-select"
                >
                  {required ? (
                    <option value="" disabled>
                      {FORM_COPY.placeholder}
                    </option>
                  ) : (
                    <option value="">{FORM_COPY.optionalEmpty}</option>
                  )}
                  {VERTICALS.map((v) => (
                    <option key={v.id} value={String(v.id)} disabled={disabled.has(v.id) && v.id !== value}>
                      {labels.get(v.id)}
                    </option>
                  ))}
                </select>
                <FieldError k={key} errors={errors} />
              </div>
            );
          })}

          <Group k="other_verticals" required={false} errors={errors} grid>
            {VERTICALS.map((v) => {
              const checked = form.other_verticals.includes(v.id);
              // In the ranking → disabled, unless already checked: then it stays
              // enabled (and errored) so the participant can uncheck it.
              const isDisabled = rankedIds.has(v.id) && !checked;
              return (
                <label
                  key={v.id}
                  htmlFor={optionId("other_verticals", v.id)}
                  className={`inst-check${checked ? " is-on" : ""}${isDisabled ? " cursor-not-allowed text-[var(--ink-3)]" : ""}`}
                >
                  <input
                    type="checkbox"
                    id={optionId("other_verticals", v.id)}
                    name="other_verticals"
                    value={String(v.id)}
                    checked={checked}
                    disabled={isDisabled}
                    aria-invalid={errors.other_verticals ? true : undefined}
                    onChange={(e) => toggleOther(v.id, e.target.checked)}
                  />
                  <span>{labels.get(v.id)}</span>
                </label>
              );
            })}
          </Group>
        </Section>

        {/* ---- Disponibilidad y condiciones ---- */}
        <Section id="availability" title={FORM_COPY.sections.availability}>
          <RadioGroup
            k="availability"
            options={AVAILABILITY}
            value={form.availability}
            errors={errors}
            onChange={(v) => set("availability", v)}
          />
          {visible.availability_other && (
            <TextField
              k="availability_other"
              value={form.availability_other}
              required
              errors={errors}
              maxLength={LIMITS.availability_other}
              onChange={(v) => set("availability_other", v)}
            />
          )}
          <TextField
            k="unavailable_dates"
            value={form.unavailable_dates}
            required={false}
            errors={errors}
            multiline
            maxLength={LIMITS.unavailable_dates}
            onChange={(v) => set("unavailable_dates", v)}
          />
          <RadioGroup
            k="rate_basis"
            options={RATE_BASIS}
            value={form.rate_basis}
            errors={errors}
            onChange={(v) => set("rate_basis", v)}
          />
          {visible.rate_other && (
            <TextField
              k="rate_other"
              value={form.rate_other}
              required
              errors={errors}
              maxLength={LIMITS.rate_other}
              onChange={(v) => set("rate_other", v)}
            />
          )}
          {visible.rate_amount && (
            <TextField
              k="rate_amount"
              value={form.rate_amount}
              required={false}
              errors={errors}
              className="inst-input max-w-[16rem]"
              extra={{ inputMode: "decimal", autoComplete: "off" }}
              onChange={(v) => set("rate_amount", v)}
            />
          )}
          {visible.rate_currency && (
            <TextField
              k="rate_currency"
              value={form.rate_currency}
              required={amountGiven}
              errors={errors}
              className="inst-input max-w-[8rem] uppercase"
              extra={{ autoCapitalize: "characters", autoComplete: "off", spellCheck: false }}
              onChange={(v) => set("rate_currency", v)}
            />
          )}
          <RadioGroup
            k="publication_format"
            options={PUBLICATION_FORMAT}
            value={form.publication_format}
            errors={errors}
            onChange={(v) => set("publication_format", v)}
          />
        </Section>

        {/* ---- Red y fuentes ---- */}
        <Section id="network" title={FORM_COPY.sections.network}>
          <TextField
            k="invitees"
            value={form.invitees}
            required={false}
            errors={errors}
            multiline
            maxLength={LIMITS.invitees}
            onChange={(v) => set("invitees", v)}
          />
          <TextField
            k="networks"
            value={form.networks}
            required={false}
            errors={errors}
            multiline
            maxLength={LIMITS.networks}
            onChange={(v) => set("networks", v)}
          />
          <TextField
            k="data_sources"
            value={form.data_sources}
            required={false}
            errors={errors}
            multiline
            maxLength={LIMITS.data_sources}
            onChange={(v) => set("data_sources", v)}
          />
          <Group k="institutional_restrictions" required errors={errors}>
            {RESTRICTIONS.map((o) => {
              const on = form.institutional_restrictions.includes(o.value);
              return (
                <label
                  key={o.value}
                  htmlFor={optionId("institutional_restrictions", o.value)}
                  className={`inst-check${on ? " is-on" : ""}`}
                >
                  <input
                    type="checkbox"
                    id={optionId("institutional_restrictions", o.value)}
                    name="institutional_restrictions"
                    value={o.value}
                    checked={on}
                    aria-invalid={errors.institutional_restrictions ? true : undefined}
                    onChange={(e) => toggleRestriction(o.value, e.target.checked)}
                  />
                  <span>{o.label}</span>
                </label>
              );
            })}
          </Group>
          <TextField
            k="restriction_details"
            value={form.restriction_details}
            required={form.institutional_restrictions.includes("other")}
            errors={errors}
            multiline
            maxLength={LIMITS.restriction_details}
            onChange={(v) => set("restriction_details", v)}
          />
        </Section>

        {/* Honeypot: no person sees or reaches it; the request sends whatever it holds (a bot fills it). */}
        <div className="inst-hp" aria-hidden>
          <label htmlFor={`${PREFIX}-website`}>{t("instituto.form.honeypot")}</label>
          <input ref={websiteRef} id={`${PREFIX}-website`} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>

        <div className="inst-form-foot">
          <button
            ref={submitButtonRef}
            type="submit"
            disabled={sending}
            aria-describedby={saveFailed ? SAVE_FAILED_ID : undefined}
            className="inst-cta tap-target"
          >
            {sending ? FORM_COPY.sending : FORM_COPY.submit}
            {!sending && <span aria-hidden>→</span>}
          </button>
          {saveFailed && (
            <p id={SAVE_FAILED_ID} role="alert" className="inst-error m-0">
              <span className="font-medium">{FORM_COPY.errorPrefix}</span> {tooLarge ? FORM_COPY.tooLarge : FORM_COPY.saveFailed}
            </p>
          )}
          <p role="status" aria-live="polite" className="sr-only">
            {sending ? FORM_COPY.sending : ""}
          </p>
        </div>
      </form>

      {relock && (
        <div className="inst-relock">
          <div className="inst-relock-panel" role="dialog" aria-modal="false" aria-labelledby={`${PREFIX}-relock`}>
            <p id={`${PREFIX}-relock`} className="inst-relock-title">
              {t("instituto.form.relock")}
            </p>
            <GateForm
              compact
              autoFocus
              busy={relockBusy}
              message={relockMsg ? t(GATE_MESSAGE[relockMsg]) : null}
              onSubmit={(pw) => void onRelock(pw)}
              onCancel={() => setRelock(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
