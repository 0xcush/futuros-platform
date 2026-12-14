/**
 * Engagement-state machine for persona profiles — localStorage backed.
 *
 * State graph (free transitions in any direction; no enforcement of forward-only):
 *   cold → introduced → engaged → champion
 *
 * Schema (versioned for future migrations):
 *   localStorage["futuros_persona_engagement_v1"] = {
 *     "<persona-id>": { state, note?, updated_at }
 *   }
 *
 * This is a per-browser convenience for the demo — no server sync, no PII.
 * A small pub/sub keeps cards and detail views in sync within one tab.
 */

import { useSyncExternalStore } from "react";
import type {
  EngagementRecord,
  EngagementState,
} from "@/types/persona-profile";

const STORAGE_KEY = "futuros_persona_engagement_v1";

type Map = Record<string, EngagementRecord>;

const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function readMap(): Map {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as Map;
  } catch {}
  return {};
}

function writeMap(map: Map) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {}
  notify();
}

export function getEngagement(personaId: string): EngagementRecord | null {
  return readMap()[personaId] ?? null;
}

export function getEngagementState(personaId: string): EngagementState {
  return readMap()[personaId]?.state ?? "cold";
}

export function setEngagement(
  personaId: string,
  state: EngagementState,
  note?: string,
) {
  const map = readMap();
  map[personaId] = {
    state,
    note: note?.trim() ? note.trim() : undefined,
    updated_at: new Date().toISOString(),
  };
  writeMap(map);
}

export function clearEngagement(personaId: string) {
  const map = readMap();
  delete map[personaId];
  writeMap(map);
}

export function getAllEngagements(): Map {
  return readMap();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  // Cross-tab sync via the storage event.
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) cb();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(cb);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

/**
 * React hook returning the current engagement record (or null) for a persona.
 * Re-renders whenever any setEngagement call fires.
 */
export function useEngagement(personaId: string): EngagementRecord | null {
  return useSyncExternalStore(
    subscribe,
    () => readMap()[personaId] ?? null,
    () => null,
  );
}

export function useAllEngagements(): Map {
  return useSyncExternalStore(subscribe, readMap, () => ({}));
}
