import { CrewTransport } from "./CrewTransport";

export default async function Page({ params }: PageProps<"/t/[id]">) {
  const { id } = await params;
  return <CrewTransport id={id} mocPhone={process.env.GT_MOC_PHONE ?? null} />;
}
