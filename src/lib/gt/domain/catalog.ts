/**
 * Fachkatalog Bodentransport (DRK Medical Operations).
 *
 * Reine Daten ohne I/O – wird von Server, MOC-Oberfläche und
 * Transportpartner-App gemeinsam verwendet (eine Quelle für Bezeichnungen).
 *
 * WICHTIG: Rettungsdienststatus sind Codes, keine Rangfolge. Die reguläre
 * Abfolge ist 3 → 4 → 7 → 8 → 1 → 2 und wird ausschließlich über
 * REGULAR_SEQUENCE ausgewertet, niemals über numerische Vergleiche.
 */

export const STATUS_CODES = [3, 4, 7, 8, 1, 2] as const;
export type StatusCode = (typeof STATUS_CODES)[number];

export const REGULAR_SEQUENCE: readonly StatusCode[] = [3, 4, 7, 8, 1, 2];

export const STATUS_LABELS: Record<StatusCode, string> = {
  3: "Anfahrt",
  4: "Am Abholort",
  7: "Patiententransport",
  8: "Am Zielort",
  1: "Patient übergeben / Frei",
  2: "Wache / Fahrtende",
};

export const STATUS_DESCRIPTIONS: Record<StatusCode, string> = {
  3: "Auftrag begonnen – vorbereitende Phase bzw. Anfahrt zum Patientenabholort",
  4: "Tatsächlichen Patientenabholort erreicht",
  7: "Transport des Patienten zum vorgesehenen Ziel begonnen",
  8: "Tatsächliches Patientenziel erreicht",
  1: "Patientenübergabe abgeschlossen",
  2: "Gesamter Auftrag inkl. weiterer beauftragter Fahrten beendet",
};

/** Bei reinen Crew-Transfers gibt es keine Patientenstatus 4/7/8/1. */
export const CREW_ONLY_STATUSES: readonly StatusCode[] = [3, 2];

export function isStatusCode(n: unknown): n is StatusCode {
  return typeof n === "number" && (STATUS_CODES as readonly number[]).includes(n);
}

/** Nächster regulärer Status (nur Hervorhebung – andere bleiben wählbar). */
export function nextRegularStatus(
  current: StatusCode | null,
  kind: TransportKind,
): StatusCode | null {
  const seq = kind === "CREW_ONLY" ? CREW_ONLY_STATUSES : REGULAR_SEQUENCE;
  if (current === null) return seq[0];
  const i = seq.indexOf(current);
  if (i < 0 || i === seq.length - 1) return null;
  return seq[i + 1];
}

/** Position in der regulären Abfolge (für Abweichungshinweise, nicht für Logik). */
export function sequenceIndex(s: StatusCode): number {
  return REGULAR_SEQUENCE.indexOf(s);
}

export const TRANSPORT_KINDS = ["PATIENT", "CREW_ONLY"] as const;
export type TransportKind = (typeof TRANSPORT_KINDS)[number];
export const TRANSPORT_KIND_LABELS: Record<TransportKind, string> = {
  PATIENT: "Patiententransport",
  CREW_ONLY: "Reiner Crew-Transfer (ohne Patient)",
};

/** Art des Auftrags im Fallkontext (mehrere Aufträge je Fall-ID möglich). */
export const ORDER_CONTEXTS = [
  "ABROAD",
  "TO_DEPARTURE_AIRPORT",
  "FROM_ARRIVAL_AIRPORT",
  "CREW_TRANSFER_BEFORE",
  "CREW_TRANSFER_AFTER",
  "OTHER",
] as const;
export type OrderContext = (typeof ORDER_CONTEXTS)[number];
export const ORDER_CONTEXT_LABELS: Record<OrderContext, string> = {
  ABROAD: "Bodentransport im Ausland",
  TO_DEPARTURE_AIRPORT: "Transport zum Abflughafen",
  FROM_ARRIVAL_AIRPORT: "Transport ab Zielflughafen",
  CREW_TRANSFER_BEFORE: "Vorgelagerter Crew-Transfer",
  CREW_TRANSFER_AFTER: "Nachgelagerter Crew-Transfer",
  OTHER: "Sonstiger Bodentransport",
};

/** Operative Transportphase – ergänzt den Status, verändert ihn nie. */
export const PHASES = [
  "APPROACH_PICKUP",
  "APPROACH_AIRPORT",
  "CREW_PICKUP",
  "CREW_TRANSFER",
  "APPROACH_HOTEL",
  "AT_HOTEL",
  "WAITING_PATIENT",
  "PATIENT_TRANSPORT",
  "HANDOVER",
  "CREW_TRANSFER_AFTER",
  "RETURN_TO_BASE",
  "OTHER",
] as const;
export type Phase = (typeof PHASES)[number];
export const PHASE_LABELS: Record<Phase, string> = {
  APPROACH_PICKUP: "Anfahrt zum Patientenabholort",
  APPROACH_AIRPORT: "Anfahrt zum Flughafen",
  CREW_PICKUP: "Medical Crew abholen",
  CREW_TRANSFER: "Crew-Transfer",
  APPROACH_HOTEL: "Anfahrt zum Hotel",
  AT_HOTEL: "Hotel erreicht",
  WAITING_PATIENT: "Warten auf Patientenaufnahme",
  PATIENT_TRANSPORT: "Patiententransport",
  HANDOVER: "Patientenübergabe",
  CREW_TRANSFER_AFTER: "Nachgelagerter Crew-Transfer",
  RETURN_TO_BASE: "Rückfahrt zur Wache",
  OTHER: "Sonstiges",
};

