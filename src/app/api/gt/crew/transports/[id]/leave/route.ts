import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/gt/server/core";
import { requireCrew } from "@/lib/gt/server/access";
import { stopLive } from "@/lib/gt/server/location";

/** Transport von diesem Gerät entfernen: Zugang widerrufen, eigene Live-Freigabe beenden. */
export async function POST(req: Request, ctx: RouteContext<"/api/gt/crew/transports/[id]/leave">) {
  try {
    const { id } = await ctx.params;
    const crew = await requireCrew(req, id);
    const mine = await prisma.gtLiveConsent.findFirst({ where: { transportId: id, credentialId: crew.credentialId, endedAt: null } });
    if (mine) await stopLive(id, "Gerät abgemeldet");
    await prisma.gtCrewCredential.update({ where: { id: crew.credentialId }, data: { revokedAt: new Date() } });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
