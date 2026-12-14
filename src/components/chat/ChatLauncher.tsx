// Mounts the floating launch button and the chat panel, and keeps the chat's
// page context in sync with what the visitor is looking at. Lives once at the
// app root (see __tree.tsx). The question itself reveals the stakeholder
// frame, so there is no persona gate — just one box, seeded by context.

import { lazy, Suspense, useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useLang } from "@/i18n/I18nProvider";
import { useCitations } from "@/components/citations/CitationDrawer";
import { useAtlasStore } from "@/store/atlasStore";
import { useChatStore } from "@/store/chatStore";
import { decodeShare } from "@/lib/chat-export";
import { CHAT_STRINGS } from "./strings";
import { registerInto } from "./register-citations";
import { pushBrowseTrail } from "./browse-trail";
import { resolvePageContext } from "./page-context";
import { trackChatComposerOpen, trackChatShareOpen } from "@/lib/chat-analytics";
import { isDeckPath } from "@/lib/deck-path";
import { isInvestigacionLandingPath } from "@/lib/instituto-path";

// The panel (markdown, viz, pilot cards, export) is the heaviest thing in the
// app shell, and most visits never open it. Load it on first open instead of
// shipping it in the entry chunk every mobile visitor parses before first paint.
const loadChatPanel = () => import("./ChatPanel");
const ChatPanel = lazy(() => loadChatPanel().then((m) => ({ default: m.ChatPanel })));

/** Parse country/parameter from the route + atlas selection. */
function usePageContext() {
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const search = useRouterState({ select: (st) => st.location.search as Record<string, unknown> });
  const countryIso = useAtlasStore((st) => st.countryIso);
  const openParameter = useAtlasStore((st) => st.openParameter);
  const setContext = useChatStore((st) => st.setContext);

  useEffect(() => {
    const ctx = resolvePageContext({
      pathname,
      search,
      atlasCountry: countryIso,
      atlasParameter: openParameter,
    });
    setContext(ctx);
    pushBrowseTrail({
      route: ctx.route ?? pathname,
      country: ctx.country,
      parameter: ctx.parameter,
    });
  }, [pathname, search, countryIso, openParameter, setContext]);
}

/**
 * Below lg the launcher floats over scrolling content (atlas sheet, lists).
 * Tuck it away while the reader scrolls down and bring it back on any scroll
 * up, so the last rows of a list scroll clear of it instead of ending under
 * it. Listens in the capture phase so inner scroll containers count too;
 * a route change or reopening resets it to shown.
 */
function useTuckOnScroll(open: boolean, pathname: string): boolean {
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    setTucked(false);
    if (open || typeof window === "undefined") return;
    const mobile = window.matchMedia("(max-width: 1023.98px)");
    const last = new WeakMap<object, number>();
    const onScroll = (e: Event) => {
      if (!mobile.matches) return;
      const el =
        e.target instanceof Element ? e.target : (document.scrollingElement ?? document.documentElement);
      const top = el.scrollTop;
      const prev = last.get(el);
      if (top <= 0) {
        last.set(el, 0);
        return setTucked(false);
      }
      // Keep the anchor until the move clears a few px, so a slow scroll
      // (1-3px per event) still adds up instead of resetting every event.
      if (prev === undefined) return void last.set(el, top);
      if (Math.abs(top - prev) <= 4) return;
      last.set(el, top);
      setTucked(top > prev);
    };
    const onMq = () => {
      if (!mobile.matches) setTucked(false);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    mobile.addEventListener("change", onMq);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      mobile.removeEventListener("change", onMq);
    };
  }, [open, pathname]);
  return tucked;
}

