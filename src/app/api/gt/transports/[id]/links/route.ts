import { prisma } from "@/lib/prisma";
import { errorResponse, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { createLink } from "@/lib/gt/server/links";

/** Auftrags-Link für die Besatzung erzeugen (z. B. per SMS/Telefon weitergeben). */
export async function POST(_req: Request, ctx: RouteContext<"/api/gt/transports/[id]/links">) {
  try {
    const moc = await requireMoc();
    const { id } = await ctx.params;
    const t = await prisma.gtTransport.findUnique({ where: { id }, select: { organizationId: true, reference: true, lifecycle: true } });
    if (!t) throw new GtError("Transport nicht gefunden", 404);
    if (t.lifecycle === "COMPLETED" || t.lifecycle === "CANCELLED") throw new GtError("Transport ist abgeschlossen", 409);
    const link = await createLink({ organizationId: t.organizationId, transportId: id, label: `Auftrag ${t.reference}`, validDays: 14, actor: moc });
    return Response.json({ path: link.path });
  } catch (e) {
    return errorResponse(e);
  }
}
