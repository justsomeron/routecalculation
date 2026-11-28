import { errorResponse, GtError } from "@/lib/gt/server/core";
import { requireCrew } from "@/lib/gt/server/access";
import { crewRespond } from "@/lib/gt/server/location";

const ACTIONS = ["seen", "accept", "decline", "fail", "end", "fulfill"] as const;

export async function POST(req: Request, ctx: RouteContext<"/api/gt/crew/transports/[id]/location-requests/[rid]">) {
  try {
    const { id, rid } = await ctx.params;
    await requireCrew(req, id);
    const b = (await req.json().catch(() => ({}))) as { action?: string; reason?: string; lat?: number; lng?: number; accuracyM?: number; capturedAt?: string };
    if (!ACTIONS.includes(b.action as (typeof ACTIONS)[number])) throw new GtError("Unbekannte Aktion");
    if (b.action === "fulfill") {
      await crewRespond(id, rid, { action: "fulfill", lat: Number(b.lat), lng: Number(b.lng), accuracyM: Number(b.accuracyM), capturedAt: String(b.capturedAt) });
    } else if (b.action === "fail") {
      await crewRespond(id, rid, { action: "fail", reason: b.reason });
    } else {
      await crewRespond(id, rid, { action: b.action as "seen" | "accept" | "decline" | "end" });
    }
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
