import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

/** Gemeinsamer Einstiegspunkt der Plattform (Arbeitsbereich-Auswahl + Anmeldung). */
export default function LoginPage() {
  return <LoginForm patientDocsUrl={process.env.PATIENTENDOKU_URL ?? null} />;
}
