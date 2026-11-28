# Anforderungsmatrix – DRK Bodentransport

Status: **Geplant** · **In Entwicklung** · **Implementiert** · **Getestet** (automatisiert) · **Abgenommen** · **Blockiert** · **Ext. Zugangsdaten** (abhängig von externen Zugangsdaten) · **Freigabe** (abhängig von rechtlicher/organisatorischer Freigabe)

Hinweis: Keine Anforderung ist „Abgenommen“ – dafür fehlen manuelle Prüfung auf echten Geräten und Freigaben (TESTPLAN §3).

| § | Anforderung | Status | Umsetzung / Anmerkung |
|---|---|---|---|
| 2 | Bestandsanalyse, eigenständiges Konzept | Implementiert | ANALYSE_UND_KONZEPT.md (Doku ist TypeScript, nicht Python) |
| 2 | Patientendoku unverändert | Getestet | Kein Commit im Doku-Repository |
| 3 | Gemeinsamer Einstieg mit Arbeitsbereichswahl | Getestet | `/login`, `/arbeitsbereich` |
| 3 | Wechsel ohne erneute Anmeldung | Implementiert | Navigation; Patientendoku separat bis SSO (E-02) |
| 3 | Auswahl ≠ Berechtigung, serverseitige Prüfung | Getestet | `requireMoc` je Request |
| 3 | Login-Verknüpfung Doku-Seite | Geplant | E-01, nur mit Freigabe |
| 3 | Single Sign-On Doku ↔ Plattform | Geplant / Freigabe | E-02 erfordert Doku-Änderung |
| 4 | Anmeldung, Status, Ereigniszeiten, ETA, Mitteilungen | Getestet | |
| 4 | Zwischenstopps, Mehrtägigkeit, Übernachtung | Getestet | Unit |
| 5 | Transportpartner nur eigene Transporte | Getestet | Crew-Token je Transport |
| 5 | Organisationen inkl. Hierarchie (KV/OV) | Implementiert | `Organization.parentId`; Pflege der Zuordnung in Admin-UI: Geplant |
| 5 | Organisationstypen (Hilfsorganisationen, privat, KTW …) | Implementiert (eingeschränkt) | bestehender Typ „Extern“ deckt sie ab; feinere Typen: Geplant |
| 5 | Fahrzeuge je Organisation, Vorbelegung | Implementiert | `gt_vehicle`, Übernahme Telefon/Funkrufname |
| 5 | MOC: Übersicht, Details, Korrekturen, vorbereiten | Getestet | |
| 5 | Administration: Benutzer, Berechtigung, Warnschwellen, Datenschutz | Implementiert | Modulberechtigung, Einstellungsseite |
| 6 | Mehrere Aufträge je Fall-ID, eindeutige Referenz | Getestet | `BT-JJJJ-NNNNNN` |
| 6 | Abschluss schließt Fall nicht | Implementiert | kein Fallobjekt verändert |
| 6 | Anmeldung ohne Patientenakte, keine Akten durch Partner | Implementiert | keine Verbindung zur Doku |
| 6 | Fall-ID gegen Doku prüfen | Geplant | E-03 |
| 7 | Statussystem 3/4/7/8/1/2 ohne numerische Interpretation | Getestet | |
| 7 | Abweichungen, Wiederholungen, Korrekturen | Getestet | |
| 8 | Konstellationen A–D und weitere | Getestet (Kern) | Ereignismodell statt Varianten |
| 8 | Fahrzeugwechsel | Implementiert | über „Angaben ändern“ (Fahrzeug) mit Historie |
| 9 | Operative Phase ergänzend, unbekannt ≠ Tatsache | Getestet | |
| 10 | Wegpunkte optional, MOC + Partner | Getestet | |
| 11 | Unterbrechen/Fortsetzen, Gruppierung, Warnlogik | Getestet | |
| 12 | Initiale Registrierung inkl. Pflicht-/Optionalfelder | Getestet | |
| 12 | Live-Standort standardmäßig aus | Getestet | |
| 13 | Folgemeldungen mit wenigen Interaktionen, Hervorhebung | Getestet | großer Knopf „Nächster regulärer Status“ |
| 14 | Ereigniszeit anpassen, Melde-/Empfangs-/Korrekturzeit | Getestet | |
| 14 | Zeitzonen, Sommerzeit, Mitternacht | Getestet | |
| 15 | ETA-Uhrzeitwahl mit separaten Pfeiltasten, ohne ±-Buttons | Getestet | |
| 15 | ETA-Zielbezug, Historie, Abweichung, Überschreitung | Getestet | |
| 15 | Automatische ETA-Berechnung | Geplant | perspektivisch über vorhandenes Routing (ORS) nur aus Wegpunkten, nicht aus Standortverlauf |
| 16 | Mitteilungen dauerhaft, Kenntnisnahme, Korrektur | Getestet | |
| 17 | Notfall-Button, Dialog, unbekanntes Ziel | Getestet | |
| 17 | Alarm bis Kenntnisnahme, Kenntnisnahme ≠ erledigt | Getestet | |
| 17 | Separater Notfallton | Implementiert | WebAudio; Ton manuell prüfen |
| 18 | Status 8 Abschlussmeldung Pflicht | Getestet | |
| 19 | Status 1 kein Abschluss | Getestet | |
| 20 | Status 2 + km, Plausibilität, unvollständiger Abschluss | Getestet | |
| 21 | Freiwillige Live-Standortfreigabe inkl. Transparenz | Getestet / **Freigabe** | F-03 |
| 21 | Automatische Beendigung (Widerruf, Ablauf, 2, Storno, Ruhezeit) | Getestet | Berechtigungsentzug: Link-Widerruf inkl. Geräte |
| 21 | Hintergrundbetrieb, gesperrtes Gerät | Implementiert (Grenzen dokumentiert) | Web-Plattform: nur bei geöffneter Seite zuverlässig |
| 22 | Einmalige Standortanfrage inkl. Statusverwaltung | Getestet / **Freigabe** | F-06 |
| 22 | Benachrichtigung bei geschlossener App | Geplant | Web-Push (VAPID), iOS nur als installierte Web-App ab 16.4 |
| 23 | Live-Dashboard, Echtzeit, Reconnect, veraltet-Anzeige | Getestet | |
| 23 | Gruppierung, Filter, Warnungen, Detail, interne Vermerke | Getestet | |
| 24 | Karte: Live/verzögert/einmalig unterscheidbar, Vollbild | Implementiert | Kacheln in Sandbox nicht erreichbar → visuell auf Zielsystem prüfen |
| 25 | Popups 60 s konfigurierbar, Stapel, Aktionen | Getestet | |
| 25 | Ton an/aus, Lautstärke, Testton, Autoplay-Status, Mehrfach-Tab | Implementiert | manuell prüfen |
| 25 | Benachrichtigungscenter | Implementiert | |
| 26 | E-Mail/SMS/WhatsApp | Geplant / **Ext. Zugangsdaten** / **Freigabe** | Parser getestet; KANAELE.md |
| 27 | Korrekturen mit alt/neu, Begründung | Getestet | |
| 28 | Historie, Suche, Filter, Sortierung, Export | Implementiert | CSV/JSON, auditiert |
| 29 | Reporting/QM | Geplant | Datenbasis vorhanden (Ereignisse mit Ereigniszeit) |
| 30 | Datenschutzkonzept, Löschkonzept | Implementiert (Entwurf) / **Freigabe** | F-01 … F-08 |
| 31 | Sicherheit (Mandantentrennung, Manipulation, Audit, CSRF, Rate-Limit) | Getestet | |
| 31 | 2FA für MOC | Geplant – **Pflicht vor Echtdaten** | S-01 |
| 31 | Bekannte Schwachstellen bestehender Abhängigkeiten | **Blockiert** (Update nötig) | S-09: `next`, `prisma`, `nodemailer`, `xlsx` |
| 32 | Mobile-optimierte Partner-UI, große Tippflächen | Getestet (Emulation) | echte Geräte offen |
| 32 | Barrierefreiheit (Status nicht nur Farbe) | Implementiert | Nummer + Text + Form; Screenreader-Test offen |
| 33 | Offline-Outbox, Zustände, keine Dubletten | Getestet | |
| 33 | Offline-Start der Partner-App (Service Worker) | Geplant | |
| 34 | Test- und Abnahmeplan | Implementiert | TESTPLAN.md |
| 36 | Projektdokumentation | Implementiert | dieses Verzeichnis + PROGRESS.md |