/** Vorschläge je Status – nur Vorschläge, alle Phasen bleiben wählbar. */
export const PHASE_SUGGESTIONS: Record<StatusCode, Phase[]> = {
  3: ["APPROACH_PICKUP", "APPROACH_AIRPORT", "CREW_PICKUP", "APPROACH_HOTEL", "CREW_TRANSFER"],
  4: ["WAITING_PATIENT", "CREW_PICKUP"],
  7: ["PATIENT_TRANSPORT"],
  8: ["HANDOVER"],
  1: ["CREW_TRANSFER_AFTER", "APPROACH_HOTEL", "RETURN_TO_BASE"],
  2: [],
};

export const WAYPOINT_KINDS = [
  "BASE",
  "AIRPORT",
  "AIRCRAFT",
  "HOSPITAL",
  "HOTEL",
  "HOME",
  "OTHER",
] as const;
export type WaypointKind = (typeof WAYPOINT_KINDS)[number];
export const WAYPOINT_KIND_LABELS: Record<WaypointKind, string> = {
  BASE: "Wache",
  AIRPORT: "Flughafen",
  AIRCRAFT: "Flugzeug",
  HOSPITAL: "Krankenhaus",
  HOTEL: "Hotel",
  HOME: "Heimatanschrift",
  OTHER: "Sonstiger Ort",
};

export const WAYPOINT_PURPOSES = [
  "CREW_PICKUP",
  "CREW_DROPOFF",
  "PATIENT_PICKUP",
  "PATIENT_HANDOVER",
  "OVERNIGHT",
  "STOPOVER",
  "WAITING",
  "BREAK",
  "START",
  "END",
] as const;
export type WaypointPurpose = (typeof WAYPOINT_PURPOSES)[number];
export const WAYPOINT_PURPOSE_LABELS: Record<WaypointPurpose, string> = {
  CREW_PICKUP: "Medical Crew abholen",
  CREW_DROPOFF: "Medical Crew absetzen",
  PATIENT_PICKUP: "Patient abholen",
  PATIENT_HANDOVER: "Patient übergeben",
  OVERNIGHT: "Übernachtung",
  STOPOVER: "Zwischenstopp",
  WAITING: "Wartepunkt",
  BREAK: "Fahrtunterbrechung",
  START: "Transportbeginn",
  END: "Transportende",
};

export const INTERRUPTION_REASONS = [
  "HOTEL_OVERNIGHT",
  "REST",
  "WAITING",
  "ORGANIZATIONAL",
  "TECHNICAL",
  "OTHER",
] as const;
export type InterruptionReason = (typeof INTERRUPTION_REASONS)[number];
export const INTERRUPTION_REASON_LABELS: Record<InterruptionReason, string> = {
  HOTEL_OVERNIGHT: "Hotelübernachtung",
  REST: "Geplante Ruhezeit",
  WAITING: "Geplante Wartezeit",
  ORGANIZATIONAL: "Organisatorische Unterbrechung",
  TECHNICAL: "Technische Unterbrechung",
  OTHER: "Sonstiger Grund",
};
/** Geplante Unterbrechungen (werden bei Anfahrt-Warnungen herausgerechnet). */
export const PLANNED_INTERRUPTIONS: readonly InterruptionReason[] = [
  "HOTEL_OVERNIGHT",
  "REST",
  "WAITING",
];
/** Ruhezeiten: keine Standorterhebung, keine Standortanfragen. */
export const REST_INTERRUPTIONS: readonly InterruptionReason[] = ["HOTEL_OVERNIGHT", "REST"];

export const CLOSING_CATEGORIES = [
  "NONE",
  "ORGANIZATIONAL",
  "MEDICAL",
  "TECHNICAL",
  "OTHER",
] as const;
export type ClosingCategory = (typeof CLOSING_CATEGORIES)[number];
export const CLOSING_CATEGORY_LABELS: Record<ClosingCategory, string> = {
  NONE: "Ohne Besonderheiten",
  ORGANIZATIONAL: "Organisatorische Besonderheiten",
  MEDICAL: "Medizinische Besonderheiten",
  TECHNICAL: "Technische Besonderheiten",
  OTHER: "Sonstige Zwischenfälle",
};

export const CHANNELS = ["APP", "MOC", "EMAIL", "SMS", "WHATSAPP", "SYSTEM"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = {
  APP: "App",
  MOC: "MOC (stellvertretend)",
  EMAIL: "E-Mail",
  SMS: "SMS",
  WHATSAPP: "WhatsApp",
  SYSTEM: "System",
};

/** Plausibilitätsgrenzen Gesamtkilometer (technisch; Warnschwelle konfigurierbar). */
export const KM_HARD_MAX = 10_000;
