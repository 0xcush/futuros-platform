import { create } from "zustand";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/analytics";

export type ZoomLevel = "region" | "country" | "state";
export type SheetSnap = "peek" | "half" | "full";

interface AtlasState {
  // Geography breadcrumb
  zoomLevel: ZoomLevel;
  countryIso: string | null;
  stateCode: string | null;

  // Right-pane
  openParameter: string | null; // slug of the currently expanded parameter card
  paneEngaged: boolean;          // when true, map fades to 30%

  // Map readiness
  mapReady: boolean;

  // Mobile-only: where the bottom-sheet rests. Desktop ignores this.
  // 'peek'  ≈ 18vh — kicker + title bar visible above the tab nav
  // 'half'  ≈ 58vh — comfortable reading without losing the map
  // 'full'  ≈ 92vh — content takes over while map remains behind
  sheetSnap: SheetSnap;

  setZoom: (level: ZoomLevel, opts?: { country?: string | null; state?: string | null }) => void;
  selectCountry: (iso3: string) => void;
  selectState: (code: string) => void;
  resetToRegion: () => void;
  toggleParameter: (slug: string) => void;
  closeParameter: () => void;
  setMapReady: (v: boolean) => void;
  setEngaged: (v: boolean) => void;
  setSheetSnap: (s: SheetSnap) => void;
}

export const useAtlasStore = create<AtlasState>((set, get) => ({
  zoomLevel: "region",
  countryIso: null,
  stateCode: null,
  openParameter: null,
  paneEngaged: false,
  mapReady: false,
  sheetSnap: "half",

  setZoom: (level, opts = {}) =>
    set({
      zoomLevel: level,
      countryIso: opts.country ?? get().countryIso,
      stateCode: opts.state ?? null,
    }),

  selectCountry: (iso3) => {
    // Which countries decision-makers actually drill into (single chokepoint
    // for every atlas selection path: map, list, deep-link).
    track("country_select", { iso: iso3, surface: "atlas" });
    set({
      zoomLevel: "country",
      countryIso: iso3,
      stateCode: null,
      paneEngaged: true,
      sheetSnap: "half",
    });
    // Tactile confirmation on supported devices (mobile only) — silent no-op
    // elsewhere. Wrapped to ensure store update is never blocked.
    try {
      haptic.bump();
    } catch {}
  },

  selectState: (code) =>
    set({
      zoomLevel: "state",
      stateCode: code,
      paneEngaged: true,
    }),

  resetToRegion: () =>
    set({
      zoomLevel: "region",
      countryIso: null,
      stateCode: null,
      openParameter: null,
      paneEngaged: false,
      sheetSnap: "peek",
    }),

  toggleParameter: (slug) =>
    set((s) => {
      const next = s.openParameter === slug ? null : slug;
      return {
        openParameter: next,
        paneEngaged: true,
        // Opening a parameter snaps to full so the 10-block layout has room.
        // Closing (toggle off) returns to half so the country overview is in
        // view alongside the map.
        sheetSnap: next ? "full" : "half",
      };
    }),

  closeParameter: () => set({ openParameter: null, sheetSnap: "half" }),

  setMapReady: (v) => set({ mapReady: v }),
  setEngaged: (v) => set({ paneEngaged: v }),
  setSheetSnap: (s) => set({ sheetSnap: s }),
}));
