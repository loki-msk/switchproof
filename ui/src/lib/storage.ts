import type { PackId, PersistedState, SessionState } from "../types";
import { PACK_ID_LIST } from "./shared";

export const STORAGE_KEY = "switchproof.console.v1";

export function emptySession(): SessionState {
  return {
    mappingVersion: 1,
    exclusions: {},
    staged: null,
    stageError: null,
    stageUnknown: null,
    approved: false,
    approvedAt: null,
    finaliseError: null,
    finaliseUnknown: false,
    finalised: null,
    notarisation: null,
  };
}

export function emptyState(): PersistedState {
  return {
    version: 1,
    rev: 0,
    activePackId: "support",
    consent: { source: false, target: false },
    sessions: {},
    log: [],
  };
}

/** Read persisted console state, discarding anything malformed rather than guessing. */
export function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Partial<PersistedState> | null;
    if (!parsed || parsed.version !== 1) return emptyState();
    const sessions: Partial<Record<PackId, SessionState>> = {};
    for (const packId of PACK_ID_LIST) {
      const stored = parsed.sessions?.[packId];
      if (stored && typeof stored === "object") {
        sessions[packId] = { ...emptySession(), ...stored };
      }
    }
    return {
      version: 1,
      rev: typeof parsed.rev === "number" && Number.isFinite(parsed.rev) && parsed.rev >= 0 ? Math.floor(parsed.rev) : 0,
      activePackId: PACK_ID_LIST.includes(parsed.activePackId as PackId)
        ? (parsed.activePackId as PackId)
        : "support",
      consent: {
        source: parsed.consent?.source === true,
        target: parsed.consent?.target === true,
      },
      sessions,
      log: Array.isArray(parsed.log) ? parsed.log.slice(-250) : [],
    };
  } catch {
    return emptyState();
  }
}

export function saveState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be blocked or full. The in-memory console still works for this visit.
  }
}
