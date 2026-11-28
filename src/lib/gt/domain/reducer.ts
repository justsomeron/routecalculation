/**
 * Reducer: leitet den Zustand eines Bodentransportauftrags aus seinem
 * append-only Ereignisprotokoll ab. Reine Funktion, deterministisch,
 * vollständig unit-getestet (tests/gt/reducer.test.ts).
 *
 * Grundregeln:
 *  - Ereignisse werden nach tatsächlicher Ereigniszeit (occurredAt) und bei
 *    Gleichstand nach Empfangszeit sortiert. Verspätete Meldungen werden so
 *    chronologisch korrekt eingeordnet und setzen den aktuellen Status NICHT
 *    auf einen früheren Wert zurück.
 *  - Korrekturen sind eigene Ereignisse; das Original bleibt erhalten und
 *    wird mit „korrigiert“ gekennzeichnet (alter und neuer Wert sichtbar).
 *  - Phase und ETA gelten nur innerhalb der Statusperiode, in der sie gemeldet
 *    wurden. Ältere Angaben werden nicht als aktuelle Tatsache dargestellt.
 *  - Die Phase verändert nie den Rettungsdienststatus.
 */
import {
  type ClosingCategory,
  type InterruptionReason,
  type Phase,
  type StatusCode,
  type TransportKind,
  type WaypointKind,
  type WaypointPurpose,
  type OrderContext,
  REGULAR_SEQUENCE,
  REST_INTERRUPTIONS,
} from "./catalog";
import { type EventType, type PayloadOf, type StoredEvent, type Target, CORRECTABLE_FIELDS } from "./events";

/** Meldungen, die später als 5 Minuten nach dem Ereignis eingehen, gelten als verspätet. */
export const LATE_THRESHOLD_MS = 5 * 60_000;

export type Lifecycle = "PREPARED" | "ACTIVE" | "ENDED_INCOMPLETE" | "COMPLETED" | "CANCELLED";

export type EtaState = "ACTIVE" | "REACHED" | "SUPERSEDED" | "STALE_INTERRUPTION" | "STALE_EMERGENCY" | "STALE_STATUS";

export interface EtaInfo {
  eventId: string;
  etaAt: string;
  target: Target;
  setAt: string;
  receivedAt: string;
  state: EtaState;
  previousEtaAt: string | null;
  statusAtSet: StatusCode | null;
}

export interface Waypoint {
  waypointId: string;
  kind: WaypointKind;
  purpose?: WaypointPurpose;
  label: string;
  order: number;
  plannedArrival?: string | null;
  plannedDeparture?: string | null;
  actualArrival?: string | null;
  actualDeparture?: string | null;
  removed: boolean;
  addedAt: string;
}

export interface Interruption {
  interruptionId: string;
  reason: InterruptionReason;
  place?: Target;
  startedAt: string;
  expectedResumeAt?: string;
  endedAt: string | null;
  statusAtStart: StatusCode | null;
}

export interface MessageInfo {
  eventId: string;
  text: string;
  occurredAt: string;
  receivedAt: string;
  relatedStatus: StatusCode | null;
  actorKind: string;
  actorLabel: string;
  channel: string;
  late: boolean;
  corrected: boolean;
  voided: boolean;
  originalText?: string;
}

export interface EmergencyInfo {
  emergencyId: string;
  eventId: string;
  description: string;
  newDestination: string | null;
  originalDestination: Target | null;
  statusAtEmergency: StatusCode | null;
  occurredAt: string;
  receivedAt: string;
  actorKind: string;
  actorLabel: string;
  channel: string;
  resolved: boolean;
  updates: { eventId: string; occurredAt: string; receivedAt: string; description?: string; newDestination?: string | null; resolved?: boolean; note?: string; actorLabel: string }[];
}

