/**
 * Organisatorische Warnhinweise und Gruppierung für das MOC-Dashboard.
 * Warnungen sind Prüfhinweise – sie werden nie als Zwischenfall gewertet.
 */
import { PLANNED_INTERRUPTIONS } from "./catalog";
import { type TransportState, openEmergencies } from "./reducer";

export interface WarningThresholds {
  /** Minuten Status 3 (abzgl. dokumentierter geplanter Unterbrechungen) */
  approachMin: number;
  waitMin: number;
  etaGraceMin: number;
  resumeGraceMin: number;
  transportMin: number;
  handoverMin: number;
  status2Min: number;
  /** Gesamtkilometer, ab denen eine Bestätigung verlangt wird */
  kmConfirmAbove: number;
}

export const DEFAULT_THRESHOLDS: WarningThresholds = {
  approachMin: 240,
  waitMin: 60,
  etaGraceMin: 15,
  resumeGraceMin: 30,
  transportMin: 480,
  handoverMin: 60,
  status2Min: 300,
  kmConfirmAbove: 1500,
};

export type WarningCode =
  | "LONG_APPROACH"
  | "LONG_WAIT"
  | "ETA_OVERDUE"
  | "RESUME_OVERDUE"
  | "LONG_TRANSPORT"
  | "HANDOVER_PENDING"
  | "STATUS2_PENDING"
  | "CLOSING_REPORT_MISSING"
  | "KM_MISSING"
  | "UNVERIFIED";

export interface Warning {
  code: WarningCode;
  text: string;
}

const min = (ms: number) => Math.round(ms / 60_000);

/** Summe der Überschneidung geplanter Unterbrechungen mit [fromMs, toMs]. */
export function plannedInterruptionMs(s: TransportState, fromMs: number, toMs: number): number {
  let total = 0;
  for (const it of s.interruptions) {
    if (!PLANNED_INTERRUPTIONS.includes(it.reason)) continue;
    const a = Math.max(fromMs, Date.parse(it.startedAt));
    const b = Math.min(toMs, it.endedAt ? Date.parse(it.endedAt) : toMs);
    if (b > a) total += b - a;
  }
  return total;
}

export function computeWarnings(s: TransportState, nowMs: number, t: WarningThresholds = DEFAULT_THRESHOLDS): Warning[] {
  const w: Warning[] = [];
  if (s.lifecycle === "COMPLETED" || s.lifecycle === "CANCELLED") return w;
  if (!s.verified) w.push({ code: "UNVERIFIED", text: "Selbst angemeldet – Zuordnung durch MOC prüfen" });
  if (s.lifecycle === "ENDED_INCOMPLETE") {
    if (s.missing.includes("Abschlussmeldung")) w.push({ code: "CLOSING_REPORT_MISSING", text: "Abschlussmeldung fehlt" });
    if (s.missing.includes("Gesamtkilometer")) w.push({ code: "KM_MISSING", text: "Gesamtkilometer fehlen" });
    return w;
  }
  const since = s.statusAt ? nowMs - Date.parse(s.statusAt) : 0;
  const interrupted = !!s.interruption;

  if (s.status === 3 && s.statusAt) {
    const effective = since - plannedInterruptionMs(s, Date.parse(s.statusAt), nowMs);
    if (!interrupted && effective > t.approachMin * 60_000)
      w.push({ code: "LONG_APPROACH", text: `Anfahrt seit ${min(effective)} min (ohne geplante Unterbrechungen)` });
  }
  if (s.status === 4 && since > t.waitMin * 60_000) w.push({ code: "LONG_WAIT", text: `Am Abholort seit ${min(since)} min` });
  if (s.status === 7 && since > t.transportMin * 60_000) w.push({ code: "LONG_TRANSPORT", text: `Patiententransport seit ${min(since)} min` });
  if (s.status === 8 && since > t.handoverMin * 60_000) w.push({ code: "HANDOVER_PENDING", text: `Patientenübergabe ausstehend (${min(since)} min)` });
  if (s.status === 1 && !interrupted && since > t.status2Min * 60_000) w.push({ code: "STATUS2_PENDING", text: `Status 2 ausstehend (${min(since)} min)` });
  if (s.eta && s.eta.state === "ACTIVE" && !interrupted) {
    const over = nowMs - Date.parse(s.eta.etaAt);
    if (over > t.etaGraceMin * 60_000) w.push({ code: "ETA_OVERDUE", text: `ETA um ${min(over)} min überschritten` });
  }
  if (s.interruption?.expectedResumeAt) {
    const over = nowMs - Date.parse(s.interruption.expectedResumeAt);
    if (over > t.resumeGraceMin * 60_000) w.push({ code: "RESUME_OVERDUE", text: `Geplante Weiterfahrt seit ${min(over)} min überschritten (organisatorischer Hinweis)` });
  }
  if (s.missing.includes("Abschlussmeldung") && (s.status === 1 || s.status === 8) && since > 30 * 60_000) {
    w.push({ code: "CLOSING_REPORT_MISSING", text: "Abschlussmeldung noch nicht erfasst" });
  }
  return w;
}

