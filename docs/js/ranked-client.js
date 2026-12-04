import { getBrowserStorage } from "./storage.js";

export function developmentProject(config) {
  if (config?.enabled !== true || config.environment !== "development" ||
    !/^[a-z0-9]{20}$/.test(config.projectRef) || !/^sb_publishable_[a-z0-9_-]+$/i.test(config.publishableKey)) return null;
  return { origin: "https://" + config.projectRef + ".supabase.co", key: config.publishableKey, ref: config.projectRef };
}

export async function loadRankedConfig(url, fetcher = fetch) {
  try {
    const response = await fetcher(url, { cache: "no-store" });
    return response.ok ? developmentProject(await response.json()) : null;
  } catch {
    return null;
  }
}

export class RankedClient {
  constructor(project, { storage = getBrowserStorage(), fetcher = fetch, locks = globalThis.navigator?.locks } = {}) {
    Object.assign(this, { project, storage, fetcher, locks });
    this.key = "physicians-trail-auth:" + project.ref;
  }

  savedSession() {
    try {
      return this.storage && !this.storageFailed ? JSON.parse(this.storage.getItem(this.key)) : this.memory ?? null;
    } catch {
      return this.memory ?? null;
    }
  }

  saveSession(session) {
    this.memory = session;
    try {
      if (session) this.storage?.setItem(this.key, JSON.stringify(session));
      else this.storage?.removeItem(this.key);
    } catch { this.storageFailed = true; }
  }

  async request(path, body, token) {
    let response;
    try {
      response = await this.fetcher(this.project.origin + path, {
        method: "POST", headers: {
          apikey: this.project.key, "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        }, body: JSON.stringify(body), signal: AbortSignal.timeout(18000),
      });
    } catch {
      throw new Error("The ranked server could not be reached. Try again to recover any saved result.");
    }
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.message ?? data?.msg ?? "The ranked request could not be completed.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  requestCode(email) { return this.request("/auth/v1/otp", { email, create_user: false }); }

  async verifyCode(email, token) {
    const session = await this.request("/auth/v1/verify", { email, token, type: "email" });
    this.acceptSession(session);
  }

  acceptSession(session) {
    this.saveSession({
      access_token: session.access_token, refresh_token: session.refresh_token,
      expires_at: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
      id: session.user.id,
    });
  }

  async currentSession() {
    const session = this.savedSession();
    if (!session || session.expires_at > Date.now() / 1000 + 30) return session;
    const refresh = async () => {
      const latest = this.savedSession();
      if (!latest || latest.expires_at > Date.now() / 1000 + 30) return latest;
      try {
        const session = await this.request("/auth/v1/token?grant_type=refresh_token", { refresh_token: latest.refresh_token });
        // An explicit sign-out in this or another tab supersedes an in-flight refresh.
        if (this.savedSession()?.refresh_token === latest.refresh_token) this.acceptSession(session);
      } catch (error) {
        if (error.status === 400 || error.status === 401) {
          if (this.savedSession()?.refresh_token === latest.refresh_token) this.saveSession(null);
        } else throw error;
      }
      return this.savedSession();
    };
    if (this.locks?.request) return this.locks.request(this.key, refresh);
    this.refreshing ??= refresh().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async signOut() {
    const session = this.savedSession();
    this.saveSession(null);
    if (session) await this.request("/auth/v1/logout?scope=local", {}, session.access_token).catch(() => {});
  }

  async rpc(name, params = {}) {
    const session = await this.currentSession();
    if (!session) throw new Error("Sign in with your roster-linked account to play ranked.");
    const result = await this.request("/rest/v1/rpc/trail_" + name, params, session.access_token);
    if (this.savedSession()?.id !== session.id) throw new Error("The signed-in account changed. Reopen Player record.");
    return result;
  }

  dashboard() { return this.rpc("dashboard"); }
  setNickname(display_name) { return this.rpc("set_nickname", { display_name }); }
  standings(unitId) { return this.rpc("standings", { p_unit: unitId }); }
  openCase(unitId, caseId) { return this.rpc("open_case", { p_unit: unitId, p_case: caseId }); }
  lockBase(unitId, caseId, answers) { return this.rpc("submit_base", { p_unit: unitId, p_case: caseId, p_answers: answers }); }
  lockChallenge(unitId, caseId, answer) { return this.rpc("submit_challenge", { p_unit: unitId, p_case: caseId, p_answer: answer }); }
}
