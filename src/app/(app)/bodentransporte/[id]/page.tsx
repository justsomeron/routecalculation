import { mapConfig, mocPageUser } from "@/lib/gt/server/pageGuard";
import { NoAccess } from "@/components/gt/NoAccess";
import { TransportDetailView } from "./TransportDetailView";

export const dynamic = "force-dynamic";

export default async function Page({ params }: PageProps<"/bodentransporte/[id]">) {
  if (!(await mocPageUser())) return <NoAccess />;
  const { id } = await params;
  const map = mapConfig();
  return <TransportDetailView id={id} tileUrl={map.tileUrl} attribution={map.attribution} />;
}
