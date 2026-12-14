import { useCallback, useEffect, useRef, useState, type FormEvent, type TouchEvent } from "react";
import { hashedAnalyticsId, identifyLead, track } from "@/lib/analytics";

/**
 * /deck — DocSend-style viewer for the investor pitch.
 *
 * The email gate is the only unlock. Slides are served one at a time from
 * /api/deck-slide, which checks the httpOnly cookie set by /api/deck-access.
 * The images are not in public/, so a direct URL without the cookie is a 401.
 *
 * Language is an explicit choice on this page: `?lang=es` or `?lang=en` wins,
 * otherwise the last choice in localStorage, otherwise English. It does not
 * follow the site locale or the browser language.
 */

type DeckLang = "en" | "es";

const COPY = {
  kicker: "Private deck",
  gate: "Enter your email to view the Futuros deck.",
  email: "Email",
  name: "Name",
  company: "Company",
  optional: "optional",
  submit: "View the deck",
  busy: "One moment",
  error_email: "That email is not valid.",
  error_generic: "We could not open the deck. Try again.",
  missing: "This slide is not on the server.",
  prev: "Previous",
  next: "Next",
  slide: "Slide",
  keys: "Arrow keys to move",
  language: "Deck language",
};

const COPY_ES = {
  kicker: "Deck privado",
  gate: "Ingresa tu correo para ver el deck de Futuros.",
  email: "Correo",
  name: "Nombre",
  company: "Organización",
  optional: "opcional",
  submit: "Ver el deck",
  busy: "Un momento",
  error_email: "Ese correo no es válido.",
  error_generic: "No pudimos abrir el deck. Inténtalo de nuevo.",
  missing: "Esta diapositiva no está en el servidor.",
  prev: "Anterior",
  next: "Siguiente",
  slide: "Diapositiva",
  keys: "Flechas para moverse",
  language: "Idioma del deck",
};

const LANG_KEY = "futuros.deck.lang";

function initialDeckLang(): DeckLang {
  if (typeof window === "undefined") return "en";
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (q === "es" || q === "en") return q;
  } catch {
    /* ignore malformed location */
  }
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored === "es" || stored === "en") return stored;
  } catch {
    /* private mode */
  }
  return "en";
}

type Phase = "checking" | "gate" | "deck";

function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1) : "";
}

function slideSrc(n: number, lang: DeckLang): string {
  return `/api/deck-slide?n=${n}&lang=${lang}`;
}

function LangSwitch({
  lang,
  label,
  onChoose,
}: {
  lang: DeckLang;
  label: string;
  onChoose: (next: DeckLang) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-1 font-mono text-[11px] tracking-[0.14em]">
      {(["en", "es"] as const).map((code) => {
        const on = lang === code;
        return (
          <button
            key={code}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChoose(code)}
            className={`h-7 px-1.5 uppercase ${on ? "text-[var(--accent)] font-semibold" : "text-[var(--ink-3)]"}`}
          >
            {code}
          </button>
        );
      })}
    </div>
  );
}

