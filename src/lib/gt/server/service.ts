import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { type ActorKind, type EventInput, type EventType, type StoredEvent, CORRECTABLE_FIELDS, SYSTEM_ONLY_TYPES, eventInputSchema, payloadSchemas, validateEvent } from "@/lib/gt/domain/events";
import { type TransportState, isClosed, isResting, reduce } from "@/lib/gt/domain/reducer";
import { groupOf, openEmergencyIds } from "./projection";
import { GtError, newToken, hashToken, publish, sha256Json, type BusMessage } from "./core";

type Tx = Prisma.TransactionClient;

export interface Actor {
  kind: ActorKind;
  label: string;
  channel: string;
  userId?: string;
  credentialId?: string;
}

export type EventResult = { id: string; result: "accepted" | "duplicate" | "rejected"; error?: string };

/** Nach Abschluss dürfen Besatzungen noch begrenzt korrigieren/ergänzen. */
const CREW_AFTER_CLOSE: readonly EventType[] = ["CORRECTION", "MESSAGE", "TOTAL_KM", "CLOSING_REPORT"];
const CREW_FORBIDDEN: readonly EventType[] = ["CANCEL"];
export const CREDENTIAL_TTL_MS = 14 * 86_400_000;
export const CREDENTIAL_AFTER_CLOSE_MS = 72 * 3600_000;

function toStored(e: { id: string; type: string; occurredAt: Date; occurredTz: string | null; submittedAt: Date | null; receivedAt: Date; actorKind: string; actorLabel: string; channel: string; payload: unknown }): StoredEvent {
  return {
    id: e.id, type: e.type as EventType, occurredAt: e.occurredAt.toISOString(), occurredTz: e.occurredTz,
    submittedAt: e.submittedAt?.toISOString() ?? null, receivedAt: e.receivedAt.toISOString(),
    actorKind: e.actorKind as ActorKind, actorLabel: e.actorLabel, channel: e.channel, payload: e.payload as never,
  };
}

export async function loadEvents(tx: Tx | typeof prisma, transportId: string): Promise<StoredEvent[]> {
  const rows = await tx.gtEvent.findMany({ where: { transportId }, orderBy: { seq: "asc" } });
  return rows.map(toStored);
}

/** Zusätzliche fachliche Prüfungen, die den Bestand kennen müssen. */
function checkAgainstState(input: EventInput, payload: unknown, state: TransportState, events: StoredEvent[], actor: Actor): string | null {
  if (actor.kind === "CREW") {
    if (CREW_FORBIDDEN.includes(input.type)) return "Stornierungen nimmt das MOC vor – bitte „Transport abbrechen“ verwenden";
    if (isClosed(state) && !CREW_AFTER_CLOSE.includes(input.type)) return "Transport ist abgeschlossen – nur Korrekturen und Mitteilungen möglich";
  }
  if (input.type === "CORRECTION") {
    const p = payload as { targetEventId: string; changes: Record<string, unknown>; newOccurredAt?: string; void?: boolean };
    const target = events.find((e) => e.id === p.targetEventId);
    if (!target) return "Zu korrigierender Eintrag gehört nicht zu diesem Transport";
    if (target.type === "CORRECTION" || SYSTEM_ONLY_TYPES.includes(target.type) || target.type === "CREATED")
      return "Dieser Eintrag kann nicht korrigiert werden (Stammdaten bitte über „Angaben ändern“)";
    if (actor.kind === "CREW" && target.actorKind !== "CREW") return "Nur eigene Einträge können korrigiert werden";
    if (target.type === "EMERGENCY" && p.void) return "Notfallmeldungen können nicht zurückgezogen, nur ergänzt werden";
    const allowed = CORRECTABLE_FIELDS[target.type] ?? [];
    const unknown = Object.keys(p.changes ?? {}).filter((k) => !allowed.includes(k));
    if (unknown.length) return `Nicht korrigierbar: ${unknown.join(", ")}`;
    if (Object.keys(p.changes ?? {}).length) {
      const merged = { ...(target.payload as object), ...p.changes };
      const r = payloadSchemas[target.type].safeParse(merged);
      if (!r.success) return "Korrigierter Wert ungültig: " + r.error.issues.map((i) => i.message).join("; ");
    }
    if (!p.void && !p.newOccurredAt && !Object.keys(p.changes ?? {}).length) return "Keine Änderung angegeben";
  }
  if (input.type === "INTERRUPTION_END") {
    const id = (payload as { interruptionId: string }).interruptionId;
    if (!state.interruptions.some((i) => i.interruptionId === id)) return "Unterbrechung nicht gefunden";
  }
  if (input.type === "EMERGENCY_UPDATE") {
    const id = (payload as { emergencyId: string }).emergencyId;
    if (!state.emergencies.some((e) => e.emergencyId === id)) return "Notfallmeldung nicht gefunden";
  }
  if (input.type === "WAYPOINT_UPDATE") {
    const id = (payload as { waypointId: string }).waypointId;
    if (!state.waypoints.some((w) => w.waypointId === id)) return "Wegpunkt nicht gefunden";
  }
  if (input.type === "VERIFIED" && state.verified) return "Bereits bestätigt";
  return null;
}

