/**
 * Ereignisse eines Bodentransportauftrags.
 *
 * Jeder Auftrag ist ein append-only Ereignisprotokoll. Der aktuelle Zustand
 * wird ausschließlich durch den Reducer (reducer.ts) daraus abgeleitet.
 * Ereignis-IDs werden vom Absendegerät erzeugt (UUID) → idempotente
 * Übertragung aus der Offline-Outbox, keine Dubletten.
 *
 * Standortkoordinaten sind bewusst KEIN Bestandteil von Ereignissen
 * (siehe Löschkonzept) – Ereignisse dokumentieren nur Freigabe/Ende.
 */
import { z } from "zod";
import {
  CLOSING_CATEGORIES,
  INTERRUPTION_REASONS,
  KM_HARD_MAX,
  PHASES,
  TRANSPORT_KINDS,
  WAYPOINT_KINDS,
  WAYPOINT_PURPOSES,
  ORDER_CONTEXTS,
} from "./catalog";

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).optional();
const iso = z.iso.datetime({ offset: true });
const statusCode = z.union([z.literal(3), z.literal(4), z.literal(7), z.literal(8), z.literal(1), z.literal(2)]);
const id = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);

/** Ziel einer ETA / nächster Zielort: Wegpunkt-Bezug oder Freitext. */
export const targetSchema = z
  .object({ waypointId: id.optional(), label: optText(200) })
  .refine((t) => !!t.waypointId || !!t.label, "Ziel fehlt");
export type Target = z.infer<typeof targetSchema>;

export const caseIdSchema = z
  .string()
  .transform((s) => s.normalize("NFKC").trim().toUpperCase().replace(/\s+/g, ""))
  .pipe(z.string().min(3).max(64).regex(/^[A-Z0-9][A-Z0-9/_.-]*$/, "Ungültige Fall-ID"));

export const phoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[^\d+]/g, ""))
  .pipe(z.string().regex(/^\+?\d{6,20}$/, "Ungültige Telefonnummer"));

export const payloadSchemas = {
  CREATED: z.object({
    caseId: caseIdSchema,
    kind: z.enum(TRANSPORT_KINDS),
    orderContext: z.enum(ORDER_CONTEXTS).optional(),
    callSign: text(60).optional(),
    phone: phoneSchema.optional(),
    pickup: optText(200),
    destination: optText(200),
    info: optText(1000),
  }),
  STATUS: z.object({ status: statusCode }),
  PHASE: z.object({ phase: z.enum(PHASES), label: optText(120) }),
  MESSAGE: z.object({ text: text(1000) }),
  ETA: z.object({ etaAt: iso, target: targetSchema }),
  NEXT_DESTINATION: z.object({ target: targetSchema }),
  WAYPOINT_ADD: z.object({
    waypointId: id,
    kind: z.enum(WAYPOINT_KINDS),
    purpose: z.enum(WAYPOINT_PURPOSES).optional(),
    label: text(200),
    order: z.number().int().min(0).max(1000).optional(),
    plannedArrival: iso.optional(),
    plannedDeparture: iso.optional(),
  }),
  WAYPOINT_UPDATE: z.object({
    waypointId: id,
    label: optText(200),
    kind: z.enum(WAYPOINT_KINDS).optional(),
    purpose: z.enum(WAYPOINT_PURPOSES).optional(),
    order: z.number().int().min(0).max(1000).optional(),
    plannedArrival: iso.nullable().optional(),
    plannedDeparture: iso.nullable().optional(),
    actualArrival: iso.nullable().optional(),
    actualDeparture: iso.nullable().optional(),
    removed: z.boolean().optional(),
  }),
  INTERRUPTION_START: z.object({
    interruptionId: id,
    reason: z.enum(INTERRUPTION_REASONS),
    place: targetSchema.optional(),
    expectedResumeAt: iso.optional(),
  }),
  INTERRUPTION_END: z.object({ interruptionId: id }),
  EMERGENCY: z.object({
    emergencyId: id,
    description: text(500),
    /** null = Zielkrankenhaus steht noch nicht fest */
    newDestination: z.string().trim().min(1).max(200).nullable(),
  }),
  EMERGENCY_UPDATE: z.object({
    emergencyId: id,
    description: optText(500),
    newDestination: z.string().trim().min(1).max(200).nullable().optional(),
    resolved: z.boolean().optional(),
    note: optText(500),
  }),
  CLOSING_REPORT: z
    .object({
      category: z.enum(CLOSING_CATEGORIES),
      text: optText(1000),
      noFurther: z.boolean().optional(),
    })
    .refine((r) => r.category === "NONE" || (r.text?.length ?? 0) >= 3, {
      message: "Bei Besonderheiten ist eine kurze Beschreibung erforderlich",
    }),
  TOTAL_KM: z.object({ km: z.number().int().min(0).max(KM_HARD_MAX), confirmedImplausible: z.boolean().optional() }),
  CANCEL: z.object({ reason: text(500) }),
  ABORT: z.object({ reason: text(500) }),
  DETAILS_UPDATE: z
    .object({
      caseId: caseIdSchema.optional(),
      callSign: text(60).optional(),
      phone: phoneSchema.optional(),
      pickup: optText(200),
      destination: optText(200),
      kind: z.enum(TRANSPORT_KINDS).optional(),
      info: optText(1000),
      reason: optText(300),
    })
    .refine((d) => Object.keys(d).some((k) => k !== "reason"), "Keine Änderung angegeben"),
  CORRECTION: z.object({
    targetEventId: z.uuid(),
    /** Neue Werte (Teilmenge der Felder des Zielereignisses) bzw. neue Ereigniszeit */
    changes: z.record(z.string(), z.unknown()).default({}),
    newOccurredAt: iso.optional(),
    void: z.boolean().optional(),
    reason: optText(300),
  }),
  LOCATION_SHARING_STARTED: z.object({ consentId: id }),
  LOCATION_SHARING_STOPPED: z.object({ consentId: id, reason: text(60) }),
  LOCATION_REQUEST: z.object({
    requestId: id,
    state: z.enum(["SENT", "SEEN", "ACCEPTED", "FULFILLED", "DECLINED", "FAILED", "EXPIRED", "CANCELLED", "ENDED_EARLY"]),
    reason: optText(300),
    accuracyM: z.number().min(0).max(100000).optional(),
  }),
  INTERNAL_NOTE: z.object({ text: text(2000) }),
  VERIFIED: z.object({ note: optText(300) }),
} as const;

