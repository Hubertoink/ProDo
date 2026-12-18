# Betrieb von ProDo 1.2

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

Sichere vor dem Update die Volumes. Behalte das bestehende Compose-Projekt und die Datenbank bei. Für den Anwendungsdienst genügt lokal `docker compose up -d --no-deps --build app`. Aktualisiere die Windows-Clients und lade Browserseiten neu, bevor du neue Workflows im Team anlegst. Vorhandene Boards und Regeln werden beim Lesen berücksichtigt. Die bisherigen einfachen Regeln bleiben wirksam. Die erweiterten Workflows erfordern mindestens Version 1.0. Für Abhängigkeiten mit Board- und Spaltenbedingungen müssen Teamserver und Clients mindestens Version 1.2 verwenden. Ältere Clients prüfen nur den Erledigt-Status. Vorhandene Verknüpfungen behalten diese Bedingung.

Der Standard ist `gpt-6.3-astra`. Ein vorhandenes `PRODO_MODEL` überschreibt ihn. Prüfe bei einem Update die bestehende Konfiguration. Gib für gestreamte Antworten auf `/api/provider` mindestens vier Minuten Zeit und deaktiviere das Puffern im vorgeschalteten Proxy. Ein Abbruch im Client kann bereits angefallene API-Kosten nicht rückgängig machen.

Der Anwendungsdienst prüft im Abstand von etwa 20 Sekunden Zeitpläne und Fälligkeiten nach Berliner Ortszeit. Er führt dazu die beim Build eingebettete Regelverarbeitung aus `ui/engine.js` in einer isolierten QuickJS-Umgebung aus. Die Regeln bestehen aus festen Aktionen. Der Dienst übernimmt den nächsten Ausführungszeitpunkt und alle Änderungen innerhalb einer PostgreSQL-Transaktion. Bei einer zwischenzeitlichen Änderung im Team verschiebt er den Lauf auf die nächste Prüfung. Pro Durchlauf werden bis zu zwölf verpasste Termine je Regel nachgeholt. Bei Fehlern den Workflow-Verlauf und die Serverlogs prüfen.

Ein persönlicher OpenAI-Schlüssel aus dem Browser hat Vorrang vor dem gemeinsamen Serverzugang. Die Schnittstelle `/api/openai-key` ist für angemeldete Mitglieder und Admins zugänglich. Sie liefert den Einrichtungsstatus und den Modellnamen zurück. Der Schlüssel gehört zu einer einzelnen Sitzung und gilt höchstens eine Stunde. Er wird beim Abmelden, bei Deaktivierung, beim Wechsel zur Gastrolle und beim Neustart des Anwendungsdienstes entfernt. Schließe für diesen Endpunkt Anfragetexte von der Protokollierung aus. Außerhalb von localhost ist HTTPS erforderlich.

Für die Bildersuche mit Pexafy hinterlegst du optional `PEXAFY_API_KEY` im Anwendungsdienst. Alternativ können Mitglieder und Admins über `/api/pexafy-key` einen eigenen Sitzungsschlüssel verwenden. Für Speicherung und Löschung gelten dieselben Regeln wie für den OpenAI-Zugang. Schließe auch hier Anfragetexte von der Protokollierung aus. Die Dienste haben getrennte Schlüssel. `PEXELS_API_KEY` bleibt für den direkten Zugang zu Pexels verfügbar.

## Mittwald

Der Entwurf für Mittwald steht in [compose.mittwald.yaml](../compose.mittwald.yaml). Er ist als Compose-Datei validiert. Ein Deployment im Kundenkonto steht aus. Voraussetzung ist aktiviertes [Container-Hosting](https://developer.mittwald.de/docs/v2/platform/workloads/containers/).

1. Baue App und Sicherungsdienst mit den Dockerfiles aus dem Quellordner. Verwende für den Server einen eigenen Versions-Tag in deiner privaten Registry. Das UI-Bundle `ui/widgets.js` wird beim App-Build mitkopiert. Nach Änderungen an TypeScript erst `npm ci` und `npm run build` ausführen.
2. Lade die beiden Images in deine Registry und erlaube dem Mittwald-Projekt den Abruf. `PRODO_IMAGE` und `PRODO_BACKUP_IMAGE` enthalten die vollständigen Image-Namen einschließlich Tag.
3. Verwende einen eigenen Stack und neue Geheimnisse für den produktiven Server. Setze `POSTGRES_PASSWORD`, `PRODO_SETUP_TOKEN`, `PRODO_MODEL` und optional die Diensteschlüssel. Bei ungenutzten Diensten bleiben `OPENAI_API_KEY`, `PEXAFY_API_KEY` und `PEXELS_API_KEY` leer.
4. Übernimm die Services, Volumes und Variablen in mStudio oder verwende die Stack-Funktion der Mittwald-CLI mit dem vorgesehenen Projekt. Die Datenbank heißt intern `database`. Nur die Anwendung auf Port 8080 soll eine öffentliche HTTPS-Domain erhalten. Der Datenbankport bleibt intern. Die Mittwald-Datei ist für die dortige Portzuordnung gedacht. Für lokale Docker-Starts verwende `compose.yaml`.
5. Prüfe Schreibzugriff auf `/data/files` für UID 10001, den Verbindungsaufbau zu PostgreSQL und den Backup-Log. Falls ein vorgeschalteter Proxy betrieben wird, muss er WebSocket-Upgrades für `/api/events` unterstützen. Der Client fragt zusätzlich alle 15 Sekunden Änderungen ab. Für Uploads muss der Proxy die gewünschte Paketgröße bis höchstens 48 MiB durchlassen.
6. Prüfe `/health` über HTTPS. Richte das erste Konto ein, teste mit einem Gast den Projektzugriff, synchronisiere eine Karte mit Anhang und prüfe eine Sicherung vor dem regulären Einsatz.

```powershell
docker build -t prodo-app:1.2 .
docker build -t prodo-backup:0.5 -f deploy/Dockerfile.backup .
```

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

Eine Instanz besteht aus einem Team. Mehrere unabhängige Teams erhalten getrennte Stacks. Aktuell gibt es eine einzelne Anwendungsinstanz, lokale Konten und Einmalcodes. Für einen öffentlichen Betrieb fehlen eine unabhängige Sicherheitsprüfung, ein automatisierter Passwort-Reset und eine Überwachung des Speicherverbrauchs. Über Umgebungsvariablen konfigurierte Diensteschlüssel gelten für alle schreibberechtigten Teammitglieder. Auch bei leeren Umgebungsvariablen können sie persönliche OpenAI- und Pexafy-Schlüssel verwenden. Kläre vor dem Einsatz, welche Boarddaten das Team an externe Dienste übermitteln darf.
