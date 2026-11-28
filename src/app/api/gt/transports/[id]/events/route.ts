import { errorResponse } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { appendEvents } from "@/lib/gt/server/service";

/** MOC erfasst stellvertretend bzw. ergänzt/korrigiert (Kanal „MOC“). */
export async function POST(req: Request, ctx: RouteContext<"/api/gt/transports/[id]/events">) {
  try {
    const moc = await requireMoc();
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as { events?: unknown[] };
    const { results } = await appendEvents(id, body.events ?? [], { kind: "MOC", label: moc.name, channel: "MOC", userId: moc.userId });
    return Response.json({ results });
  } catch (e) {
    return errorResponse(e);
  }
}
