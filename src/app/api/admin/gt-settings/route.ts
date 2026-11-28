import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit, errorResponse, getSettings, GtError } from "@/lib/gt/server/core";
import { requireAdmin } from "@/lib/gt/server/access";
import { clampLocationSettings, DEFAULT_LOCATION_SETTINGS } from "@/lib/gt/domain/locationPolicy";
import { DEFAULT_THRESHOLDS } from "@/lib/gt/domain/warnings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    return Response.json({ settings: await getSettings(), defaults: { location: DEFAULT_LOCATION_SETTINGS, thresholds: DEFAULT_THRESHOLDS } });
  } catch (e) {
    return errorResponse(e);
  }
}

const num = z.number().finite();
const schema = z.object({
  popupSeconds: z.number().int().min(10).max(600),
  thresholds: z.object({ approachMin: num, waitMin: num, etaGraceMin: num, resumeGraceMin: num, transportMin: num, handoverMin: num, status2Min: num, kmConfirmAbove: num }),
  location: z.object({ liveEnabled: z.boolean(), onceEnabled: z.boolean(), onceVisibleMinutes: num, requestPendingMinutes: num, maxRequestsPerWindow: num, requestWindowMinutes: num, minRequestGapMinutes: num, liveMaxHours: num, liveDelayedSeconds: num, liveLostSeconds: num }),
  externalChannelsEnabled: z.boolean(),
  patientDocsUrl: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]).nullable(),
});

export async function PUT(req: Request) {
  try {
    const admin = await requireAdmin();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new GtError("Ungültige Einstellungen");
    const b = parsed.data;
    for (const v of Object.values(b.thresholds)) if (v < 0 || v > 100_000) throw new GtError("Schwellenwert außerhalb des zulässigen Bereichs");
    const location = clampLocationSettings(b.location);
    const before = await getSettings();
    await prisma.gtSettings.upsert({
      where: { id: 1 },
      create: { id: 1, popupSeconds: b.popupSeconds, thresholds: b.thresholds, location: { ...location }, externalChannelsEnabled: b.externalChannelsEnabled, patientDocsUrl: b.patientDocsUrl || null, updatedById: admin.userId },
      update: { popupSeconds: b.popupSeconds, thresholds: b.thresholds, location: { ...location }, externalChannelsEnabled: b.externalChannelsEnabled, patientDocsUrl: b.patientDocsUrl || null, updatedById: admin.userId },
    });
    await audit({ actorUserId: admin.userId, actorLabel: admin.name, action: "gt.settings.changed", detail: { before, after: { ...b, location } } });
    if (!location.liveEnabled || !location.onceEnabled) {
      // Deaktivierung wirkt sofort: laufende Freigaben/Positionen entfernen
      if (!location.liveEnabled) {
        await prisma.gtLiveConsent.updateMany({ where: { endedAt: null }, data: { endedAt: new Date(), endReason: "Administrativ deaktiviert" } });
        await prisma.gtLocation.deleteMany({ where: { kind: "LIVE" } });
      }
      if (!location.onceEnabled) await prisma.gtLocation.deleteMany({ where: { kind: "ONCE" } });
    }
    return Response.json({ settings: await getSettings() });
  } catch (e) {
    return errorResponse(e);
  }
}
