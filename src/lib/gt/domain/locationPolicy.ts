/**
 * Regeln für freiwillige Standortfunktionen (Live-Freigabe und einmalige
 * Standortanfrage). Verbindlich serverseitig geprüft; die Oberfläche nutzt
 * dieselben Regeln nur zur Anzeige.
 */
import { type TransportState, isClosed, isResting } from "./reducer";

export interface LocationSettings {
  liveEnabled: boolean;
  onceEnabled: boolean;
  /** Sichtbarkeit einer einmaligen Position (Standard 15, Obergrenze HARD_MAX_ONCE_MINUTES) */
  onceVisibleMinutes: number;
  /** Gültigkeit einer unbeantworteten Anfrage */
  requestPendingMinutes: number;
  /** Höchstzahl Anfragen je Transport im Zeitfenster */
  maxRequestsPerWindow: number;
  requestWindowMinutes: number;
  /** Mindestabstand zwischen zwei Anfragen */
  minRequestGapMinutes: number;
  /** Maximale Dauer einer Live-Freigabe, danach automatisch beendet */
  liveMaxHours: number;
  /** Ab diesem Alter gilt eine Live-Position als verzögert */
  liveDelayedSeconds: number;
  /** Ab diesem Alter gilt die Übermittlung als unterbrochen (Position wird gelöscht) */
  liveLostSeconds: number;
}

export const HARD_MAX_ONCE_MINUTES = 60;
export const HARD_MAX_LIVE_HOURS = 24;

export const DEFAULT_LOCATION_SETTINGS: LocationSettings = {
  liveEnabled: true,
  onceEnabled: true,
  onceVisibleMinutes: 15,
  requestPendingMinutes: 10,
  maxRequestsPerWindow: 3,
  requestWindowMinutes: 120,
  minRequestGapMinutes: 5,
  liveMaxHours: 12,
  liveDelayedSeconds: 120,
  liveLostSeconds: 600,
};

export function clampLocationSettings(s: LocationSettings): LocationSettings {
  return {
    ...s,
    onceVisibleMinutes: Math.min(Math.max(1, Math.round(s.onceVisibleMinutes)), HARD_MAX_ONCE_MINUTES),
    requestPendingMinutes: Math.min(Math.max(1, Math.round(s.requestPendingMinutes)), 60),
    maxRequestsPerWindow: Math.min(Math.max(1, Math.round(s.maxRequestsPerWindow)), 10),
    requestWindowMinutes: Math.min(Math.max(10, Math.round(s.requestWindowMinutes)), 24 * 60),
    minRequestGapMinutes: Math.min(Math.max(1, Math.round(s.minRequestGapMinutes)), 120),
    liveMaxHours: Math.min(Math.max(1, s.liveMaxHours), HARD_MAX_LIVE_HOURS),
    liveDelayedSeconds: Math.min(Math.max(30, Math.round(s.liveDelayedSeconds)), 3600),
    liveLostSeconds: Math.min(Math.max(60, Math.round(s.liveLostSeconds)), 7200),
  };
}

type Decision = { allowed: true } | { allowed: false; reason: string };

export function canShareLive(s: TransportState, settings: LocationSettings): Decision {
  if (!settings.liveEnabled) return { allowed: false, reason: "Live-Standortfreigabe ist administrativ deaktiviert" };
  if (isClosed(s) || s.lifecycle === "ENDED_INCOMPLETE" || s.status === 2) return { allowed: false, reason: "Transport ist beendet" };
  if (s.lifecycle === "PREPARED") return { allowed: false, reason: "Transport ist noch nicht begonnen" };
  if (isResting(s)) return { allowed: false, reason: "Während Übernachtung/Ruhezeit werden keine Standortdaten erhoben" };
  return { allowed: true };
}

export interface RequestRecord {
  createdAt: string;
  status: string;
}

export function canRequestOnce(s: TransportState, previous: RequestRecord[], nowMs: number, settings: LocationSettings): Decision {
  if (!settings.onceEnabled) return { allowed: false, reason: "Einmalige Standortanfragen sind administrativ deaktiviert" };
  if (isClosed(s) || s.lifecycle === "ENDED_INCOMPLETE" || s.status === 2) return { allowed: false, reason: "Transport ist beendet" };
  if (isResting(s)) return { allowed: false, reason: "Während dokumentierter Übernachtung/Ruhezeit nicht verfügbar" };
  if (previous.some((r) => r.status === "SENT" || r.status === "SEEN" || r.status === "ACCEPTED"))
    return { allowed: false, reason: "Es ist bereits eine Anfrage offen" };
  const inWindow = previous.filter((r) => nowMs - Date.parse(r.createdAt) < settings.requestWindowMinutes * 60_000);
  if (inWindow.length >= settings.maxRequestsPerWindow)
    return { allowed: false, reason: `Höchstens ${settings.maxRequestsPerWindow} Anfragen in ${settings.requestWindowMinutes} Minuten (Schutz vor Dauerortung)` };
  const last = previous.reduce((m, r) => Math.max(m, Date.parse(r.createdAt)), 0);
  if (last && nowMs - last < settings.minRequestGapMinutes * 60_000)
    return { allowed: false, reason: `Mindestabstand ${settings.minRequestGapMinutes} Minuten zwischen Anfragen` };
  return { allowed: true };
}

export type LiveFreshness = "LIVE" | "DELAYED" | "LOST";

export function liveFreshness(capturedAtMs: number, nowMs: number, settings: LocationSettings): LiveFreshness {
  const age = (nowMs - capturedAtMs) / 1000;
  if (age <= settings.liveDelayedSeconds) return "LIVE";
  if (age <= settings.liveLostSeconds) return "DELAYED";
  return "LOST";
}

/** Koordinaten auf 5 Nachkommastellen (~1 m) begrenzen – keine Scheingenauigkeit. */
export function roundCoord(v: number) {
  return Math.round(v * 1e5) / 1e5;
}

export function validCoords(lat: unknown, lng: unknown, acc: unknown): boolean {
  return (
    typeof lat === "number" && typeof lng === "number" && typeof acc === "number" &&
    Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(acc) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && acc >= 0 && acc <= 100_000
  );
}
