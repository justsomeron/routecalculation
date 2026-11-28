import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { errorResponse, getSettings, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { buildSummaries } from "@/lib/gt/server/projection";
import { createTransport } from "@/lib/gt/server/service";
import { createLink } from "@/lib/gt/server/links";
import { caseIdSchema, phoneSchema } from "@/lib/gt/domain/events";
import { ORDER_CONTEXTS, WAYPOINT_KINDS, WAYPOINT_PURPOSES } from "@/lib/gt/domain/catalog";

export const dynamic = "force-dynamic";

const ACTIVE = ["PREPARED", "ACTIVE", "ENDED_INCOMPLETE"];

export async function GET(req: Request) {
  try {
    await requireMoc();
    const url = new URL(req.url);
    const scope = url.searchParams.get("scope") ?? "active";
    const settings = await getSettings();
    if (scope === "active") {
      return Response.json({ transports: await buildSummaries({ lifecycle: { in: ACTIVE } }, settings), serverTime: new Date().toISOString() });
    }
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
    const org = url.searchParams.get("org");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const where: Record<string, unknown> = { lifecycle: { in: ["COMPLETED", "CANCELLED"] } };
    if (q) where.OR = [{ caseId: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }, { callSign: { contains: q, mode: "insensitive" } }];
    if (org) where.organizationId = org;
    if (from || to) where.closedAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to + "T23:59:59Z") } : {}) };
    const all = await buildSummaries(where, settings);
    return Response.json({ transports: all.slice(0, 300), truncated: all.length > 300, serverTime: new Date().toISOString() });
  } catch (e) {
    return errorResponse(e);
  }
}

const createSchema = z.object({
  organizationId: z.string().min(1),
  caseId: caseIdSchema,
  kind: z.enum(["PATIENT", "CREW_ONLY"]),
  orderContext: z.enum(ORDER_CONTEXTS).optional(),
  callSign: z.string().trim().max(60).optional().transform((v) => v || undefined),
  phone: z.union([phoneSchema, z.literal("").transform(() => undefined)]).optional(),
  pickup: z.string().trim().max(200).optional().transform((v) => v || undefined),
  destination: z.string().trim().max(200).optional().transform((v) => v || undefined),
  info: z.string().trim().max(1000).optional().transform((v) => v || undefined),
  waypoints: z.array(z.object({ kind: z.enum(WAYPOINT_KINDS), purpose: z.enum(WAYPOINT_PURPOSES).optional(), label: z.string().trim().min(1).max(200), plannedArrival: z.iso.datetime({ offset: true }).optional() })).max(20).optional(),
  createLink: z.boolean().optional(),
});

/** MOC bereitet einen Transportauftrag vor (optional mit Auftrags-Link für die Besatzung). */
export async function POST(req: Request) {
  try {
    const moc = await requireMoc();
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new GtError("Eingaben unvollständig oder ungültig: " + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; "));
    const b = parsed.data;
    const org = await prisma.organization.findUnique({ where: { id: b.organizationId } });
    if (!org || !org.active) throw new GtError("Organisation nicht gefunden", 404);
    const now = new Date().toISOString();
    const initialEvents = (b.waypoints ?? []).map((w, i) => ({
      id: randomUUID(), type: "WAYPOINT_ADD", occurredAt: now,
      payload: { waypointId: "wp-" + randomUUID().slice(0, 12), kind: w.kind, purpose: w.purpose, label: w.label, order: i * 10, plannedArrival: w.plannedArrival },
    }));
    const created = await createTransport(
      { organizationId: org.id, caseId: b.caseId, kind: b.kind, orderContext: b.orderContext, callSign: b.callSign, phone: b.phone, pickup: b.pickup, destination: b.destination, info: b.info, via: "MOC", createdById: moc.userId, initialEvents },
      { kind: "MOC", label: moc.name, channel: "MOC", userId: moc.userId },
    );
    const link = b.createLink ? await createLink({ organizationId: org.id, transportId: created.id, label: `Auftrag ${created.reference}`, validDays: 14, actor: moc }) : null;
    return Response.json({ id: created.id, reference: created.reference, link: link ? { path: link.path } : null });
  } catch (e) {
    return errorResponse(e);
  }
}