export type EventType = keyof typeof payloadSchemas;
export const EVENT_TYPES = Object.keys(payloadSchemas) as EventType[];

export type PayloadOf<T extends EventType> = z.infer<(typeof payloadSchemas)[T]>;

/** Ereignisse, die nur das MOC erzeugen darf. */
export const MOC_ONLY_TYPES: readonly EventType[] = ["INTERNAL_NOTE", "VERIFIED", "CREATED"];
/** Ereignisse, die nur das System (Server) erzeugt. */
export const SYSTEM_ONLY_TYPES: readonly EventType[] = [
  "LOCATION_SHARING_STARTED",
  "LOCATION_SHARING_STOPPED",
  "LOCATION_REQUEST",
];
/** Für Korrekturen zugelassene Feldnamen je Ereignistyp. */
export const CORRECTABLE_FIELDS: Partial<Record<EventType, string[]>> = {
  STATUS: ["status"],
  PHASE: ["phase", "label"],
  MESSAGE: ["text"],
  ETA: ["etaAt", "target"],
  NEXT_DESTINATION: ["target"],
  INTERRUPTION_START: ["reason", "place", "expectedResumeAt"],
  EMERGENCY: ["description", "newDestination"],
  CLOSING_REPORT: ["category", "text", "noFurther"],
  TOTAL_KM: ["km", "confirmedImplausible"],
  INTERNAL_NOTE: ["text"],
};

export type ActorKind = "CREW" | "MOC" | "SYSTEM";

/** Vom Client übermittelter Ereignisumschlag. */
export const eventInputSchema = z.object({
  id: z.uuid(),
  type: z.enum(EVENT_TYPES as [EventType, ...EventType[]]),
  occurredAt: iso,
  occurredTz: z.string().max(64).optional(),
  submittedAt: iso.optional(),
  payload: z.unknown(),
});
export type EventInput = z.infer<typeof eventInputSchema>;

/** Gespeichertes Ereignis (wie es der Reducer sieht). */
export interface StoredEvent<T extends EventType = EventType> {
  id: string;
  type: T;
  occurredAt: string;
  occurredTz?: string | null;
  submittedAt?: string | null;
  receivedAt: string;
  actorKind: ActorKind;
  actorLabel: string;
  channel: string;
  payload: PayloadOf<T>;
}

export type ValidationResult =
  | { ok: true; type: EventType; payload: unknown }
  | { ok: false; error: string };

/**
 * Validiert Payload und Absenderrechte. Wird identisch auf dem Gerät (vor dem
 * Einreihen in die Outbox) und auf dem Server (verbindlich) ausgeführt.
 */
export function validateEvent(
  input: Pick<EventInput, "type" | "payload" | "occurredAt">,
  actor: ActorKind,
  nowMs: number,
): ValidationResult {
  if (actor !== "SYSTEM" && SYSTEM_ONLY_TYPES.includes(input.type)) {
    return { ok: false, error: "Dieses Ereignis erzeugt nur das System" };
  }
  if (actor === "CREW" && MOC_ONLY_TYPES.includes(input.type)) {
    return { ok: false, error: "Keine Berechtigung für dieses Ereignis" };
  }
  const occ = Date.parse(input.occurredAt);
  if (!Number.isFinite(occ)) return { ok: false, error: "Ungültige Ereigniszeit" };
  // Ereigniszeit in der Zukunft: kleine Uhrabweichung tolerieren (10 min)
  if (occ > nowMs + 10 * 60_000) return { ok: false, error: "Ereigniszeit liegt in der Zukunft" };
  // Sehr alte Nachträge (> 30 Tage) nicht ungeprüft annehmen
  if (occ < nowMs - 30 * 86_400_000) return { ok: false, error: "Ereigniszeit liegt mehr als 30 Tage zurück" };
  const schema = payloadSchemas[input.type];
  const parsed = schema.safeParse(input.payload ?? {});
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  }
  return { ok: true, type: input.type, payload: parsed.data };
}
