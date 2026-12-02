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

export function createStorage(adapter = getBrowserStorage()) {
  return {
    load() {
      if (!adapter) {
        return unavailable("Local progress storage is unavailable. This session will still work.");
      }

      try {
        const raw = adapter.getItem(STORAGE_KEY);
        if (raw === null) {
          return { ok: true, value: null, error: null };
        }

        const parsed = JSON.parse(raw);
        if (!parsed || parsed.storageVersion !== STORAGE_VERSION || typeof parsed.state !== "object") {
          return unavailable("Saved progress used an unsupported format and was ignored.");
        }

        return { ok: true, value: parsed.state, error: null };
      } catch {
        return unavailable("Saved progress could not be read and was ignored.");
      }
    },

    save(state) {
      if (!adapter) {
        return unavailable("Progress cannot be saved in this browser session.");
      }

      try {
        adapter.setItem(
          STORAGE_KEY,
          JSON.stringify({ storageVersion: STORAGE_VERSION, state }),
        );
        return { ok: true, value: state, error: null };
      } catch {
        return unavailable("Progress cannot be saved in this browser session.");
      }
    },

    clear() {
      if (!adapter) {
        return unavailable("There is no browser storage to clear.");
      }

      try {
        adapter.removeItem(STORAGE_KEY);
        return { ok: true, value: null, error: null };
      } catch {
        return unavailable("Saved progress could not be cleared.");
      }
    },
  };
}
