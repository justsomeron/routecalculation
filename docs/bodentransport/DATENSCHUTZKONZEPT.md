# Datenschutzkonzept und Löschkonzept – DRK Bodentransport

> **Status: technisch vorbereitet, rechtlich NICHT freigegeben.** Diese Unterlage ist eine technische Grundlage für die Prüfung durch Datenschutzbeauftragte, Rechtsabteilung und gegebenenfalls Mitarbeitervertretungen. Sie bescheinigt keine Rechtskonformität. **Vor einer Nutzung mit echten personenbezogenen Daten müssen die Freigaben in §9 vorliegen.**

## 1. Verarbeitungen und Datenkategorien

| Verarbeitung | Daten | Betroffene | Bezug |
|---|---|---|---|
| Transportdokumentation | Fall-ID, Referenz, Organisation, Fahrzeug, Telefon der Besatzung, Status- und Ereigniszeiten, Ziele, Wegpunkte, km | Besatzungen (Beschäftigte), Patient mittelbar über Fall-ID | Fall-ID und Transportzeiten können einen Gesundheitsbezug haben (Art. 9 DSGVO), auch ohne Namen |
| Mitteilungen, Abschluss- und Notfallmeldungen | Freitexte | Patient (möglicher Gesundheitsbezug), Besatzung | Art. 9 möglich |
| Live-Standort (freiwillig) | aktuelle Gerätekoordinate + Genauigkeit | Besatzungsmitglied | Beschäftigtendatenschutz, Standortdaten |
| Einmalige Standortanfrage | Gerätekoordinate + Genauigkeit, Anfrage- und Antwortstatus | Besatzungsmitglied | wie oben |
| MOC-Benutzer | Name, E-Mail, Rolle, Kenntnisnahmen, Audit | MOC-Beschäftigte | Beschäftigtendaten |

**Nicht verarbeitet:** Patientennamen, Diagnosen und Stammdaten. Die Patientendoku bleibt getrennt, und es gibt keinen Zugriff auf sie.

## 2. Datenschutz durch Technikgestaltung (umgesetzt)

- **Datenminimierung:** Keine Patientendaten. Freitexte sind auf organisatorisch Notwendiges ausgerichtet (Hinweise in der Oberfläche). Für Organisationen gibt es keine Konten mit Personenbezug.
- **Zweckbindung Standort:** ausschließlich operative Transportkoordination. Es gibt keine Auswertung, keinen Export und keine Historie der Koordinaten. Standortdaten stehen bewusst nicht im Reporting. In der App wird dies erklärt.
- **Freiwilligkeit (Voreinstellung aus):** Die Live-Freigabe ist standardmäßig aus und gilt je Transport erneut. Sie ist jederzeit beendbar und keine Nutzungsvoraussetzung. Das MOC **kann sie technisch nicht aktivieren** (Endpunkt nur mit Crew-Token und ausdrücklicher Bestätigung).
- **Einmalige Anfrage:** Das Absenden liefert dem MOC keine Daten. Die Standortbestimmung erfolgt erst nach Klick auf „Einmalig Standort teilen“ mit frischer Messung (`maximumAge: 0`). Eine frühere Browserberechtigung ersetzt die Zustimmung nicht.
- **Schutz vor Dauerortung:** Höchstens eine offene Anfrage, Mindestabstand (Standard 5 min), Höchstzahl je Zeitfenster (Standard 3 je 120 min). Unbeantwortete Anfragen verfallen (Standard 10 min) und können danach nicht mehr beantwortet werden.
- **Keine Erhebung in Ruhezeiten:** Bei Übernachtung oder Ruhezeit beendet der Server Freigaben, löscht Positionen und storniert Anfragen.
- **Keine Bewegungsprofile:** je Transport höchstens eine aktuelle LIVE- und eine ONCE-Position (Unique-Index). Positionen älter als 2 min (live) werden nicht angenommen; es gibt keine Nachübertragung aus Offline-Phasen. Koordinaten werden auf ~1 m gerundet.
- **Transparenz für Besatzungen:** Hinweistext zu Zweck, Umfang, Empfängern, Dauer, Löschung und technischen Grenzen vor der Freigabe. Die laufende Übermittlung ist dauerhaft sichtbar, mit letzter Übertragung, Funktionszustand und Beenden-Knopf.
- **Gerätespeicher:** auf dem Partnergerät nur der Zugang je Transport und noch nicht übertragene Meldungen. Bestätigte Meldungen werden nach 2 min entfernt. Keine Standortdaten.
- **Interne MOC-Vermerke** sind für Transportpartner serverseitig ausgefiltert (`crewView`).

