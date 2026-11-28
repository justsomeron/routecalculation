import { clientIp, errorResponse } from "@/lib/gt/server/core";
import { describeLink } from "@/lib/gt/server/links";

/** Zugangslink prüfen (ohne ihn einzulösen) – liefert Organisation und Fahrzeugvorschläge. */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { token?: string };
    return Response.json(await describeLink(String(body.token ?? ""), clientIp(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