export interface StatusEntry {
  eventId: string;
  status: StatusCode;
  occurredAt: string;
  receivedAt: string;
  late: boolean;
  /** Abweichung von der regulären Abfolge (nur Hinweis) */
  deviation: boolean;
  /** Erneute Meldung desselben Status (z. B. Fortsetzung) */
  repeated: boolean;
  actorKind: string;
  actorLabel: string;
  channel: string;
  corrected: boolean;
}

export interface CorrectionInfo {
  eventId: string;
  targetEventId: string;
  targetType: EventType | "DETAILS";
  field: string;
  oldValue: unknown;
  newValue: unknown;
  at: string;
  actorKind: string;
  actorLabel: string;
  reason?: string;
}

export interface TimelineEntry {
  eventId: string;
  type: EventType;
  occurredAt: string;
  receivedAt: string;
  actorKind: string;
  actorLabel: string;
  channel: string;
  late: boolean;
  corrected: boolean;
  voided: boolean;
  statusAt: StatusCode | null;
  payload: unknown;
}

export interface TransportState {
  caseId: string | null;
  kind: TransportKind;
  orderContext: OrderContext | null;
  callSign: string | null;
  phone: string | null;
  pickup: string | null;
  destination: string | null;
  info: string | null;
  verified: boolean;
  status: StatusCode | null;
  statusAt: string | null;
  statusReceivedAt: string | null;
  statusHistory: StatusEntry[];
  phase: { phase: Phase; label?: string; occurredAt: string } | null;
  interruption: Interruption | null;
  interruptions: Interruption[];
  eta: EtaInfo | null;
  etaHistory: EtaInfo[];
  nextDestination: Target | null;
  waypoints: Waypoint[];
  messages: MessageInfo[];
  emergencies: EmergencyInfo[];
  closingReport: { category: ClosingCategory; text?: string; noFurther?: boolean; occurredAt: string; eventId: string } | null;
  totalKm: { km: number; confirmedImplausible?: boolean; occurredAt: string; eventId: string } | null;
  cancelled: { reason: string; occurredAt: string } | null;
  aborted: { reason: string; occurredAt: string } | null;
  lifecycle: Lifecycle;
  missing: string[];
  startedAt: string | null;
  endedAt: string | null;
  closedAt: string | null;
  lastActivityAt: string | null;
  corrections: CorrectionInfo[];
  locationSharing: { active: boolean; consentId: string | null; since: string | null };
  locationRequests: Record<string, { state: string; at: string; reason?: string }>;
  internalNotes: { eventId: string; text: string; occurredAt: string; actorLabel: string }[];
  timeline: TimelineEntry[];
  hasPatientStatuses: boolean;
}

interface Effective extends StoredEvent {
  corrected: boolean;
  voided: boolean;
  originalPayload?: unknown;
}

const byTime = (a: { occurredAt: string; receivedAt: string }, b: { occurredAt: string; receivedAt: string }) =>
  Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || Date.parse(a.receivedAt) - Date.parse(b.receivedAt);

/** Wendet Korrekturereignisse (in Empfangsreihenfolge) auf ihre Zielereignisse an. */
export function applyCorrections(events: StoredEvent[]): { effective: Effective[]; corrections: CorrectionInfo[] } {
  const map = new Map<string, Effective>();
  for (const e of events) if (e.type !== "CORRECTION") map.set(e.id, { ...e, corrected: false, voided: false });
  const corrections: CorrectionInfo[] = [];
  const corrEvents = events
    .filter((e): e is StoredEvent<"CORRECTION"> => e.type === "CORRECTION")
    .sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt));
  for (const c of corrEvents) {
    const t = map.get(c.payload.targetEventId);
    if (!t) continue;
    const base = { eventId: c.id, targetEventId: t.id, targetType: t.type, at: c.receivedAt, actorKind: c.actorKind, actorLabel: c.actorLabel, reason: c.payload.reason };
    if (!t.corrected) t.originalPayload = t.payload;
    t.corrected = true;
    if (c.payload.void) {
      t.voided = true;
      corrections.push({ ...base, field: "Eintrag", oldValue: "gültig", newValue: "zurückgezogen" });
      continue;
    }
    if (c.payload.newOccurredAt) {
      corrections.push({ ...base, field: "Ereigniszeit", oldValue: t.occurredAt, newValue: c.payload.newOccurredAt });
      t.occurredAt = c.payload.newOccurredAt;
    }
    const allowed = CORRECTABLE_FIELDS[t.type] ?? [];
    const next = { ...(t.payload as Record<string, unknown>) };
    for (const [k, v] of Object.entries(c.payload.changes ?? {})) {
      if (!allowed.includes(k)) continue;
      corrections.push({ ...base, field: k, oldValue: next[k], newValue: v });
      next[k] = v;
    }
    t.payload = next as never;
  }
  return { effective: [...map.values()], corrections };
}