export function ChatLauncher() {
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const { lang } = useLang();
  const s = CHAT_STRINGS[lang];
  const open = useChatStore((st) => st.open);
  const togglePanel = useChatStore((st) => st.togglePanel);
  const loadShared = useChatStore((st) => st.loadShared);
  const ensureHydrated = useChatStore((st) => st.ensureHydrated);
  // Account history: a reload after a persisted turn has an id but no cached
  // turns — fetch the thread once so the panel reopens where the reader left.
  useEffect(() => {
    void ensureHydrated();
  }, [ensureHydrated]);
  const { registerCitations } = useCitations();
  // Mount the panel on first open and keep it mounted after (conversation
  // state, close animation and focus restore all live inside it).
  const [panelLoaded, setPanelLoaded] = useState(open);
  useEffect(() => {
    if (open) setPanelLoaded(true);
  }, [open]);
  usePageContext();
  const tucked = useTuckOnScroll(open, pathname);

  // Cmd/Ctrl+K toggles the panel from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!useChatStore.getState().open) trackChatComposerOpen("shortcut");
        togglePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePanel]);

  // Hydrate a shared conversation from #ask=<token>, then clear the hash so a
  // refresh doesn't re-open it and the URL stays clean.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const m = window.location.hash.match(/[#&]ask=([^&]+)/);
    if (!m) return;
    const payload = decodeShare(decodeURIComponent(m[1]));
    if (payload) {
      trackChatShareOpen();
      // loadShared opens the panel: that IS a composer open, on the share
      // surface — without it the funnel undercounts every shared-link entry.
      trackChatComposerOpen("share");
      const cites = loadShared(payload);
      registerInto(registerCitations, cites);
    }
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [loadShared, registerCitations]);

  // /chat is the chat; a second floating launcher there would open a modal
  // over the same thread.
  if (isDeckPath(pathname) || isInvestigacionLandingPath(pathname) || pathname === "/chat" || pathname.startsWith("/chat/")) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          // Warm the chunk on first touch/hover so the tap opens without a wait.
          onPointerEnter={() => void loadChatPanel()}
          onPointerDown={() => void loadChatPanel()}
          onFocus={() => void loadChatPanel()}
          onClick={() => {
            trackChatComposerOpen("launcher");
            togglePanel();
          }}
          aria-label={s.launch}
          // Tucked: out of the tab order and the a11y tree, not just invisible.
          inert={tucked}
          aria-hidden={tucked || undefined}
          // Focus-restore target for the panel: the button unmounts while the
          // modal is open, so the panel finds the remounted node by this hook
          // when the pre-open focus target no longer exists.
          data-chat-launcher
          // STYLE_GUIDE: 2px radius, no shadow/glow, weight 400, a mono glyph
          // (no sparkle), text on the accent fill = --accent-contrast (dark too).
          // z-[35]: above the AtlasSheet / CompareBar (z-30) it floats over, below
          // every scrim, drawer and dialog (z-40 drawers, InstallPrompt z-[45],
          // z-50 modals, coachmark z-[55], tour/panel z-[60]+, onboarding z-[80]).
          // Below lg the fixed MobileNav tab bar (h-12 + safe-area inset) owns
          // the bottom edge, so the button sits just above it; below sm it is a
          // 40px square (glyph only, label in aria-label) so it covers one
          // list cell's trailing edge instead of a row.
          className={`fixed z-[35] right-3 sm:right-6 bottom-[calc(3rem+env(safe-area-inset-bottom,0px)+0.5rem)] lg:bottom-6
                     flex items-center justify-center gap-2 size-10 sm:size-auto sm:h-9 sm:px-3
                     rounded-[2px] border border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]
                     text-[13px] hover:bg-[var(--accent-2)] hover:border-[var(--accent-2)]
                     transition-[background-color,border-color,opacity,transform] duration-[240ms]
                     ${tucked ? "opacity-0 translate-y-2 pointer-events-none" : "opacity-100 translate-y-0"}`}
        >
          <span aria-hidden className="font-mono text-[13px] leading-none">
            ›_
          </span>
          <span className="hidden sm:inline">{s.launch}</span>
        </button>
      )}
      {(panelLoaded || open) && (
        <Suspense fallback={null}>
          <ChatPanel />
        </Suspense>
      )}
    </>
  );
}
