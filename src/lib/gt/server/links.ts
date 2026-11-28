import "server-only";
import { prisma } from "@/lib/prisma";
import { caseIdSchema, phoneSchema } from "@/lib/gt/domain/events";
import { GtError, hashToken, newToken, rateLimit, audit } from "./core";
import { createTransport, issueCredential } from "./service";

/**
 * Zugang ohne Registrierung:
 *  - Organisations-Link (vom MOC/Admin je Organisation erzeugt, widerrufbar):
 *    berechtigt nur zur Anmeldung NEUER Transporte dieser Organisation.
 *  - Auftrags-Link (vom MOC für einen vorbereiteten Transport): berechtigt
 *    nur zum Beitritt zu genau diesem Transport.
 * Beide liefern bei Einlösung einen gerätebezogenen Crew-Token für genau
 * einen Transport. Das Geheimnis steht im URL-Fragment (#…) und gelangt so
 * nicht in Server- oder Proxy-Logs.
 */

export async function createLink(opts: { organizationId: string; transportId?: string; label: string; validDays?: number | null; actor: { userId: string; name: string } }) {
  const raw = newToken(24);
  const expiresAt = opts.validDays ? new Date(Date.now() + opts.validDays * 86_400_000) : null;
  const link = await prisma.gtAccessLink.create({
    data: { organizationId: opts.organizationId, transportId: opts.transportId ?? null, tokenHash: hashToken(raw), label: opts.label.slice(0, 120), createdById: opts.actor.userId, expiresAt },
  });
  await audit({ actorUserId: opts.actor.userId, actorLabel: opts.actor.name, action: opts.transportId ? "gt.link.transport_created" : "gt.link.org_created", objectType: "gt_access_link", objectId: link.id, detail: { organizationId: opts.organizationId, transportId: opts.transportId ?? null, expiresAt } });
  return { id: link.id, token: raw, path: (opts.transportId ? "/t/beitreten#" : "/t/anmelden#") + raw };
}

async function resolveLink(token: string, ip: string) {
  if (!rateLimit(`link:${ip}`, 30, 600_000)) throw new GtError("Zu viele Versuche – bitte später erneut", 429);
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new GtError("Zugangslink ungültig", 401);
  const link = await prisma.gtAccessLink.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { organization: { select: { id: true, name: true, active: true } }, transport: { select: { id: true, lifecycle: true, reference: true, caseId: true } } },
  });
  if (!link || link.revokedAt || (link.expiresAt && link.expiresAt < new Date()) || !link.organization.active) {
    throw new GtError("Zugangslink ungültig, abgelaufen oder widerrufen – bitte beim MOC einen neuen Link anfordern", 401);
  }
  return link;
}

export async function describeLink(token: string, ip: string) {
  const link = await resolveLink(token, ip);
  const vehicles = await prisma.gtVehicle.findMany({ where: { organizationId: link.organizationId, active: true }, orderBy: [{ lastUsedAt: "desc" }, { callSign: "asc" }], take: 30, select: { id: true, callSign: true, defaultPhone: true } });
  return {
    mode: link.transportId ? ("transport" as const) : ("organization" as const),
    organization: { id: link.organization.id, name: link.organization.name },
    transport: link.transport ? { id: link.transport.id, reference: link.transport.reference, caseId: link.transport.caseId, lifecycle: link.transport.lifecycle } : null,
    vehicles,
  };
}

/** Beitritt zu einem vom MOC vorbereiteten Transport über Auftrags-Link. */
export async function joinViaTransportLink(token: string, ip: string) {
  const link = await resolveLink(token, ip);
  if (!link.transportId || !link.transport) throw new GtError("Dies ist kein Auftrags-Link");
  if (link.transport.lifecycle === "COMPLETED" || link.transport.lifecycle === "CANCELLED") throw new GtError("Transport ist bereits abgeschlossen", 409);
  const credential = await prisma.$transaction(async (tx) => {
    await tx.gtAccessLink.update({ where: { id: link.id }, data: { useCount: { increment: 1 }, lastUsedAt: new Date() } });
    return issueCredential(tx, link.transportId!, link.id);
  });
  await audit({ actorLabel: "Besatzung", action: "gt.link.redeemed", objectType: "gt_transport", objectId: link.transportId, detail: { linkId: link.id } });
  return { transportId: link.transportId, credential };
}

