import "server-only";
import { prisma } from "@/lib/prisma";
import { type TransportState, openEmergencies, crewView } from "@/lib/gt/domain/reducer";
import { computeWarnings, groupOf as domainGroupOf } from "@/lib/gt/domain/warnings";
import { liveFreshness } from "@/lib/gt/domain/locationPolicy";
import type { GtSettingsResolved } from "./core";
import type { TransportSummary, LocationDto, LocationRequestDto, AckDto, TransportDetail, CrewTransportDto } from "@/lib/gt/dto";

export const groupOf = domainGroupOf;
export const openEmergencyIds = (s: TransportState) => openEmergencies(s).map((e) => e.eventId);

type Row = Awaited<ReturnType<typeof loadRows>>[number];

async function loadRows(where: object) {
  return prisma.gtTransport.findMany({
    where,
    include: { organization: { select: { id: true, name: true, type: true, parent: { select: { name: true } } } } },
    orderBy: { lastActivityAt: "desc" },
  });
}

export async function currentLocations(transportIds: string[], nowMs: number, settings: GtSettingsResolved) {
  if (!transportIds.length) return new Map<string, LocationDto[]>();
  const rows = await prisma.gtLocation.findMany({ where: { transportId: { in: transportIds }, expiresAt: { gt: new Date(nowMs) } } });
  const map = new Map<string, LocationDto[]>();
  for (const r of rows) {
    const dto: LocationDto = {
      kind: r.kind as "LIVE" | "ONCE", lat: r.lat, lng: r.lng, accuracyM: r.accuracyM, capturedAt: r.capturedAt.toISOString(),
      receivedAt: r.receivedAt.toISOString(), expiresAt: r.expiresAt.toISOString(),
      freshness: r.kind === "LIVE" ? liveFreshness(r.capturedAt.getTime(), nowMs, settings.location) : "ONCE",
    };
    map.set(r.transportId, [...(map.get(r.transportId) ?? []), dto]);
  }
  return map;
}

export async function latestRequests(transportIds: string[]) {
  const map = new Map<string, LocationRequestDto>();
  if (!transportIds.length) return map;
  const rows = await prisma.gtLocationRequest.findMany({ where: { transportId: { in: transportIds } }, orderBy: { createdAt: "desc" } });
  for (const r of rows) if (!map.has(r.transportId)) map.set(r.transportId, toRequestDto(r));
  return map;
}

export function toRequestDto(r: { id: string; status: string; reason: string | null; createdAt: Date; expiresAt: Date; seenAt: Date | null; respondedAt: Date | null; fulfilledAt: Date | null; visibleUntil: Date | null; accuracyM: number | null; requestedByName: string; failReason: string | null }): LocationRequestDto {
  return {
    id: r.id, status: r.status, reason: r.reason, createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt.toISOString(),
    seenAt: r.seenAt?.toISOString() ?? null, respondedAt: r.respondedAt?.toISOString() ?? null, fulfilledAt: r.fulfilledAt?.toISOString() ?? null,
    visibleUntil: r.visibleUntil?.toISOString() ?? null, accuracyM: r.accuracyM, requestedByName: r.requestedByName, failReason: r.failReason,
  };
}

export async function acksFor(eventIds: string[]) {
  const map = new Map<string, AckDto[]>();
  if (!eventIds.length) return map;
  const rows = await prisma.gtAck.findMany({ where: { eventId: { in: eventIds } }, orderBy: { at: "asc" } });
  for (const a of rows) map.set(a.eventId, [...(map.get(a.eventId) ?? []), { userName: a.userName, at: a.at.toISOString() }]);
  return map;
}

function ackRelevantIds(s: TransportState) {
  return [
    ...s.messages.filter((m) => m.actorKind !== "MOC" && !m.voided).map((m) => m.eventId),
    ...s.emergencies.flatMap((e) => [e.eventId, ...e.updates.map((u) => u.eventId)]),
    // (MOC-eigene Ergänzungen erscheinen nicht als ungelesen – siehe Benachrichtigungen)
  ];
}

