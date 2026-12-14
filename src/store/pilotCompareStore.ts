import { create } from "zustand";

/**
 * Compare-tray for pilots. Hard cap at 3: the compare view is unreadable
 * beyond that. Persistence is a pluggable sink: WorkspaceSync binds it to the
 * signed-in user's saved_item(kind=compare_pilots) after the one-time local
 * migration. Nothing here reads or writes localStorage any more.
 */

const MAX = 3;
let sink: ((slugs: string[]) => void) | null = null;

function persist(slugs: string[]) {
  sink?.(slugs);
}

interface State {
  slugs: string[];
  toggle: (slug: string) => void;
  clear: () => void;
  set: (slugs: string[]) => void;
}

export const usePilotCompareStore = create<State>((set, get) => ({
  slugs: [],
  toggle: (slug) => {
    const current = get().slugs;
    let next: string[];
    if (current.includes(slug)) {
      next = current.filter((s) => s !== slug);
    } else if (current.length >= MAX) {
      // Replace the oldest selection.
      next = [...current.slice(1), slug];
    } else {
      next = [...current, slug];
    }
    persist(next);
    set({ slugs: next });
  },
  clear: () => {
    persist([]);
    set({ slugs: [] });
  },
  set: (slugs) => {
    const next = slugs.slice(0, MAX);
    persist(next);
    set({ slugs: next });
  },
}));

/** Hydrate from the server copy and route every later change to `s`. */
export function bindPilotCompareSink(initial: string[], s: (slugs: string[]) => void): void {
  sink = null;
  usePilotCompareStore.setState({ slugs: initial.slice(0, MAX) });
  sink = s;
}

/** Sign-out / account switch: forget the sink and the previous user's tray. */
export function unbindPilotCompareSink(): void {
  sink = null;
  usePilotCompareStore.setState({ slugs: [] });
}

export const PILOT_COMPARE_MAX = MAX;
