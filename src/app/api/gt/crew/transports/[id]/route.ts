import { errorResponse, getSettings } from "@/lib/gt/server/core";
import { requireCrew } from "@/lib/gt/server/access";
import { buildCrewDto } from "@/lib/gt/server/projection";

export async function GET(req: Request, ctx: RouteContext<"/api/gt/crew/transports/[id]">) {
  try {
    const { id } = await ctx.params;
    const crew = await requireCrew(req, id);
    const dto = await buildCrewDto(id, crew.credentialId, await getSettings());
    return Response.json(dto, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
