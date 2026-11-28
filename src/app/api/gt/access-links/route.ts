import { prisma } from "@/lib/prisma";
import { errorResponse, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { createLink } from "@/lib/gt/server/links";

/** Organisations-Link erzeugen. Der Link wird nur einmal angezeigt. */
export async function POST(req: Request) {
  try {
    const moc = await requireMoc();
    const b = (await req.json().catch(() => ({}))) as { organizationId?: string; label?: string; validDays?: number | null };
    const org = await prisma.organization.findUnique({ where: { id: String(b.organizationId ?? "") } });
    if (!org || !org.active) throw new GtError("Organisation nicht gefunden", 404);
    const days = b.validDays === null || b.validDays === undefined ? 180 : Math.min(Math.max(1, Math.round(Number(b.validDays))), 365);
    const link = await createLink({ organizationId: org.id, label: (b.label ?? `${org.name}`).toString().slice(0, 120), validDays: days, actor: moc });
    return Response.json({ id: link.id, path: link.path });
  } catch (e) {
    return errorResponse(e);
  }
}