/**
 * Nimmt Ereignisse an (idempotent je Ereignis-ID), prüft sie, schreibt sie
 * append-only und aktualisiert die Projektion. Läuft unter Zeilensperre des
 * Transports → keine konkurrierenden Projektionen.
 */
async function ingestInTx(tx: Tx, transportId: string, inputs: unknown[], actor: Actor, nowMs: number, bus: BusMessage[]) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM gt_transport WHERE id = ${transportId}::uuid FOR UPDATE`;
  if (!locked.length) throw new GtError("Transport nicht gefunden", 404);
  const events = await loadEvents(tx, transportId);
  let state = reduce(events);
  const results: EventResult[] = [];

  for (const raw of inputs) {
    const env = eventInputSchema.safeParse(raw);
    if (!env.success) {
      results.push({ id: String((raw as { id?: unknown })?.id ?? "?"), result: "rejected", error: "Ungültiges Ereignisformat" });
      continue;
    }
    const input = env.data;
    const v = validateEvent(input, actor.kind, nowMs);
    if (!v.ok) {
      results.push({ id: input.id, result: "rejected", error: v.error });
      continue;
    }
    const hash = sha256Json({ type: input.type, occurredAt: input.occurredAt, payload: v.payload });
    const existing = await tx.gtEvent.findUnique({ where: { id: input.id }, select: { transportId: true, payloadHash: true } });
    if (existing) {
      results.push(
        existing.transportId === transportId && existing.payloadHash === hash
          ? { id: input.id, result: "duplicate" }
          : { id: input.id, result: "rejected", error: "Ereignis-ID bereits mit anderem Inhalt verwendet" },
      );
      continue;
    }
    const err = checkAgainstState(input, v.payload, state, events, actor);
    if (err) {
      results.push({ id: input.id, result: "rejected", error: err });
      continue;
    }
    const row = await tx.gtEvent.create({
      data: {
        id: input.id, transportId, type: input.type, occurredAt: new Date(input.occurredAt), occurredTz: input.occurredTz,
        submittedAt: input.submittedAt ? new Date(input.submittedAt) : null, actorKind: actor.kind, actorUserId: actor.userId,
        actorCredentialId: actor.credentialId, actorLabel: actor.label, channel: actor.channel, payload: v.payload as object, payloadHash: hash,
      },
    });
    events.push(toStored(row));
    state = reduce(events);
    results.push({ id: input.id, result: "accepted" });
    if (input.type === "MESSAGE" && actor.kind !== "MOC") bus.push({ kind: "message", transportId, eventId: input.id });
    if (input.type === "EMERGENCY" || (input.type === "EMERGENCY_UPDATE" && actor.kind !== "MOC")) bus.push({ kind: "emergency", transportId, eventId: input.id });
  }

  state = await enforceLocationRules(tx, transportId, state, events, nowMs);
  await project(tx, transportId, state);
  bus.push({ kind: "transport", transportId, reason: "events" });
  return { results, state };
}

/** Systemereignis (Standortfreigabe, Anfragen) innerhalb einer Transaktion anhängen. */
export async function appendSystemEvent(tx: Tx, transportId: string, type: EventType, payload: object, events?: StoredEvent[]) {
  const row = await tx.gtEvent.create({
    data: {
      id: randomUUID(), transportId, type, occurredAt: new Date(), actorKind: "SYSTEM", actorLabel: "System", channel: "SYSTEM",
      payload, payloadHash: sha256Json(payload),
    },
  });
  events?.push(toStored(row));
}

/**
 * Datenschutzregeln serverseitig erzwingen: Bei Ruhezeit/Übernachtung,
 * Status 2, Abbruch oder Stornierung endet jede Standortverarbeitung sofort
 * (Live-Freigabe beendet, Positionen gelöscht, offene Anfragen storniert).
 */
async function enforceLocationRules(tx: Tx, transportId: string, state: TransportState, events: StoredEvent[], nowMs: number) {
  const ended = isClosed(state) || state.status === 2 || !!state.aborted || state.lifecycle === "ENDED_INCOMPLETE";
  const resting = isResting(state);
  if (!ended && !resting) return state;
  const reason = ended ? "Fahrtende" : "Ruhezeit/Übernachtung";
  const now = new Date(nowMs);
  const consents = await tx.gtLiveConsent.findMany({ where: { transportId, endedAt: null } });
  for (const c of consents) {
    await tx.gtLiveConsent.update({ where: { id: c.id }, data: { endedAt: now, endReason: reason } });
    await appendSystemEvent(tx, transportId, "LOCATION_SHARING_STOPPED", { consentId: c.id, reason }, events);
  }
  await tx.gtLocation.deleteMany({ where: { transportId } });
  const open = await tx.gtLocationRequest.findMany({ where: { transportId, status: { in: ["SENT", "SEEN", "ACCEPTED", "FULFILLED"] } } });
  for (const r of open) {
    const st = r.status === "FULFILLED" ? "ENDED_EARLY" : "CANCELLED";
    await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: st, respondedAt: r.respondedAt ?? now, visibleUntil: r.status === "FULFILLED" ? now : r.visibleUntil } });
    await appendSystemEvent(tx, transportId, "LOCATION_REQUEST", { requestId: r.id, state: st, reason }, events);
  }
  return consents.length || open.length ? reduce(events) : state;
}

export async function project(tx: Tx, transportId: string, state: TransportState) {
  const closedAt = state.closedAt ? new Date(state.closedAt) : null;
  await tx.gtTransport.update({
    where: { id: transportId },
    data: {
      caseId: state.caseId ?? undefined, callSign: state.callSign, phone: state.phone, kind: state.kind, lifecycle: state.lifecycle,
      status: state.status, statusAt: state.statusAt ? new Date(state.statusAt) : null, dashGroup: groupOf(state),
      emergencyOpen: openEmergencyIds(state).length > 0, verified: state.verified, startedAt: state.startedAt ? new Date(state.startedAt) : null,
      endedAt: state.endedAt ? new Date(state.endedAt) : null, closedAt, lastActivityAt: state.lastActivityAt ? new Date(state.lastActivityAt) : new Date(),
      state: state as unknown as object, version: { increment: 1 },
    },
  });
  if (closedAt) {
    const limit = new Date(closedAt.getTime() + CREDENTIAL_AFTER_CLOSE_MS);
    await tx.gtCrewCredential.updateMany({ where: { transportId, expiresAt: { gt: limit } }, data: { expiresAt: limit } });
  }
}

function flush(bus: BusMessage[]) {
  for (const m of bus) publish(m);
}

export async function appendEvents(transportId: string, inputs: unknown[], actor: Actor) {
  if (!Array.isArray(inputs) || inputs.length === 0) throw new GtError("Keine Ereignisse übermittelt");
  if (inputs.length > 50) throw new GtError("Zu viele Ereignisse in einer Übertragung (max. 50)");
  const bus: BusMessage[] = [];
  const out = await prisma.$transaction((tx) => ingestInTx(tx, transportId, inputs, actor, Date.now(), bus), { timeout: 15_000 });
  flush(bus);
  return out;
}

async function nextReference(tx: Tx) {
  const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('gt_transport_ref_seq') AS n`;
  return `BT-${new Date().getFullYear()}-${String(n).padStart(6, "0")}`;
}

