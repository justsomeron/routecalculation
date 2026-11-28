export function NoAccess() {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800">
      <h1 className="mb-2 text-xl font-bold">Keine Berechtigung</h1>
      <p className="text-slate-600 dark:text-slate-300">Für „Bodentransporte Live“ ist die ausdrücklich erteilte Berechtigung <b>MOC – Bodentransport</b> erforderlich. Bitte bei der Administration anfragen.</p>
    </div>
  );
}
