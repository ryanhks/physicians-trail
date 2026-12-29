export const STORAGE_KEY = "physicians-trail-progress";
export const STORAGE_VERSION = 1;

function unavailable(message) {
  return { ok: false, value: null, error: message };
}

export function getBrowserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createStorage(adapter = getBrowserStorage(), key = STORAGE_KEY, locks = globalThis.navigator?.locks) {
  // Compare the full envelope so pre-revision saves and resets are also detected.
  let baseline;
  let revision = 0;
  const stale = { ...unavailable("Progress changed in another tab."), conflict: true };

  function changed() {
    try {
      return adapter && baseline !== undefined && adapter.getItem(key) !== baseline;
    } catch {
      return false;
    }
  }

  async function write(state) {
    const message = state === null ? "Saved progress could not be cleared." : "Progress cannot be saved in this browser session.";
    if (!adapter || baseline === undefined) return unavailable(message);
    try {
      // Snapshot before yielding. The game mutates the same state on the next action.
      const snapshot = structuredClone(state);
      const commit = () => {
        if (adapter.getItem(key) !== baseline) return stale;
        const next = snapshot === null ? null :
          JSON.stringify({ storageVersion: STORAGE_VERSION, revision: revision + 1, state: snapshot });
        if (next === null) adapter.removeItem(key);
        else adapter.setItem(key, next);
        revision++;
        baseline = next;
        return { ok: true, error: null };
      };
      // Serialize even simultaneous writes where Web Locks are available.
      return locks?.request ? await locks.request(key, commit) : commit();
    } catch {
      return unavailable(message);
    }
  }

  return {
    key,
    changed,
    load() {
      if (!adapter) return unavailable("Local progress storage is unavailable. This session will still work.");
      try {
        baseline = adapter.getItem(key);
        if (baseline === null) return { ok: true, value: null, error: null };
        const parsed = JSON.parse(baseline);
        if (parsed?.storageVersion !== STORAGE_VERSION || !parsed.state || typeof parsed.state !== "object") {
          return unavailable("Saved progress used an unsupported format and was ignored.");
        }
        revision = Number.isSafeInteger(parsed.revision) ? parsed.revision : 0;
        return { ok: true, value: parsed.state, error: null };
      } catch {
        return unavailable("Saved progress could not be read and was ignored.");
      }
    },
    save: (state) => write(state),
    clear: () => write(null),
  };
}
