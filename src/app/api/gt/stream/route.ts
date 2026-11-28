import { errorResponse, subscribe, type BusMessage } from "@/lib/gt/server/core";
import { requireMoc } from "@/lib/gt/server/access";

export const dynamic = "force-dynamic";

/**
 * Server-Sent Events für das MOC. Überträgt nur IDs und Art der Änderung;
 * Inhalte holt der Client über die berechtigten Endpunkte. Heartbeat alle
 * 15 s, Berechtigung wird jede Minute neu geprüft. Nach einem
 * Verbindungsabbruch lädt der Client den vollständigen Stand neu (kein
 * Verlust verpasster Änderungen).
 */
export async function GET(req: Request) {
  try {
    await requireMoc();
  } catch (e) {
    return errorResponse(e);
  }
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup();
        }
      };
      send("hello", { serverTime: new Date().toISOString() });
      const unsub = subscribe((m: BusMessage) => send(m.kind, m));
      const hb = setInterval(() => send("heartbeat", { serverTime: new Date().toISOString() }), 15_000);
      const recheck = setInterval(async () => {
        try {
          await requireMoc();
        } catch {
          send("revoked", {});
          cleanup();
        }
      }, 60_000);
      cleanup = () => {
        unsub();
        clearInterval(hb);
        clearInterval(recheck);
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
