import { getBrowserStorage } from "./storage.js";

const STORAGE_KEY = "physicians-trail-audio";
const FADE_MS = 650;
export const AUDIO_FILENAME = /^[a-z0-9][a-z0-9._-]*\.(mp3|ogg|opus|m4a|wav|webm)$/i;

const audioSlots = (names) => Object.fromEntries(names.map((name) => [name, { enabled: false, file: name + ".mp3" }]));

export const DEFAULT_AUDIO_MANIFEST = {
  defaults: { musicVolume: 0.4, effectsVolume: 0.65 },
  music: audioSlots(["main-menu", "island-map", "clinical-encounter", "chapter-complete"]),
  effects: audioSlots(["ui-click", "dialogue", "lab-results", "correct-answer", "incorrect-answer", "xp-earned", "codex-unlock", "chapter-complete"]),
};

const volumes = Object.keys(DEFAULT_AUDIO_MANIFEST.defaults);
const validVolume = (value) => typeof value === "number" && value >= 0 && value <= 1;

export async function loadAudioManifest(url, fetcher = fetch) {
  try {
    const fresh = new URL(url);
    fresh.searchParams.set("v", String(Date.now()));
    const response = await fetcher(fresh, { cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

const screenMusic = {
  title: "main-menu", campaign: "island-map", intro: "clinical-encounter", encounter: "clinical-encounter",
  feedback: "clinical-encounter", transition: "clinical-encounter", "final-challenge": "clinical-encounter",
  welcome: "main-menu", end: "chapter-complete",
};

export class GameAudio {
  constructor(manifestUrl, {
    storage = getBrowserStorage(), createAudio = (url) => {
      const media = new Audio();
      media.preload = "none";
      media.src = url;
      return media;
    },
    requestFrame = (callback) => requestAnimationFrame(callback),
    cancelFrame = (id) => cancelAnimationFrame(id),
  } = {}) {
    Object.assign(this, { manifestUrl, storage, createAudio, requestFrame, cancelFrame });
    this.manifest = DEFAULT_AUDIO_MANIFEST;
    this.preferences = { muted: false };
    try {
      const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
      if (typeof saved?.muted === "boolean") this.preferences.muted = saved.muted;
      for (const name of volumes) {
        if (validVolume(saved?.[name])) this.preferences[name] = saved[name];
      }
    } catch {
      // Preferences are optional in browsers with storage disabled.
    }
    this.clips = new Map();
    this.failed = new Set();
    this.activated = false;
    this.hidden = false;
  }

  configure(manifest) {
    this.manifest = manifest ?? DEFAULT_AUDIO_MANIFEST;
    this.onPreferencesChanged?.();
    this.syncMusic();
  }

  get muted() { return this.preferences.muted; }
  get canPlay() { return !this.muted && this.activated && !this.hidden; }

  volume(name) {
    const configured = this.manifest.defaults?.[name];
    return this.preferences[name] ?? (validVolume(configured) ? configured : DEFAULT_AUDIO_MANIFEST.defaults[name]);
  }

  savePreferences() {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.preferences));
    } catch {
      // Use the in-memory preferences for this session.
    }
    this.onPreferencesChanged?.();
  }

  toggleMute() {
    this.preferences.muted = !this.muted;
    if (this.muted) this.pause();
    else {
      this.activated = true;
      this.syncMusic();
    }
    this.savePreferences();
  }

  setVolume(name, value) {
    if (!volumes.includes(name) || !validVolume(value)) return;
    this.preferences[name] = value;
    for (const clip of this.clips.values()) this.applyVolume(clip);
    this.savePreferences();
  }

  activate() {
    if (this.muted || this.activated) return;
    this.activated = true;
    this.syncMusic();
  }

  setHidden(hidden) {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (hidden) this.pause();
    else this.syncMusic();
  }

  setScreen(screen) {
    const next = screenMusic[screen];
    if (next === this.musicKey) return;
    this.musicKey = next;
    this.syncMusic();
  }

  getClip(group, key) {
    if (!Object.hasOwn(DEFAULT_AUDIO_MANIFEST[group], key)) return null;
    const entry = this.manifest[group]?.[key];
    if (entry?.enabled !== true || typeof entry.file !== "string" || !AUDIO_FILENAME.test(entry.file)) return null;
    const music = group === "music";
    const url = new URL((music ? "music/" : "sfx/") + entry.file, this.manifestUrl).href;
    if (this.failed.has(url)) return null;
    if (this.clips.has(url)) return this.clips.get(url);
    try {
      const media = this.createAudio(url);
      media.loop = music;
      const clip = { url, media, music, gain: music ? 0 : 1 };
      this.applyVolume(clip);
      media.addEventListener("error", () => this.fail(clip));
      this.clips.set(url, clip);
      return clip;
    } catch {
      this.failed.add(url);
      return null;
    }
  }

  applyVolume(clip) {
    clip.media.volume = clip.gain * this.volume(clip.music ? "musicVolume" : "effectsVolume");
  }

  start(clip, onPlaying) {
    const attempt = {};
    clip.attempt = attempt;
    const rejected = (error) => {
      if (clip.attempt !== attempt) return;
      clip.attempt = null;
      if (error?.name === "NotAllowedError") {
        this.activated = false;
        this.pause();
      } else if (error?.name !== "AbortError") this.fail(clip);
    };
    try {
      Promise.resolve(clip.media.play()).then(() => {
        if (clip.attempt !== attempt) return;
        clip.attempt = null;
        onPlaying?.();
      }, rejected);
    } catch (error) {
      rejected(error);
    }
  }

  stop(clip) {
    if (!clip) return;
    clip.attempt = null;
    clip.media.pause();
    if (clip.music) {
      clip.gain = 0;
      this.applyVolume(clip);
    }
  }

  fail(clip) {
    this.failed.add(clip.url);
    this.clips.delete(clip.url);
    this.stop(clip);
    if (this.outgoing === clip) this.outgoing = null;
    if (this.current === clip) {
      this.current = null;
      this.fadeMusic();
    }
  }

  playEffect(key) {
    if (!this.canPlay || this.volume("effectsVolume") === 0) return;
    const clip = this.getClip("effects", key);
    if (!clip || clip.attempt) return;
    try {
      clip.media.currentTime = 0;
    } catch {
      this.fail(clip);
      return;
    }
    this.start(clip);
  }

  syncMusic() {
    if (!this.canPlay) return;
    const next = this.getClip("music", this.musicKey);
    if (next === this.current) {
      if (next?.media.paused && !next.attempt) this.start(next, () => this.fadeMusic());
      return;
    }

    this.cancelFade();
    const previous = [this.current, this.outgoing].filter((clip) => clip && clip !== next);
    const outgoing = previous.filter((clip) => clip.gain > 0).sort((a, b) => b.gain - a.gain)[0];
    for (const clip of previous) if (clip !== outgoing) this.stop(clip);
    this.outgoing = outgoing;
    this.current = next;
    if (next) this.start(next, () => this.fadeMusic());
    else this.fadeMusic();
  }

  cancelFade() {
    if (this.fadeFrame !== undefined) this.cancelFrame(this.fadeFrame);
    this.fadeFrame = undefined;
  }

  fadeMusic() {
    this.cancelFade();
    const outgoing = this.outgoing;
    const incoming = this.current;
    if (!this.canPlay || (!outgoing && !incoming)) return;
    const startOut = outgoing?.gain ?? 0;
    const startIn = incoming?.gain ?? 0;
    let start;
    const frame = (time) => {
      start ??= time;
      const fraction = Math.min(1, (time - start) / FADE_MS);
      if (outgoing) {
        outgoing.gain = startOut * (1 - fraction);
        this.applyVolume(outgoing);
      }
      if (incoming) {
        incoming.gain = startIn + (1 - startIn) * fraction;
        this.applyVolume(incoming);
      }
      if (fraction < 1) this.fadeFrame = this.requestFrame(frame);
      else {
        this.stop(outgoing);
        this.outgoing = null;
        this.fadeFrame = undefined;
      }
    };
    this.fadeFrame = this.requestFrame(frame);
  }

  pause() {
    this.cancelFade();
    for (const clip of this.clips.values()) this.stop(clip);
    this.outgoing = null;
  }
}
