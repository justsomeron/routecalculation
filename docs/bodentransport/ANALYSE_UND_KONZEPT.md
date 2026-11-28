# Bestandsanalyse und Integrationskonzept – DRK Bodentransport

Stand: 2026-11-28 · Inkrement 1

## 1. Bestandsanalyse

### 1.1 Patientendokumentation (`justsomeron/patientendoku_claude`)

Gesichtet wurde der Branch `claude/grundgeruest-m0-m5`. Der Branch `main` enthält nur eine leere README.

| Thema | Befund (aus dem Repository, nichts angenommen) |
|---|---|
| Sprache/Stack | **TypeScript durchgängig**, nicht Python: npm-Workspace mit `packages/domain` (reiner Fachkern), `apps/server` (Node 22, Fastify 5, `pg`, zod) und `apps/web` (React 19, Vite, IndexedDB) |
| Datenbank | PostgreSQL 16, eigene SQL-Migrationen mit Prüfsumme, append-only-Trigger, Audit mit Hash-Kette |
| Auth | Konten nur durch Admin, Aktivierungslink, scrypt, Sitzungstoken (HttpOnly, SameSite=Strict) und CSRF-Header, TOTP-2FA (Pflicht u. a. für MOC), Rollen `admin`, `clinical_management`, `medical_director`, `moc`, `physician`, `medical_escort` und Geschäftsbereiche |
| Fall-ID | Fachliche Fall-ID (z. B. `DRK-2026-12345`), konfigurierbare Formatregeln, „unklar“ statt Ablehnung |
| Offline | Verschlüsselte Outbox, idempotent je Event-UUID, Ed25519-signierte Serverquittung |
| Deployment | Docker Compose (PostgreSQL + App + Caddy), Doku für Hetzner. **Ein Render-Deployment ist im Repository nicht beschrieben.** Ob der Betrieb heute über Render läuft, ist hier nicht prüfbar. |
| Reifegrad | Laut eigener README ein „Schulungs-/Teststand, nicht für Echtdaten“ |
| Design | Sachlich: weiß, dezentes Grau, sparsame rote DRK-Akzente (`#c8102e`), Status immer mit Symbol und Text, große Tippflächen |

**Folgerung:** Die Doku-App ist sicherheitstechnisch reif und klar abgegrenzt. Auftragsgemäß wurde **an ihr nichts verändert**, auch nicht an der Loginseite (siehe §4, offene Entscheidung E-01).

### 1.2 Routenkalkulation (`justsomeron/routecalculation`, dieses Repository)

| Thema | Befund |
|---|---|
| Stack | Next.js 16 (App Router), React 19, TypeScript, Prisma 6, PostgreSQL 16 + PostGIS, Tailwind 4, Leaflet/OSM, OpenRouteService, Photon |
| Zweck | MOC-Werkzeug: wirtschaftlichste Transporteure entlang einer Route finden |
| Stammdaten | **Organisationen der Transportpartner** (Kreisverband, Ortsverein, Extern) mit Fahrzeugtypen und Kontakt – genau die Partner des Bodentransports |
| Benutzer | MOC-Personal (Rollen `ADMIN`, `DISPATCHER`, `BUSINESS_DEVELOPMENT`), Einladung/Passwort-Reset per E-Mail |
| Auth vorher | JWT-Cookie (HS256, 12 h, SameSite=Lax), keine 2FA, kein CSRF-Schutz, kein Widerruf |
| Deployment | Docker Compose + Caddy auf Hetzner |

## 2. Architekturentscheidungen (ADR-Kurzform)

### ADR-01 – Bodentransport als Modul der MOC-Plattform (dieses Repository)
- **Entscheidung:** Das Modul entsteht in diesem Repository und teilt Benutzer, Organisationen und Deployment mit der Routenkalkulation. Gemeinsam bilden beide die Plattform „DRK Medical Operations“.
- **Gründe:** (1) Die Patientendoku darf nicht verändert werden. Ein Modul dort hätte Server-Bootstrap, Migrationen und Routing der Doku berührt. (2) Transportpartner-Stammdaten und MOC-Konten existieren hier bereits, so gibt es keine doppelte Benutzer- oder Organisationsverwaltung. (3) Ground-Transport-Daten werden bewusst getrennt von medizinischen Akten gehalten (Datenminimierung, Mandanten- und Zweckbindung).
- **Folge:** Die Patientendoku bleibt ein eigenständiges, eigens geschütztes System. Die Verknüpfung läuft über die Fall-ID als Referenzschlüssel, nicht über einen gemeinsamen Datenbestand.

