import { fileUrl, hasFile } from "./cdn";

type Preference = "music_is_open" | "audio_is_open" | "chat_red_open";
const values = new Map<Preference, boolean>();
const listeners = new Set<() => void>();
const key = (name: Preference) => `2dround:${name}`;
const click = "sound/common/c_button1.mp3";
const city = "sound/scene/s_002.mp3";

export function preference(name: Preference) {
  if (values.has(name)) return values.get(name)!;
  try { return localStorage.getItem(key(name)) !== "0"; } catch { return true; }
}

export function togglePreference(name: Preference) {
  const next = !preference(name);
  values.set(name, next);
  try { localStorage.setItem(key(name), next ? "1" : "0"); } catch {}
  listeners.forEach(listener => listener());
}

export function watchPreferences(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function knowsProfileAudio() {
  return typeof Audio !== "undefined" && hasFile(click) && hasFile(city);
}

let effect: HTMLAudioElement | undefined;
export function playProfileClick() {
  if (!knowsProfileAudio() || !preference("audio_is_open")) return;
  effect ??= new Audio(fileUrl(click));
  effect.currentTime = 0;
  void effect.play().catch(() => {});
}

export function mountCityMusic() {
  if (!knowsProfileAudio()) return () => {};
  const music = new Audio(fileUrl(city));
  music.loop = true;
  const sync = () => {
    if (!preference("music_is_open")) music.pause();
    else if (music.paused) void music.play().catch(() => {});
  };
  const stop = watchPreferences(sync);
  document.addEventListener("pointerdown", sync, true);
  sync();
  return () => { stop(); document.removeEventListener("pointerdown", sync, true); music.pause(); };
}
