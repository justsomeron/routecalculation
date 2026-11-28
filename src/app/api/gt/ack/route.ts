import { errorResponse, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { acknowledge } from "@/lib/gt/server/service";

/** Ausdrückliche Kenntnisnahme (Person + Zeit), synchronisiert über alle Arbeitsplätze. */
export async function POST(req: Request) {
  try {
    const moc = await requireMoc();
    const b = (await req.json().catch(() => ({}))) as { eventIds?: unknown };
    const ids = Array.isArray(b.eventIds) ? b.eventIds.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)).slice(0, 200) : [];
    if (!ids.length) throw new GtError("Keine Meldung ausgewählt");
    return Response.json({ acknowledged: await acknowledge(ids, moc.userId, moc.name) });
  } catch (e) {
    return errorResponse(e);
  }
}
