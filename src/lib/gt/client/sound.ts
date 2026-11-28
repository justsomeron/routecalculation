"use client";
/**
 * Akustische Benachrichtigung (WebAudio, synthetische Töne – keine Audiodateien,
 * keine Lizenzfragen).
 *  - Browser erlauben Ton erst nach einer Benutzerinteraktion → Zustand
 *    „blockiert“ wird sichtbar angezeigt, ein Klick aktiviert.
 *  - Mehrere Tabs desselben Arbeitsplatzes: nur der „Leader“ (Web Locks API)
 *    spielt, ohne Web Locks wird per BroadcastChannel dedupliziert.
 */

export type SoundState = "off" | "blocked" | "on";

const LS = "gt.sound.v1";
type Prefs = { enabled: boolean; volume: number };

export function loadPrefs(): Prefs {
  try {
    return { enabled: true, volume: 0.7, ...(JSON.parse(localStorage.getItem(LS) ?? "{}") as Partial<Prefs>) };
  } catch {
    return { enabled: true, volume: 0.7 };
  }
}
export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(LS, JSON.stringify(p));
  } catch {}
}

let ctx: AudioContext | null = null;
let leader = false;
let leaderRequested = false;
const played = new Set<string>();
let channel: BroadcastChannel | null = null;

function ensureLeader() {
  if (leaderRequested || typeof navigator === "undefined") return;
  leaderRequested = true;
  try {
    channel = new BroadcastChannel("gt-sound");
    channel.onmessage = (e) => played.add(String(e.data));
  } catch {}
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (locks?.request) {
    void locks.request("gt-sound-leader", () => {
      leader = true;
      return new Promise(() => {}); // Lock halten, solange der Tab offen ist
    });
  } else {
    leader = true;
  }
}

export function audioState(prefs: Prefs): SoundState {
  if (!prefs.enabled) return "off";
  if (!ctx || ctx.state !== "running") return "blocked";
  return "on";
}

/** Muss aus einem Klick-Handler aufgerufen werden (Autoplay-Regeln). */
export async function unlockAudio() {
  ensureLeader();
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== "running") await ctx.resume();
  } catch {}
  return ctx?.state === "running";
}

function tone(freq: number, start: number, dur: number, vol: number, type: OscillatorType = "sine") {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(vol, ctx.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur + 0.05);
}

/** Dezenter Zweiklang für reguläre Mitteilungen. */
export function playMessage(volume: number) {
  tone(880, 0, 0.25, 0.4 * volume);
  tone(1320, 0.18, 0.35, 0.35 * volume);
}

/** Deutlich unterscheidbarer Notfallton (wechselnd, rau). */
export function playEmergency(volume: number) {
  for (let i = 0; i < 4; i++) {
    tone(1050, i * 0.5, 0.22, 0.6 * volume, "square");
    tone(700, i * 0.5 + 0.25, 0.22, 0.6 * volume, "square");
  }
}

/** Ton für ein Ereignis abspielen – je Ereignis-ID höchstens einmal pro Arbeitsplatz. */
export function notify(kind: "message" | "emergency", eventId: string, prefs: Prefs) {
  ensureLeader();
  if (!prefs.enabled || !ctx || ctx.state !== "running") return false;
  const key = kind + ":" + eventId;
  if (played.has(key) || !leader) return false;
  played.add(key);
  channel?.postMessage(key);
  (kind === "emergency" ? playEmergency : playMessage)(prefs.volume);
  return true;
}
