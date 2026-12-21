# Betrieb von ProDo 1.5

## Lokaler Teamserver

Auf dem Entwicklungsrechner läuft der Stack unter [127.0.0.1:4781](http://127.0.0.1:4781). Alle folgenden Befehle werden aus dem ProDo-Quellordner ausgeführt. Die Daten bleiben beim Stoppen in benannten Docker-Volumes erhalten.

```powershell
docker compose ps
docker compose stop
docker compose start
```

Für eine neue Installation unter Docker mit Linux-Containern erzeugt `node tools/init-env.mjs` eine neue `.env`, sofern sie fehlt. Sie enthält ein zufälliges Datenbankpasswort und einen separaten Einrichtungscode. Der Code muss mindestens 24 Zeichen lang sein. In `DATABASE_URL` steht das Passwort in einer URL. Nutze dafür zufällige Hex-Zeichen. Die Datei enthält Geheimnisse und gehört weder in die Versionsverwaltung noch in das Windows-Paket.

```powershell
node tools/init-env.mjs
docker compose up -d --build
Invoke-RestMethod -Uri http://127.0.0.1:4781/health
```

Beim ersten Start das Admin-Konto mit dem Einrichtungscode anlegen. Sobald das erste Konto existiert, akzeptiert der Server nur noch Einladungen. Passwort-Hashes verwenden Argon2id. Anmeldeversuche sind pro Benutzername auf zwölf Versuche in fünf Minuten bis zum nächsten Erfolg begrenzt. Sitzungen laufen nach sieben Tagen ab.

## Aktualisierung und API-Zugang

Für den lokalen Linux-Compose-Stack entpacke die Dateien des neuen Serverpakets ins bisherige Verzeichnis und behalte die vorhandene `.env` und den Projektnamen. Führe dort `sh deploy/update.sh` aus. Das Skript prüft die drei Dienste, baut die Images, stoppt die App und sichert PostgreSQL und die Anhänge in `backups/before-update-*.tar.gz`. Es prüft das Archiv und das Inhaltsverzeichnis des Datenbank-Dumps vor dem Wechsel. Bei einem Sicherungsfehler startet die alte App wieder. Nach dem Wechsel prüft es `/health`. Bei einem fehlgeschlagenen Start nach einer Migration ist die Wiederherstellung eine bewusste Betreiberentscheidung.

Auf Mittwald erfolgt die Freigabe getrennt vom GitHub-Release. Vor dem App-Wechsel zuerst den Backup-Dienst mit dem neuen Commit aktualisieren und die frische Erfolgsmeldung im Log prüfen. Dann nur den App-Dienst aktualisieren. Die bestehenden Umgebungsvariablen und Volumes übernehmen. Eine Veröffentlichung ändert keine laufende Installation.

Sichere vor dem Update die Volumes. Behalte das bestehende Compose-Projekt und die Datenbank bei. Für den Anwendungsdienst genügt lokal `docker compose up -d --no-deps --build app`. Aktualisiere die Windows-Clients und lade Browserseiten neu, bevor du neue Workflows im Team anlegst. Vorhandene Boards und Regeln werden beim Lesen berücksichtigt. Die bisherigen einfachen Regeln bleiben wirksam. Die erweiterten Workflows erfordern mindestens Version 1.0. Für Abhängigkeiten mit Board- und Spaltenbedingungen müssen Teamserver und Clients mindestens Version 1.2 verwenden. Ältere Clients prüfen nur den Erledigt-Status. Vorhandene Verknüpfungen behalten diese Bedingung.

Der Standard ist `gpt-6.3-astra`. Ein vorhandenes `PRODO_MODEL` überschreibt ihn. Prüfe bei einem Update die bestehende Konfiguration. Gib für gestreamte Antworten auf `/api/provider` mindestens vier Minuten Zeit und deaktiviere das Puffern im vorgeschalteten Proxy. Ein Abbruch im Client kann bereits angefallene API-Kosten nicht rückgängig machen.

Der Anwendungsdienst prüft im Abstand von etwa 20 Sekunden Zeitpläne und Fälligkeiten nach Berliner Ortszeit. Er führt dazu die beim Build eingebettete Regelverarbeitung aus `ui/engine.js` in einer isolierten QuickJS-Umgebung aus. Die Regeln bestehen aus festen Aktionen. Der Dienst übernimmt den nächsten Ausführungszeitpunkt und alle Änderungen innerhalb einer PostgreSQL-Transaktion. Bei einer zwischenzeitlichen Änderung im Team verschiebt er den Lauf auf die nächste Prüfung. Pro Durchlauf werden bis zu zwölf verpasste Termine je Regel nachgeholt. Bei Fehlern den Workflow-Verlauf und die Serverlogs prüfen.

## API-Schlüssel für Teams

Für **Für Team speichern** braucht nur der Dienst **app** einen eigenen Schlüssel `PRODO_PROVIDER_KEY`. Bei Neuinstallationen erzeugt ihn `node tools/init-env.mjs` automatisch. Erzeuge für bestehende Installationen einmalig mit `openssl rand -base64 32` einen zufälligen Wert und hinterlege ihn als `PRODO_PROVIDER_KEY` in der geschützten Konfiguration. Erstelle den App-Container neu. Behalte den Wert bei Updates bei und sichere ihn getrennt von Datenbank und Dateisicherungen. Ohne ihn können gespeicherte API-Schlüssel nicht mehr gelesen werden. Ohne gültige Konfiguration steht nur die bisherige Sitzungsoption für maximal eine Stunde zur Verfügung.

Die Webversion speichert gemeinsame OpenAI- und Pexafy-Schlüssel in PostgreSQL mit AES-256-GCM, gebunden an Team und Dienst. Die Endpunkte `/api/openai-key` und `/api/pexafy-key` melden den Status, ohne Schlüsselwerte auszugeben. Die Werte werden bei Anfragen auf dem Server entschlüsselt. Sie erscheinen nicht im Teamabgleich. Schließe Anfragetexte von der Protokollierung aus. Außerhalb von localhost ist HTTPS erforderlich.

Team-Admins können die Schlüssel unter **Einstellungen → OpenAI & Bildersuche** einrichten, ersetzen und entfernen. Mitglieder mit Schreibzugriff können die Dienste über den Teamserver nutzen. Gäste und MCP-Clients haben keinen Zugriff. Die Schlüssel bleiben bei Abmeldung, Passwortwechsel und Neustart erhalten. Sitzungsschlüssel älterer Browser haben für die jeweilige Sitzung Vorrang. Ein gespeicherter Teamschlüssel hat Vorrang vor Umgebungsvariablen des Hauptteams. Nach dem Entfernen wird ein dort konfigurierter Zugang wieder aktiv. Frühere Sicherungen können verschlüsselte Kopien enthalten. Zum endgültigen Widerruf deaktiviere den Schlüssel beim jeweiligen Anbieter.

## Mittwald

Für [Container-Hosting bei Mittwald](https://developer.mittwald.de/docs/v2/platform/workloads/containers/) gibt es die [Stack-Konfiguration](../compose.mittwald.yaml). Verwende lokal die separate `compose.yaml`. Die Portzuordnungen der Mittwald-Datei würden auf einem gewöhnlichen Docker-Host auch PostgreSQL nach außen freigeben.

### Images und Updates

Der [Server-Workflow](../.github/workflows/server.yml) testet Teamzugang, Synchronisation, Workflows und Sicherungen in einem isolierten Stack. Er veröffentlicht die geprüften Images für App und Backup mit der vollständigen Commit-ID. Der [Release-Workflow](../.github/workflows/release.yml) versieht dieselben Images nach Veröffentlichung mit der Versionsnummer und prüft die Digests. Für das aktuelle Release setzt er anschließend `latest`, zuerst beim Backup und zuletzt bei der App. GitHub benötigt dafür keinen Mittwald-Schlüssel.

Für automatisierte Deployments verwendet `compose.mittwald.yaml` standardmäßig diese beiden Images. Falls bereits feste Tags in deiner Umgebung stehen, ändere beide Werte.

```dotenv
PRODO_IMAGE=ghcr.io/hubertoink/prodo:latest
PRODO_BACKUP_IMAGE=ghcr.io/hubertoink/prodo-backup:latest
```

Starte den Deploy nach dem erfolgreichen Abschluss des Release-Workflows. Lasse beide Images neu abrufen und die Dienste mit den aktualisierten Images ersetzen. Ein geänderter Tag allein aktualisiert keine laufenden Container. Für eine feste Version ersetze `latest` bei beiden Images durch dieselbe Versionsnummer, etwa `1.8.0`, oder die vollständige Commit-ID.

1. Hinterlege einen Lesezugang für `ghcr.io` in den Registry-Einstellungen des Mittwald-Projekts. Verwende einen eigenen Stack.
2. Erzeuge für die erste Installation mit `node tools/init-env.mjs` eine separate Konfiguration in einer frischen Kopie. Bewahre die Werte außerhalb des Repositories auf. `POSTGRES_PASSWORD` ist ein zufälliges Hex-Passwort. `PRODO_SETUP_TOKEN` ist der davon unabhängige Code für das erste Admin-Konto. Die Schlüssel für OpenAI und Bildersuche können leer bleiben.
3. Wähle die Image-Tags wie oben beschrieben. Bei Updates Datenbankpasswort, Volumes und Stack-ID beibehalten. Vorher sichern.
4. Übertrage die Konfiguration mit `mw stack deploy --stack-id <stack-id> --compose-file compose.mittwald.yaml --env-file <geschützte-datei>`. Die CLI liest auch Umgebungsvariablen. Prüfe, welche optionalen API-Schlüssel gesetzt sind.
5. Richte im Projekt die HTTPS-Subdomain für den Dienst `app` auf `8080/tcp` ein. Die Datenbank heißt intern `prodo-db`. Nur die App bekommt eine Domain. Prüfe `/health` per HTTPS, die Anmeldung, den Schreibzugriff bei Anhängen und die Zeile `ProDo backup` im Sicherungsprotokoll. Ein zusätzlicher Proxy muss WebSocket-Upgrades für `/api/events` unterstützen.

Der Sicherungsdienst liest die Anhänge in `/data/files` und schreibt Archive nach `/backups`. Die Mittwald-Stack-API akzeptiert für das geteilte Volume nur `files:/data/files` und lehnt den Zusatz `:ro` ab. Der Backup-Container hat deshalb technisch auch Schreibzugriff auf die Anhänge. Im lokalen Stack ist das Volume für ihn schreibgeschützt.

### Erster Zugang

Öffne die HTTPS-Adresse im Browser. Wähle **Einladung oder Einrichtungscode verwenden** und gib den Wert von `PRODO_SETUP_TOKEN` aus den Umgebungsvariablen des Containers **app** ein. Vergib einen Anzeigenamen, einen Benutzernamen und ein eigenes Passwort mit mindestens zwölf Zeichen. Das erste Konto erhält die Adminrolle. Der Einrichtungscode wird danach abgelehnt und kann auch kein Passwort zurücksetzen.

Melde dich anschließend auf weiteren Geräten mit derselben Serveradresse und deinem Benutzernamen und Passwort an. Weitere Personen erhalten über **Avatar → Team → Person einladen** je einen eigenen Einmalcode, gültig für sieben Tage. Der Mittwald-API-Schlüssel dient ausschließlich der Hosting-Verwaltung.

### Betreiber und weitere Teams

Öffne `/?verwaltung` über **Verwaltung** auf der Loginseite. Zur Ersteinrichtung benötigst du `PRODO_OPERATOR_TOKEN` aus dem App-Container. Verwende dafür mindestens 32 zufällige Zeichen und einen anderen Wert als für `PRODO_SETUP_TOKEN`. `tools/init-env.mjs` erzeugt beide Werte für Neuinstallationen. Lege einen eigenen Benutzernamen und ein eigenes Passwort für die Verwaltung fest. Der Code ist nur einmal gültig. Das Passwort wird als Argon2id-Hash in PostgreSQL abgelegt. Eine Betreibersitzung läuft nach einer Stunde ab.

* **Team anlegen** erstellt eine Einladung für den ersten Team-Admin. Gib den Einmalcode und den Link `/?einladung` vertraulich weiter. Der Code gilt sieben Tage. Bis zur ersten Registrierung kannst du über **Neuer Code** den alten ersetzen. Danach lädt ausschließlich die Teamleitung weitere Personen über **Avatar → Team → Person einladen** ein. Bei konfiguriertem Mailversand kannst du für beide Einladungen die E-Mail-Adresse eintragen. Ohne Adresse bleibt die manuelle Weitergabe möglich.
* Die Verwaltung zeigt Teamnamen und Status. Sie erlaubt Umbenennen, Sperren und Freigeben. Sperren beendet Teamsitzungen, widerruft MCP-Zugänge und verwirft offene Einladungen. Eine spätere Freigabe erfordert eine neue Anmeldung. Lokal vorhandene Kopien lassen sich nicht aus der Ferne löschen.
* Das Hauptteam nutzt weiterhin `PRODO_SETUP_TOKEN`. Bei einem Upgrade bleiben bisherige Konten, Sitzungen, Projekte, Anhänge und der Versionszähler dem Hauptteam zugeordnet. Ab der ersten Nutzung mehrerer Teams darf keine ältere Serverversion mehr auf diese Datenbank zugreifen. Sichere Datenbank und Dateien vor der Migration zusammen.
* Teamkonten gehören jeweils zu einem Team. Benutzernamen sind serverweit eindeutig. Der Betreiber hat einen eigenen Anmeldebereich. Er braucht für die Arbeit im Hauptteam ein separates Teamkonto.

## Mailversand

Für den Versand benötigt nur der Dienst **app** Zugang zum Postfach. Der [Mittwald-Mailserver](https://www.mittwald.de/faq/e-mail/grundeinstellungen/e-mail-client-einrichten) verwendet für Anwendungen direktes TLS auf Port 465. Im mStudio die Umgebungsvariablen des Containers setzen und den Dienst neu erstellen.

| Variable | Wert |
|---|---|
| `PRODO_PUBLIC_URL` | HTTPS-Adresse der App ohne Pfad, etwa `https://prodo.example.org` |
| `PRODO_MAIL_FROM` | Absenderadresse des eigenen Postfachs |
| `PRODO_SMTP_USER` | Benutzername des Postfachs bei Mittwald |
| `PRODO_SMTP_PASSWORD` | Eigenes Postfachpasswort, nur in der geschützten Serverkonfiguration |
| `PRODO_SMTP_HOST` | `mail.agenturserver.de` |
| `PRODO_SMTP_PORT` | `465` |

Beim Start prüft der Dienst die Anmeldung ohne Nachrichten zu verschicken. Im Log steht bei Erfolg `ProDo SMTP login OK`. Ein leeres SMTP-Passwort deaktiviert den Versand. Der Server erstellt Links nur für die konfigurierte HTTPS-Adresse. Bei einer direkten Ablehnung durch den Mailserver zeigt die App den Einladungscode zur manuellen Weitergabe an. Spätere Unzustellbarkeitsmeldungen im Postfach prüfen.

**Eigene Adresse bestätigen** geht unter **Avatar → Team → E-Mail für Passwort-Reset** und separat im Betreiberbereich. Aktuelles Passwort eingeben und den zwölfstelligen Code aus der E-Mail innerhalb von 15 Minuten bestätigen. Bis dahin bleibt eine zuvor bestätigte Adresse gültig. Eine Einladung allein hinterlegt keine Adresse. Die persönliche Wiederherstellungsadresse wird in der Datenbank und in Sicherungen gespeichert und gelangt nicht in die Team-Synchronisation.

**Passwort vergessen?** auf der jeweiligen Web-Anmeldung fordert mit dem Benutzernamen einen einmaligen Link an. Der Link gilt 15 Minuten. Nach zwei Minuten kann ein neuer Link angefordert werden, der den vorherigen ersetzt. Nach erfolgreicher Änderung erlöschen alle Sitzungen und MCP-Zugänge dieses Kontos. Ohne zuvor bestätigte Adresse gibt es keinen automatischen Reset. Richte die Wiederherstellung vor allem für das Betreiberkonto direkt nach der Erstanmeldung ein.

## Neue Version veröffentlichen

Versionsnummer in Cargo, npm, Tauri, den Einstellungen und dem Arch-Paket aktualisieren. Die Lockdateien und den Abschnitt **Änderungen** in `docs/Release.md` mit einchecken. Starte unter GitHub Actions **ProDo Release** für `main` oder pushe einen passenden `vX.Y.Z`-Tag für einen Commit aus `main`. Pro Version genügt einer der beiden Wege.

Der Workflow baut und prüft Windows-Setup, AppImage, Arch-Paket und Container. Er signiert die Pakete in der GitHub-Umgebung `prodo-release`, prüft Signaturen und Uploads und veröffentlicht den Entwurf erst danach. Das Update-Manifest liegt unter `releases/latest/download/latest.json`. Ein vorhandenes Release wird nicht überschrieben.

Für den Signierjob sind die Umgebungsgeheimnisse `TAURI_SIGNING_PRIVATE_KEY` und `PRODO_ARCH_SIGNING_KEY` erforderlich. Letzteres enthält einen Base64-kodierten binären GnuPG-Export. Sichere beide privaten Schlüssel außerhalb des Repositorys. Der öffentliche Tauri-Schlüssel steckt in der installierten App. Bei einem Verlust ist der Wechsel auf einen neuen Schlüssel für bereits ausgelieferte Apps nur über eine manuelle Installation möglich.

## Sicherung und Wiederherstellung

Die Volumes `postgres` und `files` enthalten Datenbank und Binärdaten. `backups` enthält sieben Tagesplätze. Der Sicherungsdienst startet beim Hochfahren, danach alle 24 Stunden. Er erstellt zuerst einen PostgreSQL-Dump, dann ein Archiv mit Dump und unveränderlichen Dateiinhalten. Der Tagesplatz wird erst nach erfolgreicher Erstellung ersetzt. Beim Neustart am selben UTC-Wochentag wird dieser Platz erneut verwendet.

```powershell
docker compose logs backup --tail 10
docker compose exec -T backup ls -lh /backups
docker compose cp backup:/backups/day-1.tar.gz ./day-1.tar.gz
```

Wähle die vorhandene Tagesnummer. Kopiere Sicherungen regelmäßig verschlüsselt an einen getrennten Ort. Sie enthalten Teamdaten. Bei jedem Restore das ursprüngliche System unverändert lassen, bis der wiederhergestellte Inhalt geprüft ist.

Beispiel für einen isolierten Probelauf in einem **neuen** Compose-Projekt. Die folgenden Befehle gehen von einem freien Port und einem unbenutzten Projektnamen aus. Der neue Stack erhält eigene Volumes.

```powershell
$env:COMPOSE_PROJECT_NAME = "prodo-restore"
$env:PRODO_PORT = "4782"
docker compose up -d --wait database
docker compose cp ./day-1.tar.gz database:/tmp/backup.tar.gz
docker compose exec -T database sh -ec 'mkdir -p /tmp/restore && tar xzf /tmp/backup.tar.gz -C /tmp/restore && pg_restore --exit-on-error --no-acl --no-owner -U prodo -d prodo /tmp/restore/tmp/prodo.dump'
docker compose cp database:/tmp/restore/data/files ./restore-files
docker compose create app
docker compose cp ./restore-files/. app:/data/files/
docker compose up -d app
Invoke-RestMethod -Uri http://127.0.0.1:4782/health
```

Prüfe Anmeldung, Anhänge und Schreibzugriff. Verwende danach eine neue Shell für das ursprüngliche Projekt. Wenn das Backup unter Mittwald wiederhergestellt wird, müssen dieselben Inhalte aus `tmp/prodo.dump` und `data/files` in die neuen Volumes übernommen werden.

## Hinweise zum Einsatz

Die Anwendung trennt Teamdaten im gemeinsamen Stack. Betreiberzugänge können über ProDo keine Boards einsehen. Wer die Hosting-Umgebung, die Datenbank oder die Sicherungen kontrolliert, kann technisch auf die Daten zugreifen. Die Inhalte sind nicht Ende-zu-Ende verschlüsselt. Aktuell gibt es eine einzelne Anwendungsinstanz, lokale Konten und Einmalcodes. Für einen öffentlichen Betrieb fehlen eine unabhängige Sicherheitsprüfung und eine Überwachung des Speicherverbrauchs. Über Umgebungsvariablen konfigurierte Diensteschlüssel gelten für schreibberechtigte Mitglieder des Hauptteams. Jedes Team verwaltet eigene Schlüssel unabhängig von den übrigen Teams. Kläre vor dem Einsatz, welche Boarddaten das Team an externe Dienste übermitteln darf.
