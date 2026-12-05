import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiDeleteJourney,
  apiLoadJourney,
  apiSaveJourney,
  isPersistentAuthToken,
} from "./journey-api";
import { emptyJourney, type JourneyState } from "./types";

const KEY = "yaduk.journey.v1";
const LEGACY_KEY_SARTHI = "sarthi.journey.v1";
const LEGACY_KEY_QUESTLINE = "questline.journey.v1";

function hasMeaningfulProgress(s: JourneyState): boolean {
  return (
    s.stage !== "intro" ||
    s.profile !== null ||
    s.ideas.length > 0 ||
    s.blueprint !== null ||
    s.xp > 0
  );
}

function writeLocalJourney(state: JourneyState) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked */
  }
}

function clearLocalJourney() {
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(LEGACY_KEY_SARTHI);
    window.localStorage.removeItem(LEGACY_KEY_QUESTLINE);
  } catch {
    /* ignore */
  }
}

export type UseJourneyOptions = {
  token?: string | null | undefined;
  isGuest?: boolean | undefined;
  authLoading?: boolean | undefined;
};

export function useJourney(options?: UseJourneyOptions) {
  const token = options?.token ?? null;
  const isGuest = Boolean(options?.isGuest);
  const authLoading = Boolean(options?.authLoading);

  const [state, setState] = useState<JourneyState>(emptyJourney);
  const [hydrated, setHydrated] = useState(false);

  const latestStateRef = useRef<JourneyState>(emptyJourney);
  latestStateRef.current = state;

  const syncedTokenRef = useRef<string | null>(null);
  const skipNextSyncRef = useRef<boolean>(true);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    try {
      const raw =
        window.localStorage.getItem(KEY) ||
        window.localStorage.getItem(LEGACY_KEY_SARTHI) ||
        window.localStorage.getItem(LEGACY_KEY_QUESTLINE);
      if (raw) {
        skipNextSyncRef.current = true;
        setState({ ...emptyJourney, ...(JSON.parse(raw) as JourneyState) });
      }
    } catch {
      /* ignore corrupt state */
    }
    setHydrated(true);

    const onSessionCleared = () => {
      cancelPendingSave();
      syncedTokenRef.current = null;
      skipNextSyncRef.current = true;
      setState(emptyJourney);
      clearLocalJourney();
    };

    window.addEventListener("yaduk:session_cleared", onSessionCleared);
    window.addEventListener("sarthi:session_cleared", onSessionCleared);
    return () => {
      cancelPendingSave();
      window.removeEventListener("yaduk:session_cleared", onSessionCleared);
      window.removeEventListener("sarthi:session_cleared", onSessionCleared);
    };
  }, [cancelPendingSave]);

  // Hydrate authenticated user's saved workspace from Neon PostgreSQL
  useEffect(() => {
    if (!hydrated || authLoading) return;

    if (isGuest || !isPersistentAuthToken(token)) {
      cancelPendingSave();
      syncedTokenRef.current = null;
      return;
    }

    if (syncedTokenRef.current === token) return;

    let cancelled = false;
    apiLoadJourney(token)
      .then((res) => {
        if (cancelled) return;
        if (res.unauthorized || res.error) {
          // Do not overwrite DB if backend rejected auth or was unreachable
          return;
        }

        if (res.exists && res.state) {
          const merged: JourneyState = {
            ...emptyJourney,
            ...res.state,
            stage:
              res.state.stage && res.state.stage !== "intro"
                ? res.state.stage
                : "discovery",
          };
          skipNextSyncRef.current = true;
          syncedTokenRef.current = token;
          setState(merged);
          writeLocalJourney(merged);
          return;
        }

        // First sign-in on DB: push existing local non-intro state if present
        syncedTokenRef.current = token;
        const localCurrent = latestStateRef.current;
        if (hasMeaningfulProgress(localCurrent)) {
          void apiSaveJourney(token, localCurrent);
        }
      })
      .catch(() => {
        /* retain local state cleanly if offline */
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, authLoading, token, isGuest, cancelPendingSave]);

  // Persist changes to Neon PostgreSQL when an authenticated session is synced
  useEffect(() => {
    if (!hydrated) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }
    if (isGuest || !isPersistentAuthToken(token) || syncedTokenRef.current !== token) {
      return;
    }

    cancelPendingSave();
    saveTimerRef.current = setTimeout(() => {
      void apiSaveJourney(token, state);
    }, 350);

    return () => {
      cancelPendingSave();
    };
  }, [state, hydrated, token, isGuest, cancelPendingSave]);

  const update = useCallback((patch: Partial<JourneyState>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      writeLocalJourney(next);
      return next;
    });
  }, []);

  const award = useCallback((xp: number, badge?: string) => {
    setState((prev) => {
      const next: JourneyState = {
        ...prev,
        xp: prev.xp + xp,
        badges:
          badge && !prev.badges.includes(badge) ? [...prev.badges, badge] : prev.badges,
      };
      writeLocalJourney(next);
      return next;
    });
  }, []);

  const reset = useCallback(
    (resetOptions?: { syncRemote?: boolean | undefined }) => {
      cancelPendingSave();
      clearLocalJourney();
      skipNextSyncRef.current = true;
      setState(emptyJourney);

      if (resetOptions?.syncRemote && !isGuest && isPersistentAuthToken(token)) {
        void apiDeleteJourney(token);
      }
    },
    [cancelPendingSave, isGuest, token],
  );

  return { state, update, award, reset, hydrated };
}
