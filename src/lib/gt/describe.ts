/** Lesbare Beschreibung von Verlaufseinträgen (MOC-Ansicht, Partner-App, CSV). */
import {
  CLOSING_CATEGORY_LABELS,
  INTERRUPTION_REASON_LABELS,
  PHASE_LABELS,
  STATUS_LABELS,
  WAYPOINT_KIND_LABELS,
  WAYPOINT_PURPOSE_LABELS,
  type StatusCode,
} from "./domain/catalog";
import type { TimelineEntry } from "./domain/reducer";
import { fmtDateTime } from "./domain/time";

type P = Record<string, unknown>;
const tgt = (t: unknown) => ((t as { label?: string })?.label ?? "Ziel");

const REQUEST_STATE: Record<string, string> = {
  SENT: "Standortanfrage versendet",
  SEEN: "Standortanfrage angezeigt",
  ACCEPTED: "Standortanfrage bestätigt",
  FULFILLED: "Einmaliger Standort übermittelt",
  DECLINED: "Standortanfrage abgelehnt",
  FAILED: "Standortbestimmung fehlgeschlagen",
  EXPIRED: "Standortanfrage abgelaufen",
  CANCELLED: "Standortanfrage storniert",
  ENDED_EARLY: "Standortanzeige vorzeitig beendet",
};
export const REQUEST_STATE_LABELS = REQUEST_STATE;

export function statusText(s: number | null | undefined) {
  return s ? `Status ${s} – ${STATUS_LABELS[s as StatusCode]}` : "Noch kein Status";
}

export function describeEntry(t: Pick<TimelineEntry, "type" | "payload">): string {
  const p = (t.payload ?? {}) as P;
  switch (t.type) {
    case "CREATED": return `Transport angelegt (Fall ${p.caseId})`;
    case "STATUS": return statusText(p.status as number);
    case "PHASE": return `Phase: ${PHASE_LABELS[p.phase as keyof typeof PHASE_LABELS] ?? p.phase}${p.label ? ` (${p.label})` : ""}`;
    case "MESSAGE": return `Mitteilung: ${p.text}`;
    case "ETA": return `ETA ${fmtDateTime(String(p.etaAt))} – ${tgt(p.target)}`;
    case "NEXT_DESTINATION": return `Nächstes Ziel: ${tgt(p.target)}`;
    case "WAYPOINT_ADD": return `Wegpunkt: ${WAYPOINT_KIND_LABELS[p.kind as keyof typeof WAYPOINT_KIND_LABELS] ?? p.kind} – ${p.label}${p.purpose ? ` (${WAYPOINT_PURPOSE_LABELS[p.purpose as keyof typeof WAYPOINT_PURPOSE_LABELS]})` : ""}`;
    case "WAYPOINT_UPDATE":
      if (p.removed) return "Wegpunkt entfernt";
      if (p.actualArrival) return `Wegpunkt erreicht (${fmtDateTime(String(p.actualArrival))})`;
      if (p.actualDeparture) return `Wegpunkt verlassen (${fmtDateTime(String(p.actualDeparture))})`;
      return "Wegpunkt geändert";
    case "INTERRUPTION_START": return `Fahrt unterbrochen: ${INTERRUPTION_REASON_LABELS[p.reason as keyof typeof INTERRUPTION_REASON_LABELS]}${p.place ? ` – ${tgt(p.place)}` : ""}${p.expectedResumeAt ? `, Weiterfahrt geplant ${fmtDateTime(String(p.expectedResumeAt))}` : ""}`;
    case "INTERRUPTION_END": return "Fahrt fortgesetzt";
    case "EMERGENCY": return `NOTFALL / Zieländerung: ${p.description} → ${p.newDestination ?? "Zielkrankenhaus noch offen"}`;
    case "EMERGENCY_UPDATE": return `Notfall ergänzt${p.description ? `: ${p.description}` : ""}${p.newDestination ? ` → ${p.newDestination}` : ""}${p.resolved ? " (als erledigt markiert)" : ""}${p.note ? ` – ${p.note}` : ""}`;
    case "CLOSING_REPORT": return `Abschlussmeldung: ${p.category === "NONE" && p.noFurther ? "Ohne weitere Besonderheiten" : CLOSING_CATEGORY_LABELS[p.category as keyof typeof CLOSING_CATEGORY_LABELS]}${p.text ? ` – ${p.text}` : ""}`;
    case "TOTAL_KM": return `Gesamtkilometer: ${p.km} km`;
    case "CANCEL": return `Storniert: ${p.reason}`;
    case "ABORT": return `Transport abgebrochen: ${p.reason}`;
    case "DETAILS_UPDATE": return `Angaben geändert${p.reason ? ` (${p.reason})` : ""}`;
    case "CORRECTION": return `Korrektur${p.void ? " (Eintrag zurückgezogen)" : ""}${p.reason ? `: ${p.reason}` : ""}`;
    case "LOCATION_SHARING_STARTED": return "Live-Standortfreigabe gestartet (freiwillig)";
    case "LOCATION_SHARING_STOPPED": return `Live-Standortfreigabe beendet (${p.reason})`;
    case "LOCATION_REQUEST": return `${REQUEST_STATE[String(p.state)] ?? "Standortanfrage"}${p.accuracyM !== undefined ? ` (±${p.accuracyM} m)` : ""}${p.reason ? ` – ${p.reason}` : ""}`;
    case "INTERNAL_NOTE": return `Interner Vermerk: ${p.text}`;
    case "VERIFIED": return "Zuordnung durch MOC bestätigt";
    default: return t.type;
  }
}