### ADR-02 – Gemeinsamer Einstieg ohne Eingriff in die Doku
- `/login` ist der gemeinsame Einstieg mit Arbeitsbereichswahl (Arzt/Medical Escort, Bodentransportpartner, MOC, Clinical Management, Administration).
- Medizinische Arbeitsbereiche führen zur Anmeldung der Patientendoku (`PATIENTENDOKU_URL`).
- Nach der Anmeldung führt `/arbeitsbereich` direkt in den einzigen Bereich. Bei mehreren Bereichen kann man ohne erneute Anmeldung wechseln (Navigation).
- Die **Auswahl ist nie eine Berechtigung**: Jede Seite und API prüft serverseitig Rolle bzw. Modulberechtigung `GROUND_TRANSPORT_MOC`.
- **Single Sign-On** zwischen Doku und MOC-Plattform (z. B. OIDC) setzt Änderungen am Doku-Server voraus → offene Entscheidung E-02.

### ADR-03 – Ereignisprotokoll statt veränderbarer Statusfelder
- Jeder Auftrag ist ein **append-only Ereignisprotokoll** (`gt_event`, per DB-Trigger unveränderlich). Der aktuelle Zustand ist eine reine Ableitung (`src/lib/gt/domain/reducer.ts`), die als Projektion in `gt_transport.state` gespeichert wird.
- Damit sind tatsächliche Ereigniszeit, Übermittlungs- und Empfangszeit, verspätete Meldungen, Korrekturen (alt/neu), Notfälle und Historie ohne Sonderlogik nachvollziehbar. Beliebige Konstellationen (Crew-Transfers, Übernachtungen, Zwischenstopps) brauchen keine fest verdrahteten Varianten.
- Ereignis-IDs erzeugt das Absendegerät (UUID). Die Übertragung ist idempotent: keine Dubletten bei Wiederholung aus der Offline-Outbox.

### ADR-04 – Zugang für Transportpartner ohne Registrierung
- **Organisations-Link** (je Organisation, befristet, widerrufbar): erlaubt nur die Anmeldung *neuer* Transporte dieser Organisation.
- **Auftrags-Link** (je vom MOC vorbereitetem Auftrag): erlaubt nur den Beitritt zu genau diesem Auftrag.
- Beim Einlösen entsteht ein **gerätebezogener Bearer-Token für genau einen Transport** (gespeichert wird nur der SHA-256-Hash). Er gilt 14 Tage und nach Abschluss noch 72 h für Korrekturen.
- Fall-ID oder Telefonnummer allein berechtigen nie. Vorbereitete Aufträge werden nur innerhalb derselben Organisation angeboten. Selbstanmeldungen bleiben „unbestätigt“, bis das MOC sie bestätigt.
- Das Geheimnis steht im URL-Fragment (`#…`) und gelangt damit nicht in Server- oder Proxy-Logs.

### ADR-05 – Echtzeit über Server-Sent Events
- SSE (`/api/gt/stream`) überträgt nur IDs und Art der Änderung. Inhalte holt der Client über berechtigte Endpunkte nach.
- Heartbeat alle 15 s. Die Berechtigung wird minütlich neu geprüft. Fehlt der Heartbeat länger als 40 s, gilt die Verbindung als unterbrochen: Anzeige mit Datenstand und Neuaufbau.
- Nach jedem Verbindungsaufbau erfolgt ein Vollabgleich, deshalb gehen keine Änderungen verloren. Zusätzlich gleicht die App alle 60 s vollständig ab.
- Der Bus läuft prozessintern (eine Instanz laut docker-compose). Für mehrere Instanzen: PostgreSQL `LISTEN/NOTIFY` (Austausch nur in `src/lib/gt/server/core.ts`).

