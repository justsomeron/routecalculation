import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { reduce } from "@/lib/gt/domain/reducer";
import { canRequestOnce, canShareLive, roundCoord, validCoords } from "@/lib/gt/domain/locationPolicy";
import { GtError, getSettings, publish, rateLimit } from "./core";
import { appendSystemEvent, loadEvents, project } from "./service";

/**
 * Standortverarbeitung. Grundsätze (Löschkonzept):
 *  - nur der jeweils aktuelle Standort je Transport und Art (LIVE/ONCE)
 *  - jede Zeile hat eine Ablaufzeit; Lesezugriffe filtern darauf,
 *    der Löschjob entfernt abgelaufene Zeilen (purgeExpired)
 *  - Koordinaten nie in Ereignissen, Audit, Logs oder Exporten
 *  - keine nachträgliche Übertragung gesammelter Positionen (capturedAt-Prüfung)
 */

async function stateInTx(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], transportId: string) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM gt_transport WHERE id = ${transportId}::uuid FOR UPDATE`;
  if (!locked.length) throw new GtError("Transport nicht gefunden", 404);
  const events = await loadEvents(tx, transportId);
  return { events, state: reduce(events) };
}

export async function startLive(transportId: string, credentialId: string) {
  const settings = await getSettings();
  const consentId = "lc-" + randomUUID();
  await prisma.$transaction(async (tx) => {
    const { events, state } = await stateInTx(tx, transportId);
    const d = canShareLive(state, settings.location);
    if (!d.allowed) throw new GtError(d.reason, 409);
    const open = await tx.gtLiveConsent.findMany({ where: { transportId, endedAt: null } });
    for (const c of open) {
      await tx.gtLiveConsent.update({ where: { id: c.id }, data: { endedAt: new Date(), endReason: "Neue Freigabe" } });
      await appendSystemEvent(tx, transportId, "LOCATION_SHARING_STOPPED", { consentId: c.id, reason: "Neue Freigabe" }, events);
    }
    await tx.gtLocation.deleteMany({ where: { transportId, kind: "LIVE" } });
    await tx.gtLiveConsent.create({ data: { id: consentId, transportId, credentialId, expiresAt: new Date(Date.now() + settings.location.liveMaxHours * 3600_000) } });
    await appendSystemEvent(tx, transportId, "LOCATION_SHARING_STARTED", { consentId }, events);
    await project(tx, transportId, reduce(events));
  });
  publish({ kind: "transport", transportId, reason: "location" });
  return { consentId };
}

export async function stopLive(transportId: string, reason: string) {
  await prisma.$transaction(async (tx) => {
    const { events } = await stateInTx(tx, transportId);
    const open = await tx.gtLiveConsent.findMany({ where: { transportId, endedAt: null } });
    for (const c of open) {
      await tx.gtLiveConsent.update({ where: { id: c.id }, data: { endedAt: new Date(), endReason: reason } });
      await appendSystemEvent(tx, transportId, "LOCATION_SHARING_STOPPED", { consentId: c.id, reason }, events);
    }
    await tx.gtLocation.deleteMany({ where: { transportId, kind: "LIVE" } });
    if (open.length) await project(tx, transportId, reduce(events));
  });
  publish({ kind: "transport", transportId, reason: "location" });
}

export interface Fix {
  lat: number;
  lng: number;
  accuracyM: number;
  capturedAt: string;
}

function checkFix(f: Fix, nowMs: number, maxAgeMs: number) {
  if (!validCoords(f.lat, f.lng, f.accuracyM)) throw new GtError("Ungültige Standortangabe");
  const cap = Date.parse(f.capturedAt);
  if (!Number.isFinite(cap) || cap > nowMs + 60_000) throw new GtError("Ungültiger Erfassungszeitpunkt");
  // Keine nachträglich übertragenen Positionen (kein Bewegungsprofil aus Offline-Phasen)
  if (nowMs - cap > maxAgeMs) throw new GtError("Standort zu alt – wird nicht nachträglich übertragen", 422);
  return cap;
}

export async function liveFix(transportId: string, credentialId: string, f: Fix) {
  if (!rateLimit(`live:${credentialId}`, 12, 60_000)) throw new GtError("Zu häufige Standortübermittlung", 429);
  const settings = await getSettings();
  const now = Date.now();
  const cap = checkFix(f, now, settings.location.liveDelayedSeconds * 1000);
  const consent = await prisma.gtLiveConsent.findFirst({ where: { transportId, credentialId, endedAt: null, expiresAt: { gt: new Date(now) } } });
  if (!consent) throw new GtError("Keine aktive Standortfreigabe für dieses Gerät", 409);
  const t = await prisma.gtTransport.findUnique({ where: { id: transportId }, select: { state: true } });
  const d = canShareLive(t!.state as never, settings.location);
  if (!d.allowed) {
    await stopLive(transportId, "Automatisch beendet");
    throw new GtError(d.reason, 409);
  }
  const data = {
    lat: roundCoord(f.lat), lng: roundCoord(f.lng), accuracyM: Math.round(f.accuracyM), capturedAt: new Date(cap), receivedAt: new Date(now),
    expiresAt: new Date(Math.min(cap + settings.location.liveLostSeconds * 1000, consent.expiresAt.getTime())), consentId: consent.id,
  };
  await prisma.gtLocation.upsert({ where: { transportId_kind: { transportId, kind: "LIVE" } }, create: { transportId, kind: "LIVE", ...data }, update: data });
  publish({ kind: "transport", transportId, reason: "location" });
  return { receivedAt: data.receivedAt.toISOString() };
}

// ------------------------------------------------------------ Einmalige Anfrage

export async function createRequest(transportId: string, moc: { userId: string; name: string }, reason: string | undefined) {
  const settings = await getSettings();
  const id = "lr-" + randomUUID();
  await prisma.$transaction(async (tx) => {
    const { events, state } = await stateInTx(tx, transportId);
    const prev = await tx.gtLocationRequest.findMany({ where: { transportId }, select: { createdAt: true, status: true } });
    const d = canRequestOnce(state, prev.map((p) => ({ createdAt: p.createdAt.toISOString(), status: p.status })), Date.now(), settings.location);
    if (!d.allowed) throw new GtError(d.reason, 409);
    await tx.gtLocationRequest.create({
      data: { id, transportId, requestedById: moc.userId, requestedByName: moc.name, reason: reason?.slice(0, 300) || null, status: "SENT", expiresAt: new Date(Date.now() + settings.location.requestPendingMinutes * 60_000) },
    });
    await appendSystemEvent(tx, transportId, "LOCATION_REQUEST", { requestId: id, state: "SENT", reason: reason?.slice(0, 300) || undefined }, events);
    await project(tx, transportId, reduce(events));
  });
  publish({ kind: "transport", transportId, reason: "location-request" });
  return { id };
}

type CrewAction = { action: "seen" } | { action: "accept" } | { action: "decline" } | { action: "fail"; reason?: string } | { action: "end" } | ({ action: "fulfill" } & Fix);

const PENDING = ["SENT", "SEEN", "ACCEPTED"];

export async function crewRespond(transportId: string, requestId: string, a: CrewAction) {
  const settings = await getSettings();
  const now = Date.now();
  await prisma.$transaction(async (tx) => {
    const { events, state } = await stateInTx(tx, transportId);
    const r = await tx.gtLocationRequest.findFirst({ where: { id: requestId, transportId } });
    if (!r) throw new GtError("Anfrage nicht gefunden", 404);
    const log = async (st: string, extra: object = {}) => appendSystemEvent(tx, transportId, "LOCATION_REQUEST", { requestId, state: st, ...extra }, events);
    if (a.action === "end") {
      if (r.status !== "FULFILLED") throw new GtError("Es wird kein Standort angezeigt", 409);
      await tx.gtLocation.deleteMany({ where: { transportId, kind: "ONCE" } });
      await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "ENDED_EARLY", visibleUntil: new Date(now) } });
      await log("ENDED_EARLY");
    } else {
      if (!PENDING.includes(r.status)) throw new GtError("Anfrage ist nicht mehr offen", 409);
      if (r.expiresAt.getTime() <= now) {
        await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "EXPIRED" } });
        await log("EXPIRED");
        await project(tx, transportId, reduce(events));
        return; // abgelaufene Anfragen werden nicht verspätet beantwortet
      }
      if (a.action === "seen") {
        if (r.status !== "SENT") return;
        await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "SEEN", seenAt: new Date(now) } });
        await log("SEEN");
      } else if (a.action === "accept") {
        await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "ACCEPTED", seenAt: r.seenAt ?? new Date(now), respondedAt: new Date(now) } });
        await log("ACCEPTED");
      } else if (a.action === "decline") {
        await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "DECLINED", respondedAt: new Date(now) } });
        await log("DECLINED");
      } else if (a.action === "fail") {
        await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "FAILED", respondedAt: new Date(now), failReason: a.reason?.slice(0, 120) ?? "Standort nicht ermittelbar" } });
        await log("FAILED", { reason: a.reason?.slice(0, 120) });
      } else if (a.action === "fulfill") {
        if (r.status !== "ACCEPTED") throw new GtError("Bitte zuerst der Anfrage zustimmen", 409);
        const d = canShareLive(state, { ...settings.location, liveEnabled: true });
        if (!d.allowed) throw new GtError(d.reason, 409);
        const cap = checkFix(a, now, 2 * 60_000);
        if (cap < r.createdAt.getTime() - 60_000) throw new GtError("Standort stammt von vor der Anfrage", 422);
        const visibleUntil = new Date(now + settings.location.onceVisibleMinutes * 60_000);
        const data = { lat: roundCoord(a.lat), lng: roundCoord(a.lng), accuracyM: Math.round(a.accuracyM), capturedAt: new Date(cap), receivedAt: new Date(now), expiresAt: visibleUntil, requestId: r.id };
        await tx.gtLocation.upsert({ where: { transportId_kind: { transportId, kind: "ONCE" } }, create: { transportId, kind: "ONCE", ...data }, update: data });
        await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "FULFILLED", fulfilledAt: new Date(now), visibleUntil, accuracyM: data.accuracyM } });
        await log("FULFILLED", { accuracyM: data.accuracyM });
      }
    }
    await project(tx, transportId, reduce(events));
  });
  publish({ kind: "transport", transportId, reason: "location-request" });
}

export async function cancelRequest(transportId: string, requestId: string) {
  await prisma.$transaction(async (tx) => {
    const { events } = await stateInTx(tx, transportId);
    const r = await tx.gtLocationRequest.findFirst({ where: { id: requestId, transportId } });
    if (!r) throw new GtError("Anfrage nicht gefunden", 404);
    if (![...PENDING, "FULFILLED"].includes(r.status)) throw new GtError("Anfrage ist bereits beendet", 409);
    await tx.gtLocation.deleteMany({ where: { transportId, kind: "ONCE", requestId } });
    await tx.gtLocationRequest.update({ where: { id: r.id }, data: { status: "CANCELLED", visibleUntil: r.status === "FULFILLED" ? new Date() : r.visibleUntil } });
    await appendSystemEvent(tx, transportId, "LOCATION_REQUEST", { requestId, state: "CANCELLED" }, events);
    await project(tx, transportId, reduce(events));
  });
  publish({ kind: "transport", transportId, reason: "location-request" });
}

/**
 * Löschjob: läuft serverseitig alle 30 s (instrumentation.ts), unabhängig
 * davon, ob jemand die Anwendung geöffnet hat.
 */
export async function purgeExpired(nowMs = Date.now()) {
  const now = new Date(nowMs);
  const touched = new Set<string>();
  const expiredLocs = await prisma.gtLocation.findMany({ where: { expiresAt: { lte: now } }, select: { transportId: true } });
  expiredLocs.forEach((l) => touched.add(l.transportId));
  const deleted = await prisma.gtLocation.deleteMany({ where: { expiresAt: { lte: now } } });

  const consents = await prisma.gtLiveConsent.findMany({ where: { endedAt: null, expiresAt: { lte: now } } });
  for (const c of consents) {
    await prisma.$transaction(async (tx) => {
      const { events } = await stateInTx(tx, c.transportId);
      await tx.gtLiveConsent.update({ where: { id: c.id }, data: { endedAt: now, endReason: "Ablauf der Freigabe" } });
      await tx.gtLocation.deleteMany({ where: { transportId: c.transportId, kind: "LIVE" } });
      await appendSystemEvent(tx, c.transportId, "LOCATION_SHARING_STOPPED", { consentId: c.id, reason: "Ablauf der Freigabe" }, events);
      await project(tx, c.transportId, reduce(events));
    });
    touched.add(c.transportId);
  }

  const pending = await prisma.gtLocationRequest.findMany({ where: { status: { in: PENDING }, expiresAt: { lte: now } } });
  for (const r of pending) {
    await prisma.$transaction(async (tx) => {
      const { events } = await stateInTx(tx, r.transportId);
      const upd = await tx.gtLocationRequest.updateMany({ where: { id: r.id, status: { in: PENDING } }, data: { status: "EXPIRED" } });
      if (!upd.count) return;
      await appendSystemEvent(tx, r.transportId, "LOCATION_REQUEST", { requestId: r.id, state: "EXPIRED" }, events);
      await project(tx, r.transportId, reduce(events));
    });
    touched.add(r.transportId);
  }
  for (const t of touched) publish({ kind: "transport", transportId: t, reason: "purge" });
  return { locations: deleted.count, consents: consents.length, requests: pending.length };
}
