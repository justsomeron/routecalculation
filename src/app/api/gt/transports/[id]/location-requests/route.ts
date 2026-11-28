import { errorResponse } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { createRequest } from "@/lib/gt/server/location";

/** Einmalige Standortanfrage – liefert selbst KEINE Standortdaten. */
export async function POST(req: Request, ctx: RouteContext<"/api/gt/transports/[id]/location-requests">) {
  try {
    const moc = await requireMoc();
    const { id } = await ctx.params;
    const b = (await req.json().catch(() => ({}))) as { reason?: string };
    return Response.json(await createRequest(id, moc, typeof b.reason === "string" ? b.reason.trim() : undefined));
  } catch (e) {
    return errorResponse(e);
  }
}
