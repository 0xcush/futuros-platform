import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

// Auto-load every namespace JSON under ./es, ./en, ./pt. New namespace files are
// picked up automatically — no manual import wiring needed. Keys are namespaced by
// convention (e.g. "metodologia.title"), so cross-file key collisions are not expected;
// if two files share a key, alphabetical file order decides (stable).
//
// bun-test guard: import.meta.glob is a Vite build-time feature that bun's test
// runner does not implement, so evaluating this module under `bun test` would
// throw TypeError before any mock.module(...) in a later-ordered test file can
// intercept it (file ordering is platform-dependent — macOS passed, linux CI
// failed). The try/catch makes the module import-safe everywhere: under Vite the
// call site is statically expanded at build time (the transform applies inside
// try/catch, so production dicts are unaffected); under bun test the call throws
// and we fall back to empty modules — tests that need dicts mock this module.
// Do NOT replace this with a `typeof import.meta.glob === "function"` guard:
// Vite rewrites the call expression but not a bare typeof access, so that guard
// would evaluate false at runtime in production and silently ship empty dicts.
let modules: Record<string, Record<string, unknown>> = {};
try {
  modules = import.meta.glob<Record<string, unknown>>(
    "./{es,en,pt}/*.json",
    { eager: true },
  );
} catch {
  // bun test (no import.meta.glob) — keep empty; mocks provide dicts.
}

export type Lang = "es" | "en" | "pt";
export const LANGS: Lang[] = ["es", "en", "pt"];

type Dict = Record<string, string>;

function assignStrings(target: Dict, raw: Record<string, unknown> | undefined): void {
  if (!raw) return;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string" && v.length > 0) target[k] = v;
  }
}

const dicts: Record<Lang, Dict> = { es: {}, en: {}, pt: {} };
for (const path of Object.keys(modules).sort()) {
  // Glob keys may arrive as "./es/x.json", "es/x.json" or an absolute path,
  // depending on Vite version — match the lang dir immediately before the file.
  const m = /(?:^|\/)(es|en|pt)\/[^/]+\.json$/.exec(path);
  if (!m) continue;
  const lang = m[1] as Lang;
  const mod = modules[path] as { default?: Record<string, unknown> };
  assignStrings(dicts[lang], mod.default ?? (mod as Record<string, unknown>));
}

const STORAGE_KEY = "futuros_lang";

function detectInitialLang(): Lang {
  if (typeof window === "undefined") return "es";
  try {
    const url = new URL(window.location.href);
    const fromUrl = (url.searchParams.get("lang") || "").toLowerCase();
    if (fromUrl === "es" || fromUrl === "en" || fromUrl === "pt") return fromUrl;
    const fromLs = localStorage.getItem(STORAGE_KEY);
    if (fromLs === "es" || fromLs === "en" || fromLs === "pt") return fromLs;
  } catch {}
  return "es";
}

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: string, params?: Record<string, string | number>) => string;
}

const Ctx = createContext<Ctx>({
  lang: "es",
  setLang: () => {},
  t: (k) => k,
});

const warned = new Set<string>();
function warnOnce(key: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[i18n] missing key "${key}" — renders as literal text to the user`);
}

function interpolate(input: string, params?: Record<string, string | number>): string {
  if (!params) return input;
  return input.replace(/\{(\w+)\}/g, (_, key) =>
    params[key] !== undefined ? String(params[key]) : `{${key}}`,
  );
}

export function I18nProvider({
  lang: forced,
  children,
}: {
  lang?: Lang;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(() => forced ?? detectInitialLang());

  // Sync forced prop changes
  useEffect(() => {
    if (forced) setLangState(forced);
  }, [forced]);

  // Sync with URL changes (popstate, presenter back/forward)
  useEffect(() => {
    if (forced) return;
    const onPop = () => {
      try {
        const url = new URL(window.location.href);
        const fromUrl = (url.searchParams.get("lang") || "").toLowerCase();
        if (fromUrl === "es" || fromUrl === "en" || fromUrl === "pt") {
          setLangState(fromUrl);
        }
      } catch {}
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [forced]);

  // Reflect lang to <html> attribute and localStorage
  useEffect(() => {
    try {
      document.documentElement.setAttribute("lang", lang);
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {}
  }, [lang]);

  // The document head is authored in Spanish in index.html and nothing ever updated it, so an
  // English reader had a browser tab reading "Futuros · atlas regional" on every route — and the
  // globally mounted Share button piped that stale title straight into navigator.share().
  //
  // The TITLE is no longer written here. It is a function of the route as well as the language,
  // and one `[lang]` effect could only ever produce one title for all 85 routes.
  // `<DocumentTitle/>` in src/routes/__tree.tsx owns `document.title` and `og:title` now; what is
  // left below is genuinely app-level and language-only.
  //
  // This fixes what a *reader* sees. It cannot fix social unfurls: crawlers read the pre-JS HTML,
  // so Slack/WhatsApp/LinkedIn previews stay per-language but not per-route until there are
  // per-route prerendered shells or an edge function. Deliberately not papered over here.
  useEffect(() => {
    try {
      // No `?? dicts.es[...]`: a missing key here would silently republish the
      // Spanish description under another language's URL. scripts/check-i18n.mjs
      // gates key parity, so the empty case cannot ship; if it ever did, the
      // guard inside `set` leaves the shell's own tag alone rather than lying.
      const description = dicts[lang]["app.description"] ?? "";
      const set = (selector: string, attr: string, value: string) => {
        const el = document.head.querySelector(selector);
        if (el && value) el.setAttribute(attr, value);
      };
      set('meta[name="description"]', "content", description);
      set('meta[property="og:description"]', "content", description);
      set('meta[property="og:locale"]', "content", { es: "es_LA", en: "en_US", pt: "pt_BR" }[lang]);
    } catch {}
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("lang", next);
      window.history.replaceState({}, "", url.toString());
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
  }, []);

  const value = useMemo<Ctx>(() => {
    const dict = dicts[lang];
    return {
      lang,
      setLang,
      t: (k, params) => {
        const hit = dict[k] ?? dicts.es[k];
        if (hit === undefined) {
          // Returning `k` keeps the UI alive in production, but the key is a truthy
          // string — so `t("x") || "fallback"` can never fire and the miss renders as
          // literal dot-text on screen. Make it loud in dev; scripts/check-i18n.mjs
          // gates it in CI.
          if (import.meta.env.DEV) warnOnce(k);
          return k;
        }
        return interpolate(hit, params);
      },
    };
  }, [lang, setLang]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT() {
  return useContext(Ctx).t;
}

export function useLang() {
  return useContext(Ctx);
}