export async function issueCredential(tx: Tx, transportId: string, viaLinkId?: string) {
  const raw = newToken();
  await tx.gtCrewCredential.create({
    data: { transportId, tokenHash: hashToken(raw), viaLinkId, expiresAt: new Date(Date.now() + CREDENTIAL_TTL_MS) },
  });
  return raw;
}

export interface CreateInput {
  organizationId: string;
  caseId: string;
  kind: "PATIENT" | "CREW_ONLY";
  orderContext?: string;
  callSign?: string;
  phone?: string;
  pickup?: string;
  destination?: string;
  info?: string;
  vehicleId?: string | null;
  via: "MOC" | "ORG_LINK" | "CHANNEL";
  createdById?: string;
  /** Weitere Startereignisse (z. B. erster Status, ETA, Wegpunkte) */
  initialEvents?: unknown[];
  /** Zugangsdaten für die Besatzung ausstellen (Selbstanmeldung) */
  issueCredentialViaLink?: string | null;
}

export async function createTransport(input: CreateInput, actor: Actor) {
  const bus: BusMessage[] = [];
  const nowMs = Date.now();
  const out = await prisma.$transaction(async (tx) => {
    const reference = await nextReference(tx);
    const t = await tx.gtTransport.create({
      data: {
        reference, caseId: input.caseId, organizationId: input.organizationId, vehicleId: input.vehicleId ?? null, callSign: input.callSign,
        phone: input.phone, kind: input.kind, lifecycle: "PREPARED", dashGroup: "PREPARED", createdVia: input.via, createdById: input.createdById,
        state: {},
      },
    });
    const createdEvent = {
      id: randomUUID(), type: "CREATED", occurredAt: new Date(nowMs).toISOString(),
      payload: {
        caseId: input.caseId, kind: input.kind, orderContext: input.orderContext, callSign: input.callSign, phone: input.phone,
        pickup: input.pickup, destination: input.destination, info: input.info,
      },
    };
    // CREATED darf nur das MOC; Selbstanmeldungen werden als System erfasst
    // und bleiben „unbestätigt“, bis das MOC die Zuordnung prüft.
    const createdActor: Actor = actor.kind === "MOC" ? actor : { ...actor, kind: "SYSTEM" };
    const first = await ingestInTx(tx, t.id, [createdEvent], createdActor, nowMs, bus);
    if (first.results[0].result !== "accepted") throw new GtError(first.results[0].error ?? "Anmeldung ungültig");
    let results: EventResult[] = [];
    if (input.initialEvents?.length) results = (await ingestInTx(tx, t.id, input.initialEvents, actor, nowMs, bus)).results;
    const credential = input.issueCredentialViaLink !== undefined ? await issueCredential(tx, t.id, input.issueCredentialViaLink ?? undefined) : null;
    if (input.vehicleId) await tx.gtVehicle.update({ where: { id: input.vehicleId }, data: { lastUsedAt: new Date() } });
    return { id: t.id, reference, results, credential };
  });
  flush(bus);
  return out;
}

export async function acknowledge(eventIds: string[], userId: string, userName: string) {
  const events = await prisma.gtEvent.findMany({ where: { id: { in: eventIds }, type: { in: ["MESSAGE", "EMERGENCY", "EMERGENCY_UPDATE"] } }, select: { id: true, transportId: true } });
  if (!events.length) throw new GtError("Keine bestätigbaren Meldungen gefunden", 404);
  await prisma.gtAck.createMany({ data: events.map((e) => ({ eventId: e.id, userId, userName })), skipDuplicates: true });
  const byTransport = new Map<string, string[]>();
  for (const e of events) byTransport.set(e.transportId, [...(byTransport.get(e.transportId) ?? []), e.id]);
  for (const [transportId, ids] of byTransport) publish({ kind: "ack", transportId, eventIds: ids });
  return events.length;
}
