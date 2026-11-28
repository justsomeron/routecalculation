import { errorResponse } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { cancelRequest } from "@/lib/gt/server/location";

export async function DELETE(_req: Request, ctx: RouteContext<"/api/gt/transports/[id]/location-requests/[rid]">) {
  try {
    await requireMoc();
    const { id, rid } = await ctx.params;
    await cancelRequest(id, rid);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
