# Technik, Schnittstellen, Betrieb und Kosten

## 1. Modulstruktur

```
src/lib/gt/domain/        Fachkern (rein): catalog, events (zod), reducer, warnings, time, locationPolicy, messageParser
src/lib/gt/server/        core (Tokens, Bus, Settings, Audit, Rate-Limit), access (MOC/Crew), service (Ereignisannahme,
                          Projektion), links (Zugänge ohne Registrierung), location (Standort, Löschjob), projection (DTOs)
src/lib/gt/client/        crewStore (Gerätespeicher, Outbox), live (SSE), sound (WebAudio)
src/app/t/…               Transportpartner-App (ohne Konto)
src/app/(app)/bodentransporte/…   MOC: Live, Detail, neu, Meldungen, Historie, Zugänge
src/app/api/gt/…          API; src/app/api/admin/gt-settings
src/instrumentation.ts    Löschjob (30 s)
prisma/migrations/20261128120030_ground_transport
```

## 2. Datenmodell (neu, Präfix `gt_`)

| Tabelle | Zweck | Besonderheiten |
|---|---|---|
| `gt_transport` | Auftrag + Projektion (`state` JSON) | Referenz aus Sequenz `gt_transport_ref_seq` |
| `gt_event` | Ereignisprotokoll | **append-only** (Trigger), `seq` für Reihenfolge, `payloadHash` für Idempotenz |
| `gt_ack` | Kenntnisnahmen (Person, Zeit) | append-only |
| `gt_access_link` | Organisations- und Auftrags-Links | nur Token-Hash |
| `gt_crew_credential` | Gerätezugang je Transport | nur Token-Hash, Ablauf |
| `gt_location` | temporäre Positionen | max. 1 je Transport und Art, `expiresAt` Pflicht (Check ≤ 25 h) |
| `gt_live_consent` | Live-Freigaben (Beginn/Ende/Grund) | ohne Koordinaten |
| `gt_location_request` | Einmalanfragen mit Status | ohne Koordinaten (nur Genauigkeit) |
| `gt_settings` | Einstellungen (eine Zeile) | |
| `gt_audit` | Sicherheits-/Datenschutzprotokoll | append-only |
| `gt_vehicle` | Fahrzeuge je Organisation | |

Bestehende Tabellen: `User.modulePermissions`, `User.sessionVersion`, `Organization.parentId` (nur ergänzt, nichts entfernt).

## 3. API (Auszug)

**Transportpartner (Bearer-Token, ohne Cookie):**
`POST /api/gt/crew/link` (Link prüfen) · `POST /api/gt/crew/register` (Selbstanmeldung; Antwort `created` | `choose` | `joined`) · `POST /api/gt/crew/join` · `GET /api/gt/crew/transports/:id` · `POST …/events` (`{events:[{id,type,occurredAt,occurredTz,submittedAt,payload}]}` → je Ereignis `accepted|duplicate|rejected`) · `POST …/live` (`start` mit `consentAcknowledged`, `stop`, `fix`) · `POST …/location-requests/:rid` (`seen|accept|decline|fulfill|fail|end`) · `POST …/leave`

**MOC (Session-Cookie + Modulberechtigung):**
`GET/POST /api/gt/transports` (`scope=active|history`, Filter) · `GET /api/gt/transports/:id` · `POST …/events` · `POST …/links` · `POST …/location-requests` · `DELETE …/location-requests/:rid` · `GET …/export?format=csv|json` · `POST /api/gt/ack` · `GET /api/gt/notifications?filter=unread|all` · `GET /api/gt/stream` (SSE: `hello`, `heartbeat`, `transport`, `ack`, `message`, `emergency`, `revoked`) · `GET /api/gt/organizations` · `POST /api/gt/access-links` · `DELETE /api/gt/access-links/:id?devices=1` · `GET /api/gt/history/export`

**Admin:** `GET/PUT /api/admin/gt-settings`; `PATCH /api/admin/users/:id` mit `modulePermissions`.