function summarize(row: Row, s: TransportState, nowMs: number, settings: GtSettingsResolved, locs: LocationDto[], req: LocationRequestDto | undefined, acks: Map<string, AckDto[]>): TransportSummary {
  const crewMessages = s.messages.filter((m) => m.actorKind !== "MOC" && !m.voided);
  const last = [...s.messages].filter((m) => !m.voided).sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))[0];
  return {
    id: row.id, reference: row.reference, caseId: s.caseId ?? row.caseId,
    organization: { id: row.organization.id, name: row.organization.name, parentName: row.organization.parent?.name ?? null },
    callSign: s.callSign, phone: s.phone, kind: s.kind, orderContext: s.orderContext, lifecycle: s.lifecycle, group: domainGroupOf(s),
    verified: s.verified, status: s.status, statusAt: s.statusAt, statusReceivedAt: s.statusReceivedAt,
    statusLate: s.statusHistory.length ? s.statusHistory[s.statusHistory.length - 1].late : false,
    phase: s.phase, interruption: s.interruption, eta: s.eta, nextDestination: s.nextDestination, pickup: s.pickup, destination: s.destination,
    lastMessage: last ? { eventId: last.eventId, text: last.text, receivedAt: last.receivedAt, actorLabel: last.actorLabel, channel: last.channel } : null,
    unackedMessageIds: crewMessages.filter((m) => !acks.get(m.eventId)?.length).map((m) => m.eventId),
    emergencies: openEmergencies(s).map((e) => ({ ...e, acks: acks.get(e.eventId) ?? [] })),
    warnings: computeWarnings(s, nowMs, settings.thresholds),
    missing: s.missing, closingReport: s.closingReport, totalKm: s.totalKm?.km ?? null,
    locationSharing: s.locationSharing, locations: locs, locationRequest: req ?? null,
    startedAt: s.startedAt, endedAt: s.endedAt, closedAt: s.closedAt, createdAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastActivityAt.toISOString(), hasCorrections: s.corrections.length > 0, createdVia: row.createdVia,
  };
}

export async function buildSummaries(where: object, settings: GtSettingsResolved, nowMs = Date.now()) {
  const rows = await loadRows(where);
  const ids = rows.map((r) => r.id);
  const [locs, reqs] = await Promise.all([currentLocations(ids, nowMs, settings), latestRequests(ids)]);
  const states = rows.map((r) => r.state as unknown as TransportState);
  const acks = await acksFor(states.flatMap(ackRelevantIds));
  return rows.map((r, i) => summarize(r, states[i], nowMs, settings, locs.get(r.id) ?? [], reqs.get(r.id), acks));
}

export async function buildDetail(id: string, settings: GtSettingsResolved, nowMs = Date.now()): Promise<TransportDetail | null> {
  const [summary] = await buildSummaries({ id }, settings, nowMs);
  if (!summary) return null;
  const row = await prisma.gtTransport.findUnique({ where: { id }, select: { state: true } });
  const s = row!.state as unknown as TransportState;
  const acks = await acksFor(ackRelevantIds(s));
  const requests = await prisma.gtLocationRequest.findMany({ where: { transportId: id }, orderBy: { createdAt: "desc" }, take: 20 });
  const links = await prisma.gtAccessLink.findMany({ where: { transportId: id }, orderBy: { createdAt: "desc" }, select: { id: true, label: true, createdAt: true, expiresAt: true, revokedAt: true, useCount: true, lastUsedAt: true } });
  const creds = await prisma.gtCrewCredential.count({ where: { transportId: id, revokedAt: null, expiresAt: { gt: new Date(nowMs) } } });
  return {
    summary,
    state: s,
    acks: Object.fromEntries(acks),
    locationRequests: requests.map(toRequestDto),
    links: links.map((l) => ({ ...l, createdAt: l.createdAt.toISOString(), expiresAt: l.expiresAt?.toISOString() ?? null, revokedAt: l.revokedAt?.toISOString() ?? null, lastUsedAt: l.lastUsedAt?.toISOString() ?? null })),
    activeDevices: creds,
  };
}

export async function buildCrewDto(id: string, credentialId: string, settings: GtSettingsResolved, nowMs = Date.now()): Promise<CrewTransportDto | null> {
  const row = await prisma.gtTransport.findUnique({ where: { id }, include: { organization: { select: { name: true } } } });
  if (!row) return null;
  const s = crewView(row.state as unknown as TransportState);
  const consent = await prisma.gtLiveConsent.findFirst({ where: { transportId: id, endedAt: null, expiresAt: { gt: new Date(nowMs) } } });
  const live = consent ? await prisma.gtLocation.findFirst({ where: { transportId: id, kind: "LIVE", expiresAt: { gt: new Date(nowMs) } } }) : null;
  const once = await prisma.gtLocation.findFirst({ where: { transportId: id, kind: "ONCE", expiresAt: { gt: new Date(nowMs) } } });
  const req = await prisma.gtLocationRequest.findFirst({ where: { transportId: id }, orderBy: { createdAt: "desc" } });
  return {
    id: row.id, reference: row.reference, organizationName: row.organization.name, state: s,
    live: consent
      ? { consentId: consent.id, mine: consent.credentialId === credentialId, startedAt: consent.startedAt.toISOString(), expiresAt: consent.expiresAt.toISOString(), lastFixAt: live?.capturedAt.toISOString() ?? null, lastReceivedAt: live?.receivedAt.toISOString() ?? null }
      : null,
    onceVisibleUntil: once?.expiresAt.toISOString() ?? null,
    locationRequest: req && (req.status === "SENT" || req.status === "SEEN" || req.status === "ACCEPTED" || req.status === "FULFILLED") ? toRequestDto(req) : null,
    settings: { onceVisibleMinutes: settings.location.onceVisibleMinutes, liveEnabled: settings.location.liveEnabled, liveMaxHours: settings.location.liveMaxHours, kmConfirmAbove: settings.thresholds.kmConfirmAbove },
    serverTime: new Date(nowMs).toISOString(),
  };
}
