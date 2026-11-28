import { errorResponse } from "@/lib/gt/server/core";
import { requireCrew } from "@/lib/gt/server/access";
import { appendEvents } from "@/lib/gt/server/service";

/** Ereignisse der Besatzung (Outbox). Idempotent je Ereignis-ID. */
export async function POST(req: Request, ctx: RouteContext<"/api/gt/crew/transports/[id]/events">) {
  try {
    const { id } = await ctx.params;
    const crew = await requireCrew(req, id);
    const body = (await req.json().catch(() => ({}))) as { events?: unknown[] };
    const { results } = await appendEvents(id, body.events ?? [], { kind: "CREW", label: crew.label, channel: "APP", credentialId: crew.credentialId });
    return Response.json({ results, serverTime: new Date().toISOString() });
  } catch (e) {
    return errorResponse(e);
  }
}
