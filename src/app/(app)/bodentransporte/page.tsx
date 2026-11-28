import { getSettings } from "@/lib/gt/server/core";
import { mapConfig, mocPageUser } from "@/lib/gt/server/pageGuard";
import { NoAccess } from "@/components/gt/NoAccess";
import { LiveDashboard } from "./LiveDashboard";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!(await mocPageUser())) return <NoAccess />;
  const settings = await getSettings();
  const map = mapConfig();
  return <LiveDashboard popupSeconds={settings.popupSeconds} tileUrl={map.tileUrl} attribution={map.attribution} />;
}
