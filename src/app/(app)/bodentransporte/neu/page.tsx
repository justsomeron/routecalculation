import { mocPageUser } from "@/lib/gt/server/pageGuard";
import { NoAccess } from "@/components/gt/NoAccess";
import { NewTransport } from "./NewTransport";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!(await mocPageUser())) return <NoAccess />;
  return <NewTransport />;
}
