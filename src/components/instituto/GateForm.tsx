import { useId, useState, type FormEvent } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { GateMessage } from "./state";

/** i18n key for each gate message. */
export const GATE_MESSAGE: Record<GateMessage, string> = {
  wrong: "instituto.gate.error.wrong",
  rate: "instituto.gate.error.rate",
  unavailable: "instituto.gate.error.unavailable",
  expired: "instituto.gate.error.expired",
  network: "instituto.gate.error.network",
};

/**
 * The shared-password form. Used full size on the gate and compact over the
 * intake form when the session expires mid-application (the fields underneath
 * stay as they are).
 */
export function GateForm({
  onSubmit,
  busy,
  message,
  compact = false,
  autoFocus = false,
  onCancel,
}: {
  onSubmit: (password: string) => void;
  busy: boolean;
  message: string | null;
  compact?: boolean;
  autoFocus?: boolean;
  onCancel?: () => void;
}) {
  const t = useT();
  const id = useId();
  const [password, setPassword] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    onSubmit(password);
  };

  return (
    <form onSubmit={submit} className={`inst-gate-form${compact ? " is-compact" : ""}`} noValidate>
      <label htmlFor={`${id}-pw`} className="inst-label">
        {t("instituto.gate.label")}
      </label>
      <div className="inst-gate-row">
        <input
          id={`${id}-pw`}
          name="password"
          type="password"
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          required
          autoFocus={autoFocus}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${id}-err` : undefined}
          className="inst-input"
        />
        <button type="submit" disabled={busy || !password} className="inst-cta tap-target">
          {busy ? t("instituto.gate.busy") : t("instituto.gate.submit")}
          {!busy && <span aria-hidden>→</span>}
        </button>
      </div>
      <p id={`${id}-err`} role="alert" className="inst-error">
        {message ?? ""}
      </p>
      {onCancel && (
        <button type="button" onClick={onCancel} className="inst-link tap-target">
          {t("instituto.ui.cancel")}
        </button>
      )}
    </form>
  );
}
