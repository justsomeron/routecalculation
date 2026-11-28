import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import type { NotificationItem } from "@/lib/gt/dto";

export const dynamic = "force-dynamic";

/**
 * Benachrichtigungscenter: Mitteilungen der Besatzungen und Notfallmeldungen
 * inkl. Kenntnisnahmen. Ungelesene bleiben auch nach Transportabschluss sichtbar.
 */
export async function GET(req: Request) {
  try {
    await requireMoc();
    const filter = new URL(req.url).searchParams.get("filter") ?? "unread";
    const since = new Date(Date.now() - 14 * 86_400_000);
    const rows = await prisma.gtEvent.findMany({
      where: {
        // Notfälle immer (auch stellvertretend durch das MOC erfasst); Ergänzungen
        // und Mitteilungen nur, wenn sie nicht vom MOC selbst stammen.
        OR: [{ type: { in: ["MESSAGE", "EMERGENCY_UPDATE"] }, actorKind: { not: "MOC" } }, { type: "EMERGENCY" }],
        ...(filter === "unread" ? { acks: { none: {} } } : { receivedAt: { gte: since } }),
      },
      include: { acks: { orderBy: { at: "asc" } }, transport: { select: { id: true, reference: true, caseId: true, callSign: true, phone: true, status: true, lifecycle: true, state: true, organization: { select: { name: true } } } } },
      orderBy: { receivedAt: "desc" },
      take: 300,
    });
    const items: NotificationItem[] = rows.map((r) => {
      const p = r.payload as Record<string, unknown>;
      const st = r.transport.state as unknown as { emergencies?: { eventId: string; emergencyId: string; description: string; newDestination: string | null; originalDestination: { label?: string } | null }[] };
      const em = r.type !== "MESSAGE" ? st.emergencies?.find((e) => e.eventId === r.id || e.emergencyId === p.emergencyId) : undefined;
      const text = r.type === "MESSAGE" ? String(p.text ?? "") : r.type === "EMERGENCY" ? String(p.description ?? "") : String(p.description ?? p.note ?? (p.newDestination ? `Neues Ziel: ${p.newDestination}` : p.resolved ? "Notfall als erledigt markiert" : "Ergänzung"));
      return {
        eventId: r.id, transportId: r.transport.id, reference: r.transport.reference, caseId: r.transport.caseId, organizationName: r.transport.organization.name,
        callSign: r.transport.callSign, phone: r.transport.phone, status: r.transport.status, type: r.type as NotificationItem["type"], text,
        occurredAt: r.occurredAt.toISOString(), receivedAt: r.receivedAt.toISOString(), channel: r.channel, actorLabel: r.actorLabel,
        transportClosed: r.transport.lifecycle === "COMPLETED" || r.transport.lifecycle === "CANCELLED",
        acks: r.acks.map((a) => ({ userName: a.userName, at: a.at.toISOString() })),
        emergency: em ? { description: em.description, newDestination: em.newDestination, originalDestination: em.originalDestination?.label ?? null } : undefined,
      };
    });
    return Response.json({ items, serverTime: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
