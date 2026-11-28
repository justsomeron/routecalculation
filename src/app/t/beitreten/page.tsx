"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { saveAccess } from "@/lib/gt/client/crewStore";
import { Btn, useClientValue } from "@/components/gt/ui";

/** Auftrags-Link des MOC einlösen: Token steht im URL-Fragment (nicht in Logs). */
export default function Join() {
  const router = useRouter();
  const [info, setInfo] = useState<{ organization: { name: string }; transport: { reference: string; caseId: string } | null } | null>(null);
  const [fetchError, setError] = useState<string | null>(null);
  const token = useClientValue(() => location.hash.slice(1)) ?? "";
  const hashRead = useClientValue(() => "1") === "1";
  const error = fetchError ?? (hashRead && !token ? "Link unvollständig – bitte den vollständigen Link öffnen." : null);
  useEffect(() => {
    const t = token;
    if (!t) return;
    fetch("/api/gt/crew/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t }) })
      .then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error); if (b.mode !== "transport") { location.replace("/t/anmelden#" + t); return; } setInfo(b); })
      .catch((e) => setError(e.message));
  }, [token]);
  const join = async () => {
    const r = await fetch("/api/gt/crew/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    const b = await r.json();
    if (!r.ok) return setError(b.error);
    saveAccess({ transportId: b.transportId, token: b.credential, reference: info?.transport?.reference, caseId: info?.transport?.caseId, organizationName: info?.organization.name, addedAt: new Date().toISOString() });
    history.replaceState(null, "", "/t/beitreten");
    router.replace(`/t/${b.transportId}`);
  };
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-2xl font-bold">Transportauftrag übernehmen</h1>
      {error && <p className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
      {info?.transport && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
          <div className="text-xl font-bold">{info.transport.caseId}</div>
          <div className="text-sm text-slate-600 dark:text-slate-300">{info.transport.reference} · {info.organization.name}</div>
          <p className="text-sm">Dieses Gerät erhält Zugang ausschließlich zu diesem Transport. Eine Registrierung ist nicht nötig.</p>
          <Btn variant="primary" className="w-full min-h-12" onClick={join}>Auftrag auf diesem Gerät öffnen</Btn>
        </div>
      )}
    </main>
  );
}
