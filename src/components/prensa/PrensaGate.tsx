import { useId, useRef, useState, type FormEvent } from "react";
import type { PrensaMessage } from "./usePrensa";

export const CONTACT_EMAIL = "marcus@futuros.xyz";

const MESSAGES: Record<PrensaMessage, string> = {
  wrong: "Contraseña incorrecta. Revísala e inténtalo de nuevo.",
  rate: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
  unavailable: "El acceso no está disponible en este momento. Inténtalo más tarde.",
  expired: "Tu sesión terminó. Escribe la contraseña otra vez.",
  network: "No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.",
};

/** Autofocus only with a fine pointer: on a phone it would throw the keyboard over the page on load. */
function finePointer(): boolean {
  try {
    return window.matchMedia("(pointer: fine)").matches;
  } catch {
    return false;
  }
}

export function PrensaGate({
  preparedFor,
  busy,
  message,
  onUnlock,
}: {
  preparedFor: string | null;
  busy: boolean;
  message: PrensaMessage | null;
  onUnlock: (password: string) => void;
}) {
  const id = useId();
  const [password, setPassword] = useState("");
  const [autoFocus] = useState(finePointer);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    onUnlock(password);
  };

  // When the on-screen keyboard opens, keep the field (and its button) in view.
  const onFocus = () => {
    window.setTimeout(() => inputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
  };

  const text = message ? MESSAGES[message] : "";

  return (
    <main className="pr-gate" aria-labelledby={`${id}-title`}>
      <div className="pr-wrap pr-gate-grid">
        <div className="pr-gate-intro">
          <p className="pr-kicker pr-accent">Documento confidencial</p>
          <h1 id={`${id}-title`} className="pr-gate-title">
            {preparedFor ?? " "}
          </h1>
        </div>
        <form onSubmit={submit} className="pr-gate-form" noValidate>
          <label htmlFor={`${id}-pw`} className="pr-label">
            Contraseña
          </label>
          <input
            ref={inputRef}
            id={`${id}-pw`}
            name="password"
            type="password"
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            autoFocus={autoFocus}
            enterKeyHint="go"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onFocus={onFocus}
            aria-invalid={message === "wrong" ? true : undefined}
            aria-describedby={`${id}-err ${id}-help`}
            className="pr-input"
          />
          <button type="submit" disabled={busy || !password} className="pr-button">
            {busy ? "Abriendo…" : "Abrir documento"}
          </button>
          <p id={`${id}-err`} role="alert" className={`pr-error${text ? " is-shown" : ""}`}>
            {text}
          </p>
          <p id={`${id}-help`} className="pr-help">
            ¿No tienes la contraseña? Escribe a{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="pr-link">
              {CONTACT_EMAIL}
            </a>
          </p>
        </form>
      </div>
    </main>
  );
}
