import { errorResponse, GtError } from "@/lib/gt/server/core";
import { requireCrew } from "@/lib/gt/server/access";
import { liveFix, startLive, stopLive } from "@/lib/gt/server/location";

/** Freiwillige Live-Standortfreigabe: start | stop | fix. */
export async function POST(req: Request, ctx: RouteContext<"/api/gt/crew/transports/[id]/live">) {
  try {
    const { id } = await ctx.params;
    const crew = await requireCrew(req, id);
    const b = (await req.json().catch(() => ({}))) as { action?: string; consentAcknowledged?: boolean; lat?: number; lng?: number; accuracyM?: number; capturedAt?: string };
    if (b.action === "start") {
      if (b.consentAcknowledged !== true) throw new GtError("Bitte die Hinweise zur Standortfreigabe bestätigen");
      return Response.json(await startLive(id, crew.credentialId));
    }
    if (b.action === "stop") {
      await stopLive(id, "Durch Besatzung beendet");
      return Response.json({ ok: true });
    }
    if (b.action === "fix") {
      return Response.json(await liveFix(id, crew.credentialId, { lat: Number(b.lat), lng: Number(b.lng), accuracyM: Number(b.accuracyM), capturedAt: String(b.capturedAt) }));
    }
    throw new GtError("Unbekannte Aktion");
  } catch (e) {
    return errorResponse(e);
  }
}