## 3. Löschkonzept

| Daten | Speicherort | Löschung / Ende des Zugriffs | Technischer Mechanismus | Status |
|---|---|---|---|---|
| Einmaliger Standort | `gt_location` (kind ONCE) | Standard 15 min nach Übermittlung (konfigurierbar bis max. 60). Sofort bei vorzeitigem Beenden, Stornierung, Fahrtende, Ruhezeit oder Deaktivierung | `expiresAt` + Lesefilter `expiresAt > now()` + Löschjob alle 30 s (`purgeExpired`, serverseitig, unabhängig von Clients) | implementiert, getestet |
| Live-Standort | `gt_location` (kind LIVE) | Ohne Aktualisierung nach 10 min, bei Widerruf, Ablauf der Freigabe (max. 12 h, Obergrenze 24 h), Status 2, Abbruch, Stornierung, Ruhezeit oder Deaktivierung | wie oben + sofortiges `DELETE` in der Transaktion | implementiert, getestet |
| Koordinaten in Ereignissen, Audit, Export | – | nicht vorhanden | zod-Schemas lassen keine Koordinatenfelder zu; Test prüft Ereignisse, Projektion und Export | implementiert, getestet |
| Crew-Zugangstoken | `gt_crew_credential` (nur Hash) | ungültig 14 Tage nach Ausstellung bzw. 72 h nach Abschluss; Widerruf | Ablaufzeit; Zeilenbereinigung im nächsten Inkrement | Bereinigung **offen** |
| Zugangslinks | `gt_access_link` (nur Hash) | Ablauf (Standard 180 Tage Org-Link, 14 Tage Auftrags-Link), Widerruf | Ablaufzeit | implementiert |
| Transportdokumentation inkl. Mitteilungen | `gt_event`, `gt_transport` | **Aufbewahrungsfrist durch Verantwortlichen festzulegen** | append-only; Löschung nach Frist über freigegebene Wartungsfunktion | **offen (R-01)** |
| Audit | `gt_audit` | Frist festzulegen | append-only | **offen (R-02)** |
| Sicherungskopien | Backup | enthalten ggf. kurzlebige Standortzeilen | Empfehlung: `gt_location` vom Backup ausschließen (`pg_dump --exclude-table-data=gt_location`) oder Backup-Aufbewahrung ≤ Standortfrist + Backupzyklus dokumentieren | **organisatorisch offen (R-03)** |
| Logs | App/Proxy | keine Koordinaten im Log (Fehler werden ohne Meldungstexte protokolliert); Tokens nur im URL-Fragment | Code-Vorgabe | implementiert; Proxy-Log-Aufbewahrung festlegen |

## 4. Rechtsgrundlagen (zu prüfen, nicht abschließend)

- Transportdokumentation: Vertragserfüllung bzw. -anbahnung mit Auftraggeber und Transportpartner (Art. 6 Abs. 1 lit. b/f), bei Gesundheitsbezug Art. 9 Abs. 2 lit. h i. V. m. § 22 BDSG und gegebenenfalls landesrechtlichen Regelungen.
- Standortdaten der Besatzung: **Einwilligung ist im Beschäftigungsverhältnis nur eingeschränkt tragfähig** (§ 26 BDSG bzw. Nachfolgeregelung, Freiwilligkeit; Beschäftigte externer Organisationen). Die technische Freiwilligkeit genügt allein nicht. Zu prüfen sind berechtigtes Interesse (Art. 6 Abs. 1 lit. f) mit Interessenabwägung, Vereinbarung mit den Transportpartnern und Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG bzw. Personalvertretungsrecht) bei jedem Arbeitgeber.
- Auftragsverarbeitung bzw. gemeinsame Verantwortlichkeit zwischen DRK-Stelle und externen Transportpartnern regeln (Art. 26/28).

