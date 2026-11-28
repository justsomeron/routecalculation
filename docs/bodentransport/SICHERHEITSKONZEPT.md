# Sicherheitskonzept – DRK Bodentransport

Orientierung: OWASP Top 10 (2021/2025-Entwurf), OWASP ASVS 4.0.3 Level 2, BSI IT-Grundschutz (Bausteine APP.3.1 Webanwendungen, CON.10). **Kein Penetrationstest durchgeführt** (offen S-05).

## 1. Schutzbedarf

Hoch (Vertraulichkeit, Integrität), hoch bei Verfügbarkeit für Notfallmeldungen, wobei das Telefon der primäre Notfallweg bleibt.

## 2. Bedrohungen und Maßnahmen

| Bedrohung | Maßnahme (implementiert) | Nachweis |
|---|---|---|
| Fremde Transporte über bekannte Fall-ID ändern | Crew-Token gilt für genau einen Transport, Fall-ID ist kein Schlüssel. Vorbereitete Aufträge werden nur der eigenen Organisation angeboten | Integrationstests „Fall-ID allein berechtigt nicht“ und Token für fremden Transport → 401 |
| Organisationsübergreifender Zugriff | Org-Link ist auf die Organisation gebunden, Join nur innerhalb dieser Organisation | Integrationstest |
| Erraten/Brute-Force von Tokens | 32 Byte (Crew) bzw. 24 Byte (Links) Zufall, Base64url. Nur SHA-256 gespeichert. Rate-Limits für Link-Einlösung (30/10 min/IP) und Fehlversuche (30/10 min/IP) | Code `access.ts`, `links.ts` |
| Token-Leck über Logs/Referer | Geheimnis im URL-Fragment, `history.replaceState` nach Einlösung; Bearer-Header statt Cookie | Code |
| CSRF gegen MOC | Origin-Prüfung im Proxy für zustandsändernde Cookie-Requests; Crew-API ohne Cookies | Code `proxy.ts` |
| Manipulierte/doppelte Meldungen | zod-Validierung (Gerät und Server identisch), Absenderrechte je Ereignistyp, Zukunfts- und Altersgrenzen, idempotente Ereignis-ID mit Inhalts-Hash (gleiche ID mit anderem Inhalt → abgelehnt), Zeilensperre je Transport | Unit- und Integrationstests |
| Nachträgliche Verfälschung | `gt_event`, `gt_ack`, `gt_audit` append-only per DB-Trigger; Korrekturen nur als neue Ereignisse | Integrationstest (UPDATE/DELETE schlägt fehl) |
| Rechteausweitung im MOC | Modulberechtigung `GROUND_TRANSPORT_MOC` bei **jedem** Request frisch aus der DB, SSE prüft minütlich nach; Entzug erhöht `sessionVersion` → alle Sitzungen ungültig | Code; E2E 401 ohne Login |
| Sitzungsdiebstahl | HttpOnly-Cookie, Secure in Produktion, Widerruf über `sessionVersion` (Deaktivierung, Passwortwechsel) | Code |
| XSS | React-Escaping; Kartentooltips escaped (`esc`); keine Benutzer-HTML-Ausgabe | Code-Review |
| Formel-Injektion in Exporten | CSV-Präfix `'` für `= + - @` | Code `csv.ts` |
| Informationsabfluss über Fehler | generische Fehlermeldungen, Log nur Fehlertyp/-code ohne Meldungstext | Code `core.ts` |
| Standortdaten-Missbrauch | siehe DATENSCHUTZKONZEPT §2/§3 | Integrations- und E2E-Tests |
| Fehlalarm/verlorene Notfälle | Notfall erst nach Serverbestätigung als „eingegangen“, sonst Telefonhinweis; Alarm bleibt bis Kenntnisnahme; Vollabgleich nach Reconnect | E2E |
| DoS/automatisierter Missbrauch | Rate-Limits (Crew 600/min/IP, Live-Positionen 12/min/Gerät), max. 50 Ereignisse je Request, Textlängen begrenzt | Code |

## 3. Restrisiken und offene Punkte

| ID | Risiko | Plan |
|---|---|---|
| S-01 | **Keine 2FA in der MOC-Plattform** (die Doku hat TOTP) | TOTP für alle Konten mit `GROUND_TRANSPORT_MOC` und Admin – **Pflicht vor Echtdaten**, nächstes Inkrement |
| S-02 | Weitergegebener Org-Link erlaubt Selbstanmeldungen im Namen der Organisation | Befristung, Widerruf, Nutzungszähler, Kennzeichnung „Selbstanmeldung – prüfen“, MOC-Bestätigung. Optional später: Organisations-PIN zusätzlich zum Link |
| S-03 | Crew-Token liegt unverschlüsselt im `localStorage` des Partnergeräts | Kurze Laufzeit, Bindung an einen Transport, Widerruf („Gerät abmelden“, Link-Widerruf inkl. Geräte). Geräte-PIN/Bildschirmsperre organisatorisch fordern |
| S-04 | Rate-Limit und SSE-Bus prozessintern | bei mehreren Instanzen Redis bzw. PostgreSQL-basiert ersetzen |
| S-05 | Kein Pentest, keine SAST/DAST-Pipeline im Repo | CI mit `npm audit`, ESLint, Tests; externer Pentest vor Go-live |
| S-06 | Bestehende JWT-Rolle der Routenkalkulation stammt aus dem Token (Proxy) | Admin-Routen zusätzlich serverseitig prüfen (Bestandscode, nicht Teil dieses Moduls) |
| S-07 | Security-Header (CSP, HSTS) | über Caddy/`next.config` ergänzen; HSTS liefert Caddy automatisch bei HTTPS |
| S-08 | Bereinigung abgelaufener Token-Zeilen | Job ergänzen |

## 4. Abhängigkeiten

Es gibt **keine neuen Laufzeit-Abhängigkeiten**: Das Modul nutzt nur bereits vorhandene Pakete (Next.js, Prisma, zod, Leaflet/react-leaflet) und Node-Standardbibliotheken (crypto) sowie die Browser-APIs WebAudio, EventSource, Geolocation und Web Locks. Neu als Entwicklungsabhängigkeit: `vitest`. `npm audit` vor jedem Release.
