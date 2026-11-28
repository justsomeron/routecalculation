import "server-only";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { GtError, hashToken, rateLimit, clientIp } from "./core";

export type MocActor = { userId: string; name: string; isAdmin: boolean };

/**
 * MOC-Zugriff: gültige, nicht widerrufene Sitzung UND ausdrücklich erteilte
 * Modulberechtigung GROUND_TRANSPORT_MOC (bei jedem Request frisch aus der
 * Datenbank geprüft – Entzug wirkt sofort). Die Wahl eines Arbeitsbereichs
 * in der Oberfläche ist niemals selbst eine Berechtigung.
 */
export async function requireMoc(): Promise<MocActor> {
  const user = await getCurrentUser();
  if (!user) throw new GtError("Nicht angemeldet", 401);
  if (!user.modulePermissions.includes("GROUND_TRANSPORT_MOC")) throw new GtError("Keine Berechtigung für Bodentransporte", 403);
  return { userId: user.id, name: user.name, isAdmin: user.role === "ADMIN" };
}

export async function requireAdmin(): Promise<MocActor> {
  const user = await getCurrentUser();
  if (!user) throw new GtError("Nicht angemeldet", 401);
  if (user.role !== "ADMIN") throw new GtError("Keine Berechtigung", 403);
  return { userId: user.id, name: user.name, isAdmin: true };
}

export type CrewActor = { credentialId: string; transportId: string; label: string };

/**
 * Transportpartner ohne Registrierung: gerätebezogener Bearer-Token, der
 * genau EINEN Transport berechtigt. Fall-ID oder Telefonnummer allein
 * berechtigen nie. Kein Cookie → keine CSRF-Angriffsfläche.
 */
export async function requireCrew(req: Request, transportId: string): Promise<CrewActor> {
  const ip = clientIp(req);
  if (!rateLimit(`crew:${ip}`, 600, 60_000)) throw new GtError("Zu viele Anfragen – bitte kurz warten", 429);
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(auth);
  if (!m) throw new GtError("Kein gültiger Zugang auf diesem Gerät", 401);
  const cred = await prisma.gtCrewCredential.findUnique({
    where: { tokenHash: hashToken(m[1]) },
    include: { transport: { select: { id: true, callSign: true } } },
  });
  const now = new Date();
  if (!cred || cred.revokedAt || cred.expiresAt < now || cred.transportId !== transportId) {
    if (!rateLimit(`crew-fail:${ip}`, 30, 600_000)) throw new GtError("Zu viele Fehlversuche", 429);
    throw new GtError("Zugang ungültig, abgelaufen oder für diesen Transport nicht berechtigt", 401);
  }
  if (!cred.lastSeenAt || now.getTime() - cred.lastSeenAt.getTime() > 60_000) {
    await prisma.gtCrewCredential.update({ where: { id: cred.id }, data: { lastSeenAt: now } });
  }
  return { credentialId: cred.id, transportId: cred.transportId, label: cred.transport.callSign ?? "Besatzung" };
}