## 5. Datenschutz-Folgenabschätzung

Eine DSFA (Art. 35) ist voraussichtlich erforderlich: Standortdaten von Beschäftigten, möglicher Gesundheitsbezug, neue Technologie, mehrere Organisationen. Die Vorlage für die Risikoanalyse liefert SICHERHEITSKONZEPT.md. → **Freigabe F-02**.

## 6. Externe Dienste

| Dienst | Was fließt ab | Bewertung | Empfehlung |
|---|---|---|---|
| OSM-Kachelserver (`tile.openstreetmap.org`, OSMF, UK) | IP-Adresse des MOC-Arbeitsplatzes, Kartenausschnitt (zoom/x/y), keine Fahrzeugdaten | Drittland UK mit Angemessenheitsbeschluss. Nutzungsrichtlinie der OSMF beachten (kein Massenabruf) | **Produktiv: eigener Kachelserver** (z. B. Protomaps/PMTiles-Datei auf dem eigenen Server, keine laufenden Kosten) über `GT_MAP_TILE_URL` |
| Partnergeräte: Geolocation | Das Betriebssystem/der Browser bestimmt den Standort (z. B. Google- oder Apple-Ortungsdienste bei WLAN/Mobilfunkortung) | außerhalb des Einflusses der Anwendung | in den Besatzungshinweisen erwähnen |
| Web-Push (geplant) | Push-Dienst des Browserherstellers erhält einen verschlüsselten, inhaltsleeren Weckruf | Payload ohne Personenbezug („Neue Anfrage des MOC“) | vor Einführung prüfen |
| E-Mail/SMS/WhatsApp | siehe KANAELE.md | nicht aktiv | – |

## 7. Betroffenenrechte

Auskunft und Export je Transport (CSV/JSON, ohne Koordinaten) sind vorhanden. Berichtigung läuft über das Korrekturverfahren (Historie bleibt). Löschung nach Fristablauf: **offen (R-01)**.

## 8. Exporte

Nur MOC-Berechtigte, jeder Export wird auditiert (`gt.export.*`). CSV mit Schutz gegen Formel-Injektion. Keine Koordinaten. Der Historien-Export enthält keine Mitteilungstexte.

## 9. Ausstehende Freigaben (Voraussetzung für Echtdaten)

| ID | Freigabe | Zuständig |
|---|---|---|
| F-01 | Verzeichnis der Verarbeitungstätigkeiten ergänzen | Verantwortlicher / DSB |
| F-02 | DSFA durchführen und freigeben | DSB |
| F-03 | Rechtsgrundlage Standortfunktionen und Beteiligung der Mitarbeitervertretungen (eigene + Transportpartner) | Recht / Personal |
| F-04 | Verträge mit Transportpartnern (Art. 26/28) | Recht |
| F-05 | Aufbewahrungsfristen Transportdokumentation und Audit (R-01/R-02) | Verantwortlicher |
| F-06 | Freigegebene Höchstdauer der Sichtbarkeit einmaliger Standorte (Standard 15 min) | DSB |
| F-07 | Kachelserver (eigener oder OSMF) | IT / DSB |
| F-08 | Informationsblatt für Besatzungen (Art. 13), Text in der App liegt als Entwurf vor | DSB |

Bis zu diesen Freigaben können die Standortfunktionen unter *Administration → Bodentransport-Einstellungen* **vollständig deaktiviert** werden. Die Wirkung tritt sofort ein, vorhandene Positionen werden gelöscht.
