"use client";

import Link from "next/link";
import { useMemo } from "react";
import { listAccess, storageAvailable, type CrewAccess } from "@/lib/gt/client/crewStore";
import { useClientValue } from "@/components/gt/ui";

export default function PartnerHome() {
  const raw = useClientValue(() => (storageAvailable() ? JSON.stringify(listAccess()) : "blocked"));
  const storage = raw !== "blocked";
  const list = useMemo<CrewAccess[] | null>(() => (raw && raw !== "blocked" ? (JSON.parse(raw) as CrewAccess[]) : raw === "blocked" ? [] : null), [raw]);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-2xl font-bold">Meine Transporte auf diesem Gerät</h1>
      {!storage && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">Der Browser blockiert lokalen Speicher (z. B. privater Modus). Zugänge können nicht gespeichert werden.</p>}
      {list && list.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
          <p className="mb-2"><b>Noch kein Transport auf diesem Gerät.</b></p>
          <p>Eine Registrierung ist nicht erforderlich. Öffnen Sie einfach</p>
          <ul className="ml-5 list-disc">
            <li>den <b>Auftrags-Link</b>, den Sie vom MOC erhalten haben, oder</li>
            <li>den <b>Organisations-Link</b> Ihrer Wache/Ihres Verbands, um einen Transport mit der Fall-ID anzumelden.</li>
          </ul>
          <p className="mt-2 text-slate-600 dark:text-slate-300">Die Kenntnis einer Fall-ID allein reicht aus Sicherheitsgründen nicht aus.</p>
        </div>
      )}
      <ul className="space-y-2">
        {list?.map((a) => (
          <li key={a.transportId}>
            <Link href={`/t/${a.transportId}`} className="block rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
              <div className="text-lg font-bold">{a.caseId ?? "Transport"}</div>
              <div className="text-sm text-slate-600 dark:text-slate-300">{a.reference} · {a.organizationName}</div>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">Datenschutz: Auf diesem Gerät werden nur der Zugang je Transport und noch nicht übertragene Meldungen gespeichert – keine Standortdaten.</p>
    </main>
  );
}
