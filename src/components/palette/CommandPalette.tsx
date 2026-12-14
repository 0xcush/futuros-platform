import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useAtlasStore } from "@/store/atlasStore";
import { haptic } from "@/lib/haptics";
import { scoreItem } from "./match";
import {
  usePaletteItems,
  type PaletteItem,
  type PaletteKind,
} from "./usePaletteItems";

/* ─── Context: lets any chrome (TopNav, MobileNav) open the palette ──── */

interface PaletteCtx {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: boolean;
}

const Ctx = createContext<PaletteCtx | null>(null);

export function useCommandPalette(): PaletteCtx {
  const v = useContext(Ctx);
  if (!v) {
    // Defensive: outside the provider the trigger is a no-op rather than a crash.
    return { open: () => {}, close: () => {}, toggle: () => {}, isOpen: false };
  }
  return v;
}

const MAX_VISIBLE = 12;
const GROUP_ORDER: PaletteKind[] = ["route", "country", "parameter", "pilot", "persona"];

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function CommandPaletteProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  // Once opened, keep the deep (pilots/personas) queries enabled so re-opening
  // is instant — but never fetch before the first open.
  const [armed, setArmed] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);

  const open = useCallback(() => {
    triggerRef.current = (document.activeElement as HTMLElement) ?? null;
    setArmed(true);
    setIsOpen(true);
    haptic.tick();
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    // Return focus to whatever opened the palette.
    const el = triggerRef.current;
    if (el && typeof el.focus === "function") {
      requestAnimationFrame(() => el.focus());
    }
  }, []);

  const toggle = useCallback(() => {
    setIsOpen((v) => {
      if (!v) {
        triggerRef.current = (document.activeElement as HTMLElement) ?? null;
        setArmed(true);
        haptic.tick();
      }
      return !v;
    });
  }, []);

  // Global ⌘K / Ctrl+K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  const ctx = useMemo<PaletteCtx>(
    () => ({ open, close, toggle, isOpen }),
    [open, close, toggle, isOpen],
  );

  return (
    <Ctx.Provider value={ctx}>
      {children}
      {isOpen && <PaletteSurface armed={armed} onClose={close} />}
    </Ctx.Provider>
  );
}

/* ─── The surface (only mounted while open) ──────────────────────────── */

