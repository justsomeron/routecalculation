import { audit, errorResponse, getSettings, GtError } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { buildDetail } from "@/lib/gt/server/projection";
import { toCsv } from "@/lib/gt/server/csv";
import { describeEntry } from "@/lib/gt/describe";
import { fmtDateTime } from "@/lib/gt/domain/time";

export const dynamic = "force-dynamic";

/** Export eines Transports (Verlauf als CSV oder vollständige Daten als JSON) – ohne Standortkoordinaten. */
export async function GET(req: Request, ctx: RouteContext<"/api/gt/transports/[id]/export">) {
  try {
    const moc = await requireMoc();
    const { id } = await ctx.params;
    const format = new URL(req.url).searchParams.get("format") === "json" ? "json" : "csv";
    const d = await buildDetail(id, await getSettings());
    if (!d) throw new GtError("Transport nicht gefunden", 404);
    await audit({ actorUserId: moc.userId, actorLabel: moc.name, action: "gt.export.transport", objectType: "gt_transport", objectId: id, detail: { format } });
    const name = `${d.summary.caseId}_${d.summary.reference}`.replace(/[^A-Za-z0-9_-]/g, "_");
    if (format === "json") {
      const { locations: _l, ...summary } = d.summary;
      void _l;
      const body = JSON.stringify({ exportedAt: new Date().toISOString(), exportedBy: moc.name, summary, state: d.state, acks: d.acks, locationRequests: d.locationRequests.map((r) => ({ ...r })) }, null, 2);
      return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.json"`, "Cache-Control": "no-store" } });
    }
    const rows = d.state.timeline.map((t) => [
      fmtDateTime(t.occurredAt), fmtDateTime(t.receivedAt), t.late ? "ja" : "", t.statusAt ?? "", describeEntry(t), t.actorLabel, t.channel,
      t.corrected ? "korrigiert" : "", t.voided ? "zurückgezogen" : "",
    ]);
    const csv = toCsv(["Ereigniszeit (Berlin)", "Empfang (Berlin)", "verspätet", "Status zu dem Zeitpunkt", "Eintrag", "Von", "Kanal", "Korrektur", "Zurückgezogen"], rows);
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
