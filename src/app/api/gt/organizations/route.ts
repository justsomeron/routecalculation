import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";

export const dynamic = "force-dynamic";

/** Organisationen (Transportpartner) mit Fahrzeugen und Organisations-Links. */
export async function GET() {
  try {
    await requireMoc();
    const orgs = await prisma.organization.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, type: true, city: true, contactPhone: true, parent: { select: { id: true, name: true } },
        gtVehicles: { where: { active: true }, select: { id: true, callSign: true, defaultPhone: true }, orderBy: { callSign: "asc" } },
        gtAccessLinks: { where: { transportId: null }, orderBy: { createdAt: "desc" }, select: { id: true, label: true, createdAt: true, expiresAt: true, revokedAt: true, useCount: true, lastUsedAt: true } },
      },
    });
    return Response.json({ organizations: orgs });
  } catch (e) {
    return errorResponse(e);
  }
}