### ADR-06 – Karte: Leaflet + OpenStreetMap, Kachelserver konfigurierbar
- Leaflet war schon im Einsatz (Lizenz BSD-2). Es fallen keine Kosten an und es gibt keinen API-Schlüssel.
- Standortdaten der Fahrzeuge gehen **nie** an den Kartenanbieter. Der Kachelserver sieht nur die IP des MOC-Arbeitsplatzes und den Kartenausschnitt.
- `GT_MAP_TILE_URL` erlaubt einen eigenen Kachelserver (empfohlen für den Produktivbetrieb, siehe DATENSCHUTZKONZEPT §6).

### ADR-07 – Standort nur temporär und nur als aktuelle Position
- Es gibt eine Tabelle `gt_location` mit höchstens einer LIVE- und einer ONCE-Zeile je Transport und einer Pflicht-Ablaufzeit (DB-Check ≤ 25 h).
- Lesezugriffe filtern auf `expiresAt > now()`. Ein Löschjob läuft alle 30 s serverseitig, unabhängig von geöffneten Browsern.
- Koordinaten stehen nie in Ereignissen, Audit, Exporten oder Logs. Das ist durch die zod-Schemas erzwungen und durch Integrations- und E2E-Tests geprüft.

### ADR-08 – Kanäle E-Mail/SMS/WhatsApp vorerst nicht produktiv
- Implementiert ist der fehlertolerante Parser (`messageParser.ts`) mit Tests.
- Die produktive Anbindung braucht Anbieterverträge (AVV), Zugangsdaten und eine Rechtsprüfung → siehe KANAELE.md. Es wird keine funktionierende Integration vorgetäuscht.

### ADR-09 – Härtung der bestehenden Anmeldung (ohne Funktionsänderung)
- **Sitzungsversion:** Deaktivierung, Entzug einer Modulberechtigung oder ein neues Passwort beenden alle Sitzungen.
- **CSRF-Schutz:** Origin-Prüfung für zustandsändernde Cookie-API-Aufrufe.
- Bestehende Sitzungen bleiben gültig, für die Routenkalkulation ändert sich nichts.
- 2FA für MOC-Konten ist **Voraussetzung vor Echtdaten** (offener Punkt S-01).

## 3. Entwicklungsreihenfolge (gewählt)

1. Fachkern (Status, Ereignisse, Reducer, Abschlussregeln, Warnungen, Zeitzonen, Parser) mit Unit-Tests – höchstes fachliches Risiko, unabhängig testbar ✅
2. Datenmodell und Migration (append-only, temporäre Standorte) ✅
3. Server: Ereignisannahme, Zugänge ohne Registrierung, Standortdienste, Löschjob, SSE, Export ✅ (Integrationstests gegen PostgreSQL)
4. Partner-App (mobil, Offline-Outbox) ✅
5. MOC: Live-Dashboard, Detail, Meldungen, Historie, Zugänge, Einstellungen ✅ (Browser-E2E)
6. **Nächstes Inkrement:** 2FA für MOC, Web-Push für Standortanfragen bei geschlossener App, Service Worker für den Offline-Start der Partner-App, Kanal-Eingang (E-Mail zuerst), Reporting-Kennzahlen, Aufbewahrungsfrist-Automatik

## 4. Offene Integrationsentscheidungen

| ID | Frage | Vorschlag |
|---|---|---|
| E-01 | Link „Andere Arbeitsbereiche“ auf der Doku-Loginseite | Ein reiner Link auf die Doku-Loginseite (einzige erlaubte Änderung) – nur nach Freigabe umsetzen |
| E-02 | Single Sign-On Doku ↔ MOC-Plattform | OIDC: Doku-Server als Identity Provider oder ein gemeinsamer IdP (z. B. Keycloak/Authentik, self-hosted). Erfordert Änderung am Doku-Server → gesonderte Freigabe |
| E-03 | Fall-ID-Validierung gegen die Doku | Lesende Schnittstelle der Doku „Fall-ID existiert?“ (ohne Patientendaten). Bis dahin Prüfung nur auf Format; das MOC bestätigt die Zuordnung |
| E-04 | Betrieb (Render vs. Hetzner/Docker) | Das Modul braucht dauerhaft laufende Prozesse (SSE, Löschjob) → Container-Betrieb wie heute (docker-compose). Bei Render: „Web Service“ (nicht Serverless) mit dauerhaftem Prozess |
