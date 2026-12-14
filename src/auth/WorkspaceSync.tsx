import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { useLang } from "@/i18n/I18nProvider";
import { track } from "@/lib/analytics";
import { bindChatModelSink, unbindChatModelSink } from "@/lib/chat-models";
import { bindPilotCompareSink, unbindPilotCompareSink } from "@/store/pilotCompareStore";
import { bindPersonaCompareSink, unbindPersonaCompareSink } from "@/store/personaCompareStore";
import { bindUiPrefsSink, unbindUiPrefsSink, type UiPrefsPersisted } from "@/store/uiPrefsStore";
import { readProgress, writeProgress, TOUR_VERSION } from "@/tour/storage";
import { migrateLocalState } from "./migrate-local-state";
import { CIVIC_QUERY_ROOT } from "./useCivic";
import { usePreference, WORKSPACE_QUERY_ROOT } from "./usePreference";
import { useSingletonSaved } from "./useSavedItems";
import { preferencesApi, savedApi } from "./workspace-api";
import { useWorkspaceUser } from "./workspace-auth";
import type { PreferenceKey, SavedKind, TourPreference } from "./workspace-types";

/**
 * Mounted once in the root route. Order matters:
 *   1. migrate this browser's localStorage into the account, once per browser
 *      and always insert-if-absent (a fresh device never overwrites the account);
 *   2. only then bind the stores, so an empty store never overwrites the freshly
 *      migrated server rows with [] before the queries have loaded.
 * When the signed-in user changes without a reload, the previous user's cached
 * workspace and store contents are dropped. Renders nothing.
 */
export function WorkspaceSync() {
  const { user, pending } = useWorkspaceUser();
  const qc = useQueryClient();
  const [migratedFor, setMigratedFor] = useState<string | null>(null);
  const lastUser = useRef<string | null>(null);

  useEffect(() => {
    const id = user?.id ?? null;
    if (lastUser.current !== null && lastUser.current !== id) {
      unbindPilotCompareSink();
      unbindPersonaCompareSink();
      unbindUiPrefsSink();
      unbindChatModelSink();
      qc.removeQueries({ queryKey: WORKSPACE_QUERY_ROOT });
      qc.removeQueries({ queryKey: CIVIC_QUERY_ROOT });
      setMigratedFor(null);
    }
    lastUser.current = id;
  }, [user?.id, qc]);

  useEffect(() => {
    if (pending || !user) return;
    let alive = true;
    void migrateLocalState(user.id, {
      setPreferences: (entries) => preferencesApi.set(entries as Array<{ key: PreferenceKey; value: unknown }>, { ifAbsent: true }),
      createSaved: (input) => savedApi.create({ kind: input.kind as SavedKind, name: input.name, payload: input.payload }, { ifAbsent: true }),
    })
      .then((r) => {
        if (r) track("preferences_migrated", { preferences: r.preferences, saved: r.saved, rejected: r.rejected.length });
      })
      .catch(() => {})
      .finally(() => {
        if (!alive) return;
        void qc.invalidateQueries({ queryKey: WORKSPACE_QUERY_ROOT });
        setMigratedFor(user.id);
      });
    return () => {
      alive = false;
    };
  }, [user?.id, pending, qc]);

  if (!user || migratedFor !== user.id) return null;
  return (
    <>
      <PilotCompareBinding />
      <PersonaCompareBinding />
      <UiPrefsBinding />
      <ChatModelBinding />
      <LangBinding />
      <TourBinding />
    </>
  );
}

function PilotCompareBinding() {
  const [payload, setPayload, { isLoaded }] = useSingletonSaved<{ slugs: string[] }>("compare_pilots", { slugs: [] });
  const setRef = useRef(setPayload);
  setRef.current = setPayload;
  useEffect(() => {
    if (!isLoaded) return;
    bindPilotCompareSink(payload.slugs, (slugs) => setRef.current({ slugs }));
  }, [isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps -- bind once per load; later changes flow through the sink
  return null;
}

function PersonaCompareBinding() {
  const [payload, setPayload, { isLoaded }] = useSingletonSaved<{ ids: string[] }>("compare_personas", { ids: [] });
  const setRef = useRef(setPayload);
  setRef.current = setPayload;
  useEffect(() => {
    if (!isLoaded) return;
    bindPersonaCompareSink(payload.ids, (ids) => setRef.current({ ids }));
  }, [isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function UiPrefsBinding() {
  const [ui, setUi, { isLoaded }] = usePreference<UiPrefsPersisted>("ui", {});
  const setRef = useRef(setUi);
  setRef.current = setUi;
  useEffect(() => {
    if (!isLoaded) return;
    bindUiPrefsSink(ui, (p) => setRef.current(p));
  }, [isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ChatModelBinding() {
  const [model, setModel, { isLoaded }] = usePreference<string | null>("chat_model", null);
  const setRef = useRef(setModel);
  setRef.current = setModel;
  useEffect(() => {
    if (!isLoaded) return;
    bindChatModelSink(model, (id) => setRef.current(id));
  }, [isLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Server lang wins once on load; afterwards every local change is pushed. */
function LangBinding() {
  const { lang, setLang } = useLang();
  const [serverLang, setServerLang, { isLoaded }] = usePreference<"es" | "en" | "pt" | null>("lang", null);
  const first = useRef(true);
  useEffect(() => {
    if (!isLoaded) return;
    if (first.current) {
      first.current = false;
      if (serverLang && serverLang !== lang) setLang(serverLang);
      return;
    }
    if (serverLang !== lang) setServerLang(lang);
  }, [isLoaded, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Mirror the tour "seen" flag both ways so a second device doesn't replay it. */
function TourBinding() {
  const [tour, setTour, { isLoaded }] = usePreference<TourPreference>("tour", {});
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    if (!isLoaded) return;
    const local = readProgress();
    if (tour.seen_version === TOUR_VERSION && !local.seen) {
      writeProgress({ markSeen: true, resumeAt: null, softClosed: false });
      return;
    }
    if (local.seen && tour.seen_version !== TOUR_VERSION) setTour({ ...tour, seen_version: TOUR_VERSION });
  }, [isLoaded, pathname, tour.seen_version]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