export type DashboardGroup =
  | "EMERGENCY"
  | "PREPARED"
  | "APPROACH"
  | "WAITING"
  | "PATIENT_TRANSPORT"
  | "AT_DESTINATION"
  | "INTERRUPTED"
  | "CREW_TRANSFER"
  | "HANDED_OVER"
  | "RETURN"
  | "ENDED_INCOMPLETE"
  | "CLOSED";

export const GROUP_LABELS: Record<DashboardGroup, string> = {
  EMERGENCY: "Notfallmeldungen",
  PREPARED: "Vorbereitet – noch nicht begonnen",
  APPROACH: "Anfahrten",
  WAITING: "Am Abholort / wartend",
  PATIENT_TRANSPORT: "Laufende Patiententransporte",
  AT_DESTINATION: "Am Zielort",
  INTERRUPTED: "Hotelübernachtungen & Fahrtunterbrechungen",
  CREW_TRANSFER: "Crew-Transfers",
  HANDED_OVER: "Patientenübergabe abgeschlossen",
  RETURN: "Rückfahrten",
  ENDED_INCOMPLETE: "Fahrt beendet – Abschluss unvollständig",
  CLOSED: "Abgeschlossen",
};

export const GROUP_ORDER: DashboardGroup[] = [
  "EMERGENCY", "PATIENT_TRANSPORT", "WAITING", "AT_DESTINATION", "APPROACH", "CREW_TRANSFER",
  "HANDED_OVER", "RETURN", "INTERRUPTED", "ENDED_INCOMPLETE", "PREPARED", "CLOSED",
];

export function groupOf(s: TransportState): DashboardGroup {
  if (s.lifecycle === "COMPLETED" || s.lifecycle === "CANCELLED") return "CLOSED";
  if (openEmergencies(s).length) return "EMERGENCY";
  if (s.lifecycle === "ENDED_INCOMPLETE") return "ENDED_INCOMPLETE";
  if (s.lifecycle === "PREPARED") return "PREPARED";
  if (s.interruption) return "INTERRUPTED";
  const ph = s.phase?.phase;
  if (s.kind === "CREW_ONLY" || ph === "CREW_TRANSFER" || ph === "CREW_TRANSFER_AFTER" || ph === "CREW_PICKUP") {
    if (s.status !== 7 && s.status !== 4 && s.status !== 8) return "CREW_TRANSFER";
  }
  switch (s.status) {
    case 3: return "APPROACH";
    case 4: return "WAITING";
    case 7: return "PATIENT_TRANSPORT";
    case 8: return "AT_DESTINATION";
    case 1: return ph === "RETURN_TO_BASE" ? "RETURN" : "HANDED_OVER";
    default: return "APPROACH";
  }
}

/** Plausibilitätsprüfung Gesamtkilometer. */
export function checkKm(km: number, t: WarningThresholds = DEFAULT_THRESHOLDS): { ok: boolean; needsConfirm: boolean; text?: string } {
  if (!Number.isInteger(km) || km < 0) return { ok: false, needsConfirm: false, text: "Bitte ganze Kilometer (≥ 0) angeben" };
  if (km > 10_000) return { ok: false, needsConfirm: false, text: "Wert unplausibel hoch" };
  if (km === 0) return { ok: true, needsConfirm: true, text: "0 km – bitte bestätigen, dass keine Strecke gefahren wurde" };
  if (km > t.kmConfirmAbove) return { ok: true, needsConfirm: true, text: `Mehr als ${t.kmConfirmAbove} km – bitte Wert bestätigen` };
  return { ok: true, needsConfirm: false };
}