const ARRIVAL_STATUSES: StatusCode[] = [4, 8];

function isDeviation(prev: StatusCode | null, next: StatusCode, kind: TransportKind): boolean {
  if (prev === null) return next !== 3;
  if (prev === next) return false;
  if (kind === "CREW_ONLY") return !(prev === 3 && next === 2);
  const i = REGULAR_SEQUENCE.indexOf(prev);
  return REGULAR_SEQUENCE[i + 1] !== next;
}

export function emptyState(): TransportState {
  return {
    caseId: null, kind: "PATIENT", orderContext: null, callSign: null, phone: null, pickup: null, destination: null, info: null,
    verified: false, status: null, statusAt: null, statusReceivedAt: null, statusHistory: [], phase: null,
    interruption: null, interruptions: [], eta: null, etaHistory: [], nextDestination: null, waypoints: [],
    messages: [], emergencies: [], closingReport: null, totalKm: null, cancelled: null, aborted: null,
    lifecycle: "PREPARED", missing: [], startedAt: null, endedAt: null, closedAt: null, lastActivityAt: null,
    corrections: [], locationSharing: { active: false, consentId: null, since: null }, locationRequests: {},
    internalNotes: [], timeline: [], hasPatientStatuses: false,
  };
}

export function reduce(events: StoredEvent[]): TransportState {
  const s = emptyState();
  const { effective, corrections } = applyCorrections(events);
  s.corrections = corrections;
  // CREATED immer zuerst (Stammdaten), sonst chronologisch nach Ereigniszeit
  const sorted = effective.sort((a, b) => (a.type === "CREATED" ? -1 : b.type === "CREATED" ? 1 : byTime(a, b)));

  const supersedeEta = (state: EtaState) => {
    if (s.eta && s.eta.state === "ACTIVE") s.eta.state = state;
  };

  for (const e of sorted) {
    const late = Date.parse(e.receivedAt) - Date.parse(e.occurredAt) > LATE_THRESHOLD_MS;
    s.timeline.push({
      eventId: e.id, type: e.type, occurredAt: e.occurredAt, receivedAt: e.receivedAt, actorKind: e.actorKind,
      actorLabel: e.actorLabel, channel: e.channel, late, corrected: e.corrected, voided: e.voided, statusAt: s.status, payload: e.payload,
    });
    if (!s.lastActivityAt || Date.parse(e.receivedAt) > Date.parse(s.lastActivityAt)) s.lastActivityAt = e.receivedAt;
    if (e.voided) {
      if (e.type === "MESSAGE") pushMessage(s, e as Effective & StoredEvent<"MESSAGE">, late);
      continue;
    }
    switch (e.type) {
      case "CREATED": {
        const p = e.payload as PayloadOf<"CREATED">;
        s.caseId = p.caseId; s.kind = p.kind; s.orderContext = p.orderContext ?? null; s.callSign = p.callSign ?? null;
        s.phone = p.phone ?? null; s.pickup = p.pickup ?? null; s.destination = p.destination ?? null; s.info = p.info ?? null;
        if (e.actorKind === "MOC") s.verified = true;
        break;
      }
      case "DETAILS_UPDATE": {
        const p = e.payload as PayloadOf<"DETAILS_UPDATE">;
        const fields = ["caseId", "callSign", "phone", "pickup", "destination", "kind", "info"] as const;
        for (const f of fields) {
          if (p[f] === undefined) continue;
          if (s.caseId !== null || f !== "caseId") {
            s.corrections.push({ eventId: e.id, targetEventId: e.id, targetType: "DETAILS", field: f, oldValue: s[f], newValue: p[f], at: e.receivedAt, actorKind: e.actorKind, actorLabel: e.actorLabel, reason: p.reason });
          }
          (s as unknown as Record<string, unknown>)[f] = p[f];
        }
        // Neue Fall-ID durch die Besatzung → Zuordnung muss das MOC erneut bestätigen
        if (p.caseId !== undefined && e.actorKind === "CREW") s.verified = false;
        break;
      }
      case "VERIFIED":
        s.verified = true;
        break;
      case "STATUS": {
        const st = (e.payload as PayloadOf<"STATUS">).status;
        const prev = s.status;
        s.statusHistory.push({
          eventId: e.id, status: st, occurredAt: e.occurredAt, receivedAt: e.receivedAt, late,
          deviation: isDeviation(prev, st, s.kind), repeated: prev === st, actorKind: e.actorKind,
          actorLabel: e.actorLabel, channel: e.channel, corrected: e.corrected,
        });
        if (prev !== st) {
          supersedeEta(ARRIVAL_STATUSES.includes(st) ? "REACHED" : "STALE_STATUS");
        }
        if (st === 4 || st === 7 || st === 8 || st === 1) s.hasPatientStatuses = true;
        if (prev !== st || s.statusAt === null) {
          s.status = st;
          s.statusAt = e.occurredAt;
          s.statusReceivedAt = e.receivedAt;
        }
        if (!s.startedAt) s.startedAt = e.occurredAt;
        if (st === 2) s.endedAt = e.occurredAt;
        else s.endedAt = null;
        break;
      }
      case "PHASE": {
        const p = e.payload as PayloadOf<"PHASE">;
        s.phase = { phase: p.phase, label: p.label, occurredAt: e.occurredAt };
        break;
      }
      case "MESSAGE":
        pushMessage(s, e as Effective & StoredEvent<"MESSAGE">, late);
        break;
      case "ETA": {
        const p = e.payload as PayloadOf<"ETA">;
        const prevEta = s.eta;
        if (prevEta && prevEta.state === "ACTIVE") prevEta.state = "SUPERSEDED";
        s.eta = {
          eventId: e.id, etaAt: p.etaAt, target: p.target, setAt: e.occurredAt, receivedAt: e.receivedAt, state: "ACTIVE",
          previousEtaAt: prevEta && sameTarget(prevEta.target, p.target) ? prevEta.etaAt : null, statusAtSet: s.status,
        };
        s.etaHistory.push(s.eta);
        s.nextDestination = p.target;
        break;
      }
      case "NEXT_DESTINATION":
        s.nextDestination = (e.payload as PayloadOf<"NEXT_DESTINATION">).target;
        break;
      case "WAYPOINT_ADD": {
        const p = e.payload as PayloadOf<"WAYPOINT_ADD">;
        if (s.waypoints.some((w) => w.waypointId === p.waypointId)) break;
        s.waypoints.push({ ...p, order: p.order ?? s.waypoints.length * 10, removed: false, addedAt: e.occurredAt });
        break;
      }
      case "WAYPOINT_UPDATE": {
        const p = e.payload as PayloadOf<"WAYPOINT_UPDATE">;
        const w = s.waypoints.find((x) => x.waypointId === p.waypointId);
        if (!w) break;
        const { waypointId: _ignored, ...rest } = p;
        void _ignored;
        for (const [k, v] of Object.entries(rest)) if (v !== undefined) (w as unknown as Record<string, unknown>)[k] = v;
        if (p.actualArrival && s.eta?.state === "ACTIVE" && s.eta.target.waypointId === w.waypointId) s.eta.state = "REACHED";
        break;
      }
      case "INTERRUPTION_START": {
        const p = e.payload as PayloadOf<"INTERRUPTION_START">;
        if (s.interruption) s.interruption.endedAt = e.occurredAt; // implizit beendet
        const it: Interruption = { interruptionId: p.interruptionId, reason: p.reason, place: p.place, startedAt: e.occurredAt, expectedResumeAt: p.expectedResumeAt, endedAt: null, statusAtStart: s.status };
        s.interruptions.push(it);
        s.interruption = it;
        supersedeEta("STALE_INTERRUPTION");
        break;
      }
      case "INTERRUPTION_END": {
        const p = e.payload as PayloadOf<"INTERRUPTION_END">;
        const it = s.interruptions.find((x) => x.interruptionId === p.interruptionId && x.endedAt === null);
        if (it) it.endedAt = e.occurredAt;
        if (s.interruption && s.interruption.interruptionId === p.interruptionId) s.interruption = null;
        break;
      }
      case "EMERGENCY": {
        const p = e.payload as PayloadOf<"EMERGENCY">;
        s.emergencies.push({
          emergencyId: p.emergencyId, eventId: e.id, description: p.description, newDestination: p.newDestination,
          originalDestination: s.nextDestination ?? (s.destination ? { label: s.destination } : null), statusAtEmergency: s.status,
          occurredAt: e.occurredAt, receivedAt: e.receivedAt, actorKind: e.actorKind, actorLabel: e.actorLabel, channel: e.channel,
          resolved: false, updates: [],
        });
        supersedeEta("STALE_EMERGENCY");
        s.nextDestination = p.newDestination ? { label: p.newDestination } : null;
        break;
      }
      case "EMERGENCY_UPDATE": {
        const p = e.payload as PayloadOf<"EMERGENCY_UPDATE">;
        const em = s.emergencies.find((x) => x.emergencyId === p.emergencyId);
        if (!em) break;
        em.updates.push({ eventId: e.id, occurredAt: e.occurredAt, receivedAt: e.receivedAt, description: p.description, newDestination: p.newDestination, resolved: p.resolved, note: p.note, actorLabel: e.actorLabel });
        if (p.description) em.description = p.description;
        if (p.newDestination !== undefined) {
          em.newDestination = p.newDestination;
          if (p.newDestination) s.nextDestination = { label: p.newDestination };
        }
        if (p.resolved) em.resolved = true;
        break;
      }
      case "CLOSING_REPORT": {
        const p = e.payload as PayloadOf<"CLOSING_REPORT">;
        s.closingReport = { ...p, occurredAt: e.occurredAt, eventId: e.id };
        break;
      }
      case "TOTAL_KM": {
        const p = e.payload as PayloadOf<"TOTAL_KM">;
        s.totalKm = { ...p, occurredAt: e.occurredAt, eventId: e.id };
        break;
      }
      case "CANCEL":
        s.cancelled = { reason: (e.payload as PayloadOf<"CANCEL">).reason, occurredAt: e.occurredAt };
        break;
      case "ABORT":
        s.aborted = { reason: (e.payload as PayloadOf<"ABORT">).reason, occurredAt: e.occurredAt };
        s.endedAt = e.occurredAt;
        break;
      case "LOCATION_SHARING_STARTED":
        s.locationSharing = { active: true, consentId: (e.payload as PayloadOf<"LOCATION_SHARING_STARTED">).consentId, since: e.occurredAt };
        break;
      case "LOCATION_SHARING_STOPPED":
        if (s.locationSharing.consentId === (e.payload as PayloadOf<"LOCATION_SHARING_STOPPED">).consentId) {
          s.locationSharing = { active: false, consentId: null, since: null };
        }
        break;
      case "LOCATION_REQUEST": {
        const p = e.payload as PayloadOf<"LOCATION_REQUEST">;
        s.locationRequests[p.requestId] = { state: p.state, at: e.occurredAt, reason: p.reason ?? s.locationRequests[p.requestId]?.reason };
        break;
      }
      case "INTERNAL_NOTE":
        s.internalNotes.push({ eventId: e.id, text: (e.payload as PayloadOf<"INTERNAL_NOTE">).text, occurredAt: e.occurredAt, actorLabel: e.actorLabel });
        break;
    }
  }

  // Phase gilt nur innerhalb der aktuellen Statusperiode
  if (s.phase && s.statusAt && Date.parse(s.phase.occurredAt) < Date.parse(s.statusAt)) s.phase = null;
  s.waypoints.sort((a, b) => a.order - b.order);
  s.messages.sort(byTime);

  computeLifecycle(s);
  return s;
}

