import { create } from "zustand";

/**
 * Compare-tray for personas (cap 4). Persists through a sink bound by
 * WorkspaceSync to saved_item(kind=compare_personas); no localStorage.
 */

const MAX = 4;
let sink: ((ids: string[]) => void) | null = null;

function persist(ids: string[]) {
  sink?.(ids);
}

interface State {
  ids: string[];
  toggle: (id: string) => void;
  clear: () => void;
  set: (ids: string[]) => void;
}

export const usePersonaCompareStore = create<State>((set, get) => ({
  ids: [],
  toggle: (id) => {
    const current = get().ids;
    let next: string[];
    if (current.includes(id)) {
      next = current.filter((x) => x !== id);
    } else if (current.length >= MAX) {
      next = [...current.slice(1), id];
    } else {
      next = [...current, id];
    }
    persist(next);
    set({ ids: next });
  },
  clear: () => {
    persist([]);
    set({ ids: [] });
  },
  set: (ids) => {
    const next = ids.slice(0, MAX);
    persist(next);
    set({ ids: next });
  },
}));

/** Hydrate from the server copy and route every later change to `s`. */
export function bindPersonaCompareSink(initial: string[], s: (ids: string[]) => void): void {
  sink = null;
  usePersonaCompareStore.setState({ ids: initial.slice(0, MAX) });
  sink = s;
}

export function unbindPersonaCompareSink(): void {
  sink = null;
  usePersonaCompareStore.setState({ ids: [] });
}

export const PERSONA_COMPARE_MAX = MAX;