Ereignistypen und Payloads: `src/lib/gt/domain/events.ts` (maßgeblich).

## 4. Konfiguration (`.env`)

| Variable | Bedeutung |
|---|---|
| `PATIENTENDOKU_URL` | Adresse der Patientendoku-Anmeldung (Einstieg/Navigation) |
| `GT_MOC_PHONE` | MOC-Telefonnummer für „MOC anrufen“ in der Partner-App |
| `GT_MAP_TILE_URL`, `GT_MAP_ATTRIBUTION` | Kachelserver (Standard OSM) |
| `GT_DISABLE_JOBS=1` | Löschjob deaktivieren (nur Tests!) |

## 5. Betrieb

- **Dauerhaft laufender Node-Prozess nötig** (SSE, Löschjob). Mit dem vorhandenen docker-compose-Betrieb ist das erfüllt; die Migration läuft automatisch über den `migrate`-Dienst.
- Eine Instanz (prozessinterner Bus). Skalierung: siehe ADR-05.
- Reverse Proxy: SSE nicht puffern (Caddy puffert Streams nicht; Header `X-Accel-Buffering: no` gesetzt).
- Backup: `gt_location` vom Backup ausschließen (DATENSCHUTZKONZEPT §3).
- **Schritt nach dem Deployment:** Unter *Administration → Benutzer* MOC-Konten die Spalte „Bodentransport MOC“ freischalten und unter *Bodentransporte → Zugänge* Organisations-Links erzeugen.

## 6. Kosten und externe Abhängigkeiten

| Posten | Kosten | Anmerkung |
|---|---|---|
| Hosting | 0 € zusätzlich | läuft im bestehenden Container/Server |
| Karte (Leaflet + OSM-Kacheln) | 0 € | OSMF-Nutzungsrichtlinie; Empfehlung eigener Kachelserver (Speicher ~1–100 GB je nach Region, 0 € Lizenz) |
| Geolocation, WebAudio, SSE | 0 € | Browser-Standard |
| Web-Push (geplant) | 0 € | Push-Dienste der Browserhersteller |
| E-Mail-Kanal (geplant) | 0 € | vorhandener Mailserver |
| SMS (optional) | Rufnummer + ca. 5–10 ct/SMS | AVV erforderlich |
| WhatsApp Business | Gebühren je Konversation | nicht empfohlen |

## 7. Bekannte technische Einschränkungen

- **Standort im Web:** zuverlässig nur bei geöffneter Seite und aktivem Bildschirm. iOS/Safari stoppt die Ortung bei Sperre oder im Hintergrund, Android/Chrome drosselt. Die App zeigt die letzte erfolgreiche Übertragung an und täuscht keine Live-Ortung vor. Dauerhafte Hintergrundortung bräuchte eine native App (Capacitor), wie sie die Doku-Architektur ohnehin vorsieht. Datenschutzrechtlich ist das zusätzlich zu bewerten.
- **Ton:** Browser erlauben Ton erst nach einer Benutzerinteraktion. Der Zustand „Ton blockiert – klicken“ ist sichtbar.
- **Offline-Start** der Partner-App (ohne Netz geöffnet) braucht einen Service Worker – noch offen. Eine bereits geöffnete App arbeitet offline weiter (Outbox, zwischengespeicherter Stand).
- **Lint:** 7 bestehende Meldungen im Bestandscode der Routenkalkulation (nicht verändert).
- **Abhängigkeiten (S-09):** `npm audit --omit=dev` meldet Schwachstellen in bestehenden Paketen (`next` kritisch, `prisma`/`nodemailer`/`zod`/`sharp` hoch, `xlsx` ohne Fix). Ein kontrolliertes Update mit Regressionstest der Routenkalkulation ist **vor Echtdaten erforderlich**. `xlsx` (Excel-Import der Transporteure) sollte durch eine gepflegte Alternative ersetzt werden.