function PaletteSurface({ armed, onClose }: { armed: boolean; onClose: () => void }) {
  const t = useT();
  const { lang } = useLang();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const baseId = useId();
  const reduce = prefersReducedMotion();

  const { items } = usePaletteItems(armed, lang, t);

  // Filter + score + cap. With no query, show a default slate (routes first).
  const results = useMemo<PaletteItem[]>(() => {
    const q = query.trim();
    if (!q) {
      // Default view: the routes, in priority order.
      return items.filter((i) => i.kind === "route").slice(0, MAX_VISIBLE);
    }
    const scored = items
      .map((it) => ({ it, s: scoreItem(it.tokens, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);
    return scored.slice(0, MAX_VISIBLE).map((x) => x.it);
  }, [items, query]);

  // Group results by kind, preserving GROUP_ORDER and within-group score order.
  const groups = useMemo(() => {
    const byKind = new Map<PaletteKind, PaletteItem[]>();
    for (const r of results) {
      const arr = byKind.get(r.kind) ?? [];
      arr.push(r);
      byKind.set(r.kind, arr);
    }
    return GROUP_ORDER.filter((k) => byKind.has(k)).map((k) => ({
      kind: k,
      items: byKind.get(k)!,
    }));
  }, [results]);

  // Flat order matching visual order — what ↑/↓ traverse.
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Clamp the active index whenever the result set changes.
  useEffect(() => {
    setActiveIndex((i) => (flat.length === 0 ? 0 : Math.min(i, flat.length - 1)));
  }, [flat.length]);

  // Focus the input on mount; lock body scroll while open.
  useEffect(() => {
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Keep the active row scrolled into view.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const go = useCallback(
    (item: PaletteItem) => {
      haptic.tick();
      onClose();
      if (item.atlas) {
        // Navigate to the atlas URL and let it hydrate the store, rather than
        // writing the store and hoping the page agrees. Since the country moved
        // into the path, the atlas hydrates its selection FROM the
        // location on arrival — so a store write followed by `navigate("/atlas")`
        // would be undone by the country-less URL a beat later.
        const st = useAtlasStore.getState();
        const iso = item.atlas.country ?? st.countryIso;
        const parameter = item.atlas.parameter ?? st.openParameter ?? undefined;
        const search = parameter ? { parameter } : {};
        void navigate(
          iso
            ? ({ to: "/atlas/$iso", params: { iso }, search } as never)
            : ({ to: "/atlas", search } as never),
        );
        return;
      }
      if (item.to) void navigate({ to: item.to });
    },
    [navigate, onClose],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (flat.length === 0 ? 0 : (i + 1) % flat.length));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (flat.length === 0 ? 0 : (i - 1 + flat.length) % flat.length));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const item = flat[activeIndex];
      if (item) go(item);
      return;
    }
    if (e.key === "Tab") {
      // Trap focus: only the input is tabbable, so keep focus on it.
      e.preventDefault();
      inputRef.current?.focus();
    }
  };

  // Backdrop click closes; pointerdown so it beats the input blur race.
  const onBackdropDown = (e: React.PointerEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  const activeId = flat[activeIndex] ? `${baseId}-opt-${activeIndex}` : undefined;
  const listboxId = `${baseId}-listbox`;
  let flatCursor = 0;

  const surface = (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center px-4 pt-[12vh] bg-[var(--bg)]/80 backdrop-blur-sm"
      style={reduce ? undefined : { animation: "futuros-palette-fade 120ms ease-out" }}
      onPointerDown={onBackdropDown}
      role="presentation"
    >
      {!reduce && (
        <style>{`@keyframes futuros-palette-fade{from{opacity:0}to{opacity:1}}`}</style>
      )}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.aria.label")}
        className="w-full max-w-[560px] bg-[var(--bg-2)] border border-[var(--hairline)] rounded-[2px] z-[121] overflow-hidden"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Input row */}
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--hairline)]">
          <span aria-hidden className="font-mono text-[13px] text-[var(--ink-3)] leading-none">
            §
          </span>
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            enterKeyHint="go"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-label={t("palette.aria.label")}
            placeholder={t("palette.placeholder")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            className="flex-1 bg-transparent font-mono text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] outline-none border-none leading-none"
          />
          <kbd className="font-mono text-[9px] tracking-[0.14em] uppercase text-[var(--ink-3)] border border-[var(--hairline)] rounded-[2px] px-1 py-0.5 leading-none">
            esc
          </kbd>
        </div>

        {/* Results */}
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={t("palette.aria.label")}
          className="max-h-[52vh] overflow-y-auto py-1"
        >
          {flat.length === 0 && (
            <li
              role="presentation"
              className="px-3 py-4 text-center kicker text-[var(--ink-3)]"
            >
              {t("palette.empty")}
            </li>
          )}
          {groups.map((g) => (
            <li key={g.kind} role="presentation">
              <div className="kicker text-[var(--ink-3)] px-3 pt-2 pb-1">
                {t(`palette.group.${g.kind}`)}
              </div>
              <ul role="presentation">
                {g.items.map((item) => {
                  const idx = flatCursor++;
                  const active = idx === activeIndex;
                  return (
                    <li
                      key={item.id}
                      id={`${baseId}-opt-${idx}`}
                      data-idx={idx}
                      role="option"
                      aria-selected={active}
                      onPointerEnter={() => setActiveIndex(idx)}
                      onClick={() => go(item)}
                      className={`mx-1 cursor-pointer text-left border ${
                        active
                          ? "border-[var(--accent)] bg-[var(--paper-2)]"
                          : "border-transparent"
                      } hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            aria-hidden
                            className={`font-mono text-[11px] shrink-0 ${
                              active ? "text-[var(--accent)]" : "text-[var(--ink-3)]"
                            }`}
                          >
                            {item.glyph}
                          </span>
                          <span
                            className={`text-[13px] truncate ${
                              active ? "text-[var(--accent)]" : "text-[var(--ink)]"
                            } group-hover:text-[var(--accent)] transition-colors`}
                          >
                            {item.label}
                          </span>
                        </span>
                        {item.code && (
                          <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
                            {item.code}
                          </span>
                        )}
                      </div>
                      {item.sublabel && (
                        <div className="kicker mt-0.5 text-[var(--ink-3)] truncate pl-[19px]">
                          {item.sublabel}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>

        {/* Footer hint */}
        <div className="border-t border-[var(--hairline)] px-3 py-1.5 kicker text-[var(--ink-3)]">
          {t("palette.hint")}
        </div>
      </div>
    </div>
  );

  return createPortal(surface, document.body);
}
