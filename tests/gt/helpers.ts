import { randomUUID } from "node:crypto";
import type { EventType, PayloadOf, StoredEvent, ActorKind } from "@/lib/gt/domain/events";

export const T0 = Date.parse("2026-11-20T08:00:00Z");
export const min = (m: number) => new Date(T0 + m * 60_000).toISOString();

export function ev<T extends EventType>(
  type: T,
  payload: PayloadOf<T>,
  atMin: number,
  opts: { receivedMin?: number; actor?: ActorKind; id?: string } = {},
): StoredEvent<T> {
  return {
    id: opts.id ?? randomUUID(),
    type,
    occurredAt: min(atMin),
    receivedAt: min(opts.receivedMin ?? atMin),
    actorKind: opts.actor ?? "CREW",
    actorLabel: opts.actor === "MOC" ? "MOC Test" : "RTW 01",
    channel: opts.actor === "MOC" ? "MOC" : "APP",
    payload,
  };
}

export const created = (kind: "PATIENT" | "CREW_ONLY" = "PATIENT", actor: ActorKind = "CREW") =>
  ev("CREATED", { caseId: "DRK-2026-12345", kind, callSign: "RTW 01", phone: "+491701234567" }, 0, { actor });