function pushMessage(s: TransportState, e: Effective & StoredEvent<"MESSAGE">, late: boolean) {
  s.messages.push({
    eventId: e.id, text: e.payload.text, occurredAt: e.occurredAt, receivedAt: e.receivedAt, relatedStatus: s.status,
    actorKind: e.actorKind, actorLabel: e.actorLabel, channel: e.channel, late, corrected: e.corrected, voided: e.voided,
    originalText: e.corrected ? (e.originalPayload as { text?: string })?.text : undefined,
  });
}

function sameTarget(a: Target, b: Target) {
  return (a.waypointId && a.waypointId === b.waypointId) || (!!a.label && a.label === b.label);
}

/** Abschlussregeln (siehe docs/bodentransport/FACHKONZEPT.md §Abschluss). */
export function computeLifecycle(s: TransportState) {
  s.missing = [];
  s.closedAt = null;
  if (s.cancelled) {
    s.lifecycle = "CANCELLED";
    s.closedAt = s.lastActivityAt;
    return;
  }
  const ended = s.status === 2 || !!s.aborted;
  if (!ended) {
    s.lifecycle = s.status === null ? "PREPARED" : "ACTIVE";
    if (s.kind === "PATIENT" && (s.status === 8 || s.status === 1) && !s.closingReport) s.missing.push("Abschlussmeldung");
    return;
  }
  if (s.totalKm === null) s.missing.push("Gesamtkilometer");
  // Abschlussmeldung: bei Patiententransporten Pflicht; bei Abbruch nur, wenn
  // bereits ein Patient befördert wurde (Status 4/7/8/1 dokumentiert).
  const needsReport = s.kind === "PATIENT" && (!s.aborted || s.hasPatientStatuses);
  if (needsReport && !s.closingReport) s.missing.push("Abschlussmeldung");
  s.lifecycle = s.missing.length ? "ENDED_INCOMPLETE" : "COMPLETED";
  if (s.lifecycle === "COMPLETED") s.closedAt = s.lastActivityAt;
}

export function isClosed(s: Pick<TransportState, "lifecycle">) {
  return s.lifecycle === "COMPLETED" || s.lifecycle === "CANCELLED";
}

export function openEmergencies(s: TransportState) {
  return s.emergencies.filter((e) => !e.resolved);
}

/** Ruhezeit/Übernachtung aktiv → keine Standorterhebung zulässig. */
export function isResting(s: TransportState) {
  return !!s.interruption && REST_INTERRUPTIONS.includes(s.interruption.reason);
}

/** Sicht für Transportpartner: interne MOC-Vermerke werden entfernt. */
export function crewView(s: TransportState): TransportState {
  return {
    ...s,
    internalNotes: [],
    timeline: s.timeline.filter((t) => t.type !== "INTERNAL_NOTE"),
  };
}
