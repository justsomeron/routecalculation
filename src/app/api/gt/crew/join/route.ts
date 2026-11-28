import { clientIp, errorResponse } from "@/lib/gt/server/core";
import { joinViaTransportLink } from "@/lib/gt/server/links";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { token?: string };
    return Response.json(await joinViaTransportLink(String(body.token ?? ""), clientIp(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
