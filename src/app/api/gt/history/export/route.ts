import { audit, errorResponse, getSettings } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";
import { buildSummaries } from "@/lib/gt/server/projection";
import { toCsv } from "@/lib/gt/server/csv";
import { fmtDateTime } from "@/lib/gt/domain/time";
import { CLOSING_CATEGORY_LABELS, TRANSPORT_KIND_LABELS } from "@/lib/gt/domain/catalog";

export const dynamic = "force-dynamic";

/** Gefilterte Transportliste als CSV (ohne Standortdaten, ohne Mitteilungstexte). */
export async function GET(req: Request) {
  try {
    const moc = await requireMoc();
    const url = new URL(req.url);
    const where: Record<string, unknown> = { lifecycle: { in: ["COMPLETED", "CANCELLED"] } };
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const org = url.searchParams.get("org");
    if (org) where.organizationId = org;
    if (from || to) where.closedAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to + "T23:59:59Z") } : {}) };
    const list = await buildSummaries(where, await getSettings());
    await audit({ actorUserId: moc.userId, actorLabel: moc.name, action: "gt.export.history", detail: { count: list.length, from, to, org } });
    const dur = (a: string | null, b: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 60_000) : "");
    const csv = toCsv(
      ["Fall-ID", "Transport", "Organisation", "Fahrzeug", "Art", "Ergebnis", "Beginn", "Fahrtende", "Auftragsdauer (min, gesamt inkl. Unterbrechungen)", "Gesamtkilometer", "Abschlussmeldung", "Notfallmeldung"],
      list.map((t) => [
        t.caseId, t.reference, t.organization.name, t.callSign, TRANSPORT_KIND_LABELS[t.kind], t.lifecycle === "CANCELLED" ? "storniert" : "abgeschlossen",
        t.startedAt ? fmtDateTime(t.startedAt) : "", t.endedAt ? fmtDateTime(t.endedAt) : "", dur(t.startedAt, t.endedAt), t.totalKm ?? "",
        t.closingReport ? CLOSING_CATEGORY_LABELS[t.closingReport.category] : "", "",
      ]),
    );
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="bodentransporte.csv"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
