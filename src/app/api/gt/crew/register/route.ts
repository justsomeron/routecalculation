import { clientIp, errorResponse } from "@/lib/gt/server/core";
import { registerViaOrgLink, type RegisterBody } from "@/lib/gt/server/links";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as RegisterBody;
    return Response.json(await registerViaOrgLink(body, clientIp(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
