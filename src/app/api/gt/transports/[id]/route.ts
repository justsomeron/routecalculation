import { errorResponse, getSettings, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { buildDetail } from "@/lib/gt/server/projection";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/gt/transports/[id]">) {
  try {
    await requireMoc();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new GtError("Transport nicht gefunden", 404);
    const d = await buildDetail(id, await getSettings());
    if (!d) throw new GtError("Transport nicht gefunden", 404);
    return Response.json(d, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
