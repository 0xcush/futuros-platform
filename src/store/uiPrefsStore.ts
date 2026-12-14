import { create } from "zustand";
import { setHapticsEnabled } from "@/lib/haptics";

export type ReducedMotionOverride = "system" | "on" | "off";

interface UiPrefsState {
  haptics: boolean;
  reducedMotionOverride: ReducedMotionOverride;
  setHaptics: (v: boolean) => void;
  setReducedMotionOverride: (v: ReducedMotionOverride) => void;
}

export interface UiPrefsPersisted {
  haptics?: boolean;
  reducedMotionOverride?: ReducedMotionOverride;
}

let sink: ((p: UiPrefsPersisted) => void) | null = null;

function persist(state: UiPrefsState) {
  sink?.({ haptics: state.haptics, reducedMotionOverride: state.reducedMotionOverride });
}

// Defaults until WorkspaceSync hydrates from user_preference(key=ui); nothing
// is read from localStorage any more.
setHapticsEnabled(true);

export const useUiPrefsStore = create<UiPrefsState>((set, get) => ({
  haptics: true,
  reducedMotionOverride: "system",

  setHaptics: (v) => {
    setHapticsEnabled(v);
    set({ haptics: v });
    persist(get());
  },

  setReducedMotionOverride: (v) => {
    set({ reducedMotionOverride: v });
    persist(get());
  },
}));

export function bindUiPrefsSink(initial: UiPrefsPersisted, s: (p: UiPrefsPersisted) => void): void {
  sink = null;
  const haptics = initial.haptics ?? true;
  setHapticsEnabled(haptics);
  useUiPrefsStore.setState({ haptics, reducedMotionOverride: initial.reducedMotionOverride ?? "system" });
  sink = s;
}

export function unbindUiPrefsSink(): void {
  sink = null;
}
