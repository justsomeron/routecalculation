# PROGRESS – DRK Medical Operations

## Inkrement 1 – 2026-11-28: Modul Bodentransport (Grundgerüst, vollständig lauffähig)

**Status: Entwicklungs-/Teststand, nicht für Echtdaten.** Dokumentation: [docs/bodentransport/](docs/bodentransport/README.md)

### Ergebnis
- **Analyse & Konzept:** Patientendoku (TypeScript/Fastify/React/PostgreSQL, nicht Python) und Routenkalkulation analysiert. Das Modul gehört zur MOC-Plattform in diesem Repository. Die Patientendoku ist **unverändert**.
- **Fachkern** (`src/lib/gt/domain`): Ereignismodell, Status 3/4/7/8/1/2 ohne numerische Interpretation, Phasen, Wegpunkte, Unterbrechungen/Übernachtungen, ETA mit Zielbezug, Notfall/Zieländerung, Abschlussregeln (Patient, Crew-Transfer, Abbruch, Storno), Korrekturen, Warnungen, Zeitzonen/DST, Parser für Textmeldungen.
- **Datenbank:** neue `gt_*`-Tabellen, append-only-Trigger, temporäre Standorte mit Pflicht-Ablauf. Bestehende Tabellen nur ergänzt.
- **Transportpartner ohne Registrierung:** Organisations- und Auftrags-Links, gerätebezogener Token je Transport. Mobile App mit großem „nächster Status“-Knopf, Ereigniszeit- und ETA-Wahl mit getrennten Pfeiltasten, Unterbrechen/Fortsetzen, Notfall-Button, Korrekturen, Offline-Outbox mit Serverbestätigung, freiwilliger Live-Standort, einmalige Standortanfrage.
- **MOC:** „Bodentransporte Live“ mit SSE-Echtzeit, Gruppen/Filtern, Karte (Live/verzögert/einmalig unterscheidbar), Leitstellenmodus, Popups (60 s, konfigurierbar) mit ausdrücklicher Kenntnisnahme, Notfallalarm bis Kenntnisnahme, Töne mit Autoplay-Statusanzeige, Detailansicht, Auftrag vorbereiten, Benachrichtigungscenter, Historie mit Export, Zugangsverwaltung, Admin-Einstellungen (Standortfunktionen komplett abschaltbar).
- **Plattform:** gemeinsamer Einstieg mit Arbeitsbereichswahl, Wechsel ohne erneute Anmeldung, Modulberechtigung in der Benutzerverwaltung, Sitzungswiderruf, CSRF-Origin-Prüfung.

### Nachweise
| Prüfung | Ergebnis |
|---|---|
| `npm test` (Unit + 12 Integrationstests gegen PostgreSQL 16) | ✅ 58/58 |
| Browser-E2E `scripts/e2e-gt.mjs` (MOC-Desktop + iPhone-Emulation) | ✅ 12/12, keine JS-Fehler; Screenshots in `test-evidence/gt/` |
| `npm run build`, `tsc --noEmit` | ✅ |
| ESLint | keine neuen Meldungen (7 bestehende im Bestandscode) |
| CSRF fremder Origin | ✅ 403 |

### Gefunden und behoben
- Notfall-Ergänzungen des MOC (z. B. „erledigt“) lösten erneut Notfallalarm aus.
- Beim ersten Laden des Dashboards erschienen bereits vorhandene ungelesene Mitteilungen als Popup-Flut.

### Voraussetzungen vor Echtdaten (blockierend)
1. **S-01** 2FA (TOTP) für MOC- und Admin-Konten
2. **S-09** Sicherheitsupdates bestehender Abhängigkeiten (`next` kritisch, `prisma`, `nodemailer`, `xlsx`) mit Regressionstest der Routenkalkulation
3. **F-01…F-08** Datenschutzfreigaben (DSFA, Rechtsgrundlage Standort, Mitbestimmung, Verträge mit Transportpartnern, Aufbewahrungsfristen, Kachelserver)

### Nächster Schritt (Inkrement 2)
2FA für MOC · Web-Push für Standortanfragen bei geschlossener App · Service Worker für Offline-Start der Partner-App · E-Mail-Kanal mit Zugangscode · Pflege der Organisationshierarchie in der Admin-Oberfläche · Bereinigung abgelaufener Token · Reporting-Kennzahlen · Tests auf echten iOS-/Android-Geräten