export interface RegisterBody {
  token: string;
  caseId: string;
  callSign: string;
  vehicleId?: string | null;
  phone: string;
  kind?: "PATIENT" | "CREW_ONLY";
  /** Bewusst einem vorbereiteten Auftrag beitreten (nach Rückfrage) */
  joinTransportId?: string;
  /** Trotz vorbereitetem Auftrag neu anlegen */
  forceNew?: boolean;
  initialEvents?: unknown[];
}

export async function registerViaOrgLink(b: RegisterBody, ip: string) {
  const link = await resolveLink(b.token, ip);
  if (link.transportId) throw new GtError("Dieser Link gilt nur für einen bestimmten Transport");
  const caseId = caseIdSchema.safeParse(b.caseId);
  if (!caseId.success) throw new GtError("Fall-ID ungültig");
  const phone = phoneSchema.safeParse(b.phone);
  if (!phone.success) throw new GtError("Telefonnummer ungültig");
  const callSign = (b.callSign ?? "").trim().slice(0, 60);
  if (!callSign) throw new GtError("Fahrzeugkennung bzw. Funkrufname fehlt");

  // Vorbereitete Aufträge derselben Organisation zur selben Fall-ID anbieten
  // (nur innerhalb der eigenen Organisation – nie organisationsübergreifend).
  const prepared = await prisma.gtTransport.findMany({
    where: { organizationId: link.organizationId, caseId: caseId.data, lifecycle: { in: ["PREPARED", "ACTIVE"] } },
    select: { id: true, reference: true, lifecycle: true, kind: true, callSign: true },
  });
  if (b.joinTransportId) {
    const target = prepared.find((p) => p.id === b.joinTransportId);
    if (!target) throw new GtError("Auftrag nicht gefunden oder nicht Ihrer Organisation zugeordnet", 404);
    const credential = await prisma.$transaction(async (tx) => {
      await tx.gtAccessLink.update({ where: { id: link.id }, data: { useCount: { increment: 1 }, lastUsedAt: new Date() } });
      return issueCredential(tx, target.id, link.id);
    });
    await audit({ actorLabel: callSign, action: "gt.transport.joined_prepared", objectType: "gt_transport", objectId: target.id, detail: { linkId: link.id } });
    return { status: "joined" as const, transportId: target.id, credential, initialEventsSubmitted: false };
  }
  if (prepared.length && !b.forceNew) {
    return { status: "choose" as const, prepared: prepared.map((p) => ({ id: p.id, reference: p.reference, lifecycle: p.lifecycle, kind: p.kind, callSign: p.callSign })) };
  }

  let vehicleId = b.vehicleId ?? null;
  if (vehicleId) {
    const v = await prisma.gtVehicle.findFirst({ where: { id: vehicleId, organizationId: link.organizationId } });
    if (!v) vehicleId = null;
  }
  if (!vehicleId) {
    const v = await prisma.gtVehicle.upsert({
      where: { organizationId_callSign: { organizationId: link.organizationId, callSign } },
      create: { organizationId: link.organizationId, callSign, defaultPhone: phone.data },
      update: { defaultPhone: phone.data },
    });
    vehicleId = v.id;
  }
  await prisma.gtAccessLink.update({ where: { id: link.id }, data: { useCount: { increment: 1 }, lastUsedAt: new Date() } });
  const created = await createTransport(
    {
      organizationId: link.organizationId, caseId: caseId.data, kind: b.kind ?? "PATIENT", callSign, phone: phone.data, vehicleId,
      via: "ORG_LINK", initialEvents: b.initialEvents ?? [], issueCredentialViaLink: link.id,
    },
    { kind: "CREW", label: callSign, channel: "APP" },
  );
  await audit({ actorLabel: callSign, action: "gt.transport.self_registered", objectType: "gt_transport", objectId: created.id, detail: { linkId: link.id } });
  return { status: "created" as const, transportId: created.id, reference: created.reference, credential: created.credential!, results: created.results, initialEventsSubmitted: true };
}