export function DeckPage() {
  const [lang, setLang] = useState<DeckLang>(initialDeckLang);
  const s = lang === "es" ? COPY_ES : COPY;
  const [phase, setPhase] = useState<Phase>("checking");
  const [slides, setSlides] = useState(0);
  const [index, setIndex] = useState(0);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const seen = useRef(new Set<string>());
  const completed = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const langRef = useRef(lang);
  langRef.current = lang;

  useEffect(() => {
    const root = document.documentElement;
    const prev = root.getAttribute("lang");
    root.setAttribute("lang", lang);
    return () => {
      if (prev == null) root.removeAttribute("lang");
      else root.setAttribute("lang", prev);
    };
  }, [lang]);

  useEffect(() => {
    let meta = document.querySelector('meta[name="robots"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      document.head.appendChild(meta);
    }
    const prev = meta.getAttribute("content");
    meta.setAttribute("content", "noindex, nofollow");
    return () => {
      if (created) meta?.remove();
      else if (prev != null) meta?.setAttribute("content", prev);
    };
  }, []);

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const res = await fetch("/api/deck-access", { credentials: "same-origin" });
        const data = (await res.json()) as { unlocked?: boolean; slides?: number };
        if (cancel) return;
        if (data.unlocked && (data.slides ?? 0) > 0) {
          setSlides(data.slides ?? 0);
          setPhase("deck");
        } else {
          setPhase("gate");
          track("deck_gate_view", { lang: langRef.current });
        }
      } catch {
        if (!cancel) {
          setPhase("gate");
          track("deck_gate_view", { lang: langRef.current });
        }
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  const chooseLang = useCallback(
    (next: DeckLang) => {
      const from = langRef.current;
      if (next === from) return;
      setLang(next);
      try {
        localStorage.setItem(LANG_KEY, next);
      } catch {
        /* private mode */
      }
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("lang", next);
        history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        /* ignore */
      }
      track("deck_lang_switch", { from, to: next, slide: phase === "deck" ? index + 1 : 0 });
    },
    [phase, index],
  );

  const go = useCallback(
    (next: number) => {
      setIndex((cur) => {
        const clamped = Math.max(0, Math.min(slides - 1, next));
        return clamped === cur ? cur : clamped;
      });
    },
    [slides],
  );

  useEffect(() => {
    if (phase !== "deck" || slides < 1) return;
    setMissing(false);
    const n = index + 1;
    const seenKey = `${lang}:${n}`;
    if (!seen.current.has(seenKey)) {
      seen.current.add(seenKey);
      track("deck_slide_view", { slide: n, slides, lang });
    }
    if (n === slides && !completed.current) {
      completed.current = true;
      track("deck_complete", { slides, lang });
    }
    for (const i of [index - 1, index + 1]) {
      if (i < 0 || i >= slides) continue;
      const img = new Image();
      img.src = slideSrc(i + 1, lang);
    }
    stageRef.current?.focus();
  }, [phase, index, slides, lang]);

  useEffect(() => {
    if (phase !== "deck") return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        go(index + 1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") {
        e.preventDefault();
        go(index - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, index, go]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setError(s.error_email);
      return;
    }
    setBusy(true);
    const active = langRef.current;
    try {
      const domain = emailDomain(trimmed.toLowerCase());
      const res = await fetch("/api/deck-access", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmed,
          name: name.trim() || undefined,
          company: company.trim() || undefined,
          referrer: typeof document !== "undefined" ? document.referrer : undefined,
          lang: active,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; slides?: number };
      if (!res.ok || !data.ok) {
        setError(data.error === "invalid email" ? s.error_email : s.error_generic);
        return;
      }
      const id = await hashedAnalyticsId(trimmed);
      if (id) {
        identifyLead(id, {
          email: trimmed.toLowerCase(),
          identify_reason: "deck",
          email_domain: domain,
          ...(name.trim() ? { name: name.trim() } : {}),
          ...(company.trim() ? { company: company.trim() } : {}),
        });
      }
      track("deck_email_submit", {
        via: "client",
        email_domain: domain,
        has_name: !!name.trim(),
        has_company: !!company.trim(),
        lang: active,
      });
      const status = await fetch("/api/deck-access", { credentials: "same-origin" });
      const opened = (await status.json()) as { unlocked?: boolean; slides?: number };
      if (!opened.unlocked || !opened.slides) {
        setError(s.error_generic);
        return;
      }
      setSlides(opened.slides);
      setIndex(0);
      setPhase("deck");
    } catch {
      setError(s.error_generic);
    } finally {
      setBusy(false);
    }
  }

  const onTouchStart = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    if (!t) return;
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    const t = e.changedTouches[0];
    touch.current = null;
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy)) return;
    go(index + (dx < 0 ? 1 : -1));
  };

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-white text-[var(--ink)]">
      <header className="flex items-center justify-between px-4 sm:px-6 h-12 shrink-0">
        <div className="text-[15px] font-semibold tracking-tight text-[var(--accent)]">Futuros</div>
        <div className="flex items-center gap-3">
          <div className="font-mono text-[11px] tracking-[0.14em] uppercase text-[var(--ink-3)]">{s.kicker}</div>
          <LangSwitch lang={lang} label={s.language} onChoose={chooseLang} />
        </div>
      </header>

      {phase === "checking" && <div className="flex-1" />}

      {phase === "gate" && (
        <main className="flex-1 flex items-center justify-center px-4 pb-16">
          <form onSubmit={onSubmit} className="w-full max-w-[420px]" noValidate>
            <p className="text-[17px] leading-snug text-[var(--ink)] mb-6">{s.gate}</p>
            <label className="block mb-3">
              <span className="block text-[12px] font-medium text-[var(--ink-2)] mb-1">{s.email}</span>
              <input
                type="email"
                name="email"
                required
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(ev) => setEmail(ev.target.value)}
                data-ph-mask
                className="w-full h-11 px-3 rounded-md border border-[var(--hairline)] bg-white text-[15px] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="block mb-3">
              <span className="block text-[12px] font-medium text-[var(--ink-2)] mb-1">
                {s.name} <span className="font-normal text-[var(--ink-3)]">({s.optional})</span>
              </span>
              <input
                type="text"
                name="name"
                autoComplete="name"
                value={name}
                onChange={(ev) => setName(ev.target.value)}
                data-ph-mask
                className="w-full h-11 px-3 rounded-md border border-[var(--hairline)] bg-white text-[15px] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="block mb-4">
              <span className="block text-[12px] font-medium text-[var(--ink-2)] mb-1">
                {s.company} <span className="font-normal text-[var(--ink-3)]">({s.optional})</span>
              </span>
              <input
                type="text"
                name="company"
                autoComplete="organization"
                value={company}
                onChange={(ev) => setCompany(ev.target.value)}
                data-ph-mask
                className="w-full h-11 px-3 rounded-md border border-[var(--hairline)] bg-white text-[15px] outline-none focus:border-[var(--accent)]"
              />
            </label>
            {error && (
              <p className="text-[13px] text-[#9b2c2c] mb-3" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-md bg-[var(--accent)] text-white text-[14px] font-semibold disabled:opacity-60"
            >
              {busy ? s.busy : s.submit}
            </button>
          </form>
        </main>
      )}

      {phase === "deck" && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div
            ref={stageRef}
            tabIndex={-1}
            className="flex-1 min-h-0 flex items-center justify-center px-3 sm:px-8 outline-none"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            {missing ? (
              <p className="text-[15px] text-[var(--ink-2)]">{s.missing}</p>
            ) : (
              <img
                key={`${lang}-${index}`}
                src={slideSrc(index + 1, lang)}
                alt={`${s.slide} ${index + 1} / ${slides}`}
                draggable={false}
                onContextMenu={(ev) => ev.preventDefault()}
                onLoad={() => setMissing(false)}
                onError={() => setMissing(true)}
                width={4320}
                height={2430}
                decoding="async"
                className="max-h-full max-w-full h-auto w-auto object-contain select-none shadow-[0_8px_40px_rgba(17,69,126,0.12)] [image-rendering:high-quality]"
              />
            )}
          </div>
          <div className="h-14 shrink-0 flex items-center justify-center gap-3 px-4">
            <button
              type="button"
              aria-label={s.prev}
              disabled={index <= 0}
              onClick={() => go(index - 1)}
              className="h-9 w-9 rounded-md border border-[var(--hairline)] text-[var(--accent)] disabled:opacity-30"
            >
              ←
            </button>
            <span className="font-mono text-[13px] tabular-nums text-[var(--ink-2)] min-w-[4.5rem] text-center">
              {index + 1} / {slides}
            </span>
            <button
              type="button"
              aria-label={s.next}
              disabled={index >= slides - 1}
              onClick={() => go(index + 1)}
              className="h-9 w-9 rounded-md border border-[var(--hairline)] text-[var(--accent)] disabled:opacity-30"
            >
              →
            </button>
            <span className="hidden sm:inline text-[12px] text-[var(--ink-3)] ml-2">{s.keys}</span>
          </div>
        </div>
      )}
    </div>
  );
}
