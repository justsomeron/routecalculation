import { prisma } from "@/lib/prisma";
import { audit, errorResponse, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";

/** Link widerrufen. Bereits ausgestellte Gerätezugänge bleiben für ihren Transport gültig (optional mitwiderrufen). */
export async function DELETE(req: Request, ctx: RouteContext<"/api/gt/access-links/[id]">) {
  try {
    const moc = await requireMoc();
    const { id } = await ctx.params;
    const alsoDevices = new URL(req.url).searchParams.get("devices") === "1";
    const link = await prisma.gtAccessLink.findUnique({ where: { id } });
    if (!link) throw new GtError("Link nicht gefunden", 404);
    await prisma.gtAccessLink.update({ where: { id }, data: { revokedAt: link.revokedAt ?? new Date() } });
    let devices = 0;
    if (alsoDevices) devices = (await prisma.gtCrewCredential.updateMany({ where: { viaLinkId: id, revokedAt: null }, data: { revokedAt: new Date() } })).count;
    await audit({ actorUserId: moc.userId, actorLabel: moc.name, action: "gt.link.revoked", objectType: "gt_access_link", objectId: id, detail: { devicesRevoked: devices } });
    return Response.json({ ok: true, devicesRevoked: devices });
  } catch (e) {
    return errorResponse(e);
  }
}
