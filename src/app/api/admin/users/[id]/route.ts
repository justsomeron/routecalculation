import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const schema = z.object({
  role: z.enum(["ADMIN", "DISPATCHER", "BUSINESS_DEVELOPMENT"]).optional(),
  active: z.boolean().optional(),
  name: z.string().min(1).optional(),
  modulePermissions: z.array(z.enum(["GROUND_TRANSPORT_MOC"])).optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Ungültige Eingabe" }, { status: 400 });
  }

  if (id === currentUser.id && parsed.data.active === false) {
    return NextResponse.json(
      { error: "Du kannst dich nicht selbst deaktivieren." },
      { status: 400 },
    );
  }
  if (
    id === currentUser.id &&
    parsed.data.role &&
    parsed.data.role !== "ADMIN"
  ) {
    return NextResponse.json(
      { error: "Du kannst dir nicht selbst die Admin-Rolle entziehen." },
      { status: 400 },
    );
  }

  const before = await prisma.user.findUnique({ where: { id }, select: { modulePermissions: true, active: true } });
  const revokes =
    parsed.data.active === false ||
    (parsed.data.modulePermissions !== undefined &&
      (before?.modulePermissions ?? []).some((p) => !parsed.data.modulePermissions!.includes(p)));
  const user = await prisma.user.update({
    where: { id },
    // Deaktivierung oder Entzug einer Modulberechtigung beendet alle Sitzungen
    data: { ...parsed.data, ...(revokes ? { sessionVersion: { increment: 1 } } : {}) },
  });
  if (parsed.data.modulePermissions !== undefined) {
    await prisma.gtAudit.create({
      data: { actorUserId: currentUser.id, actorLabel: currentUser.name, action: "user.module_permissions_changed", objectType: "user", objectId: id, detail: { before: before?.modulePermissions ?? [], after: parsed.data.modulePermissions } },
    });
  }

  return NextResponse.json({ ok: true, user: { ...user, passwordHash: undefined } });
}
