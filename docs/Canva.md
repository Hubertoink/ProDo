# Canva in ProDo 1.6.1

## In zwei Minuten lokal ausprobieren

Öffne eine Karte in der Desktop-App oder auf dem Teamserver. Du kannst ohne Canva-App-Zugang direkt mit einem Link beginnen. Die offizielle Desktop-Version verwendet den bisherigen ProDo-Datenordner. Lokale Daten der separaten Canva-Beta bleiben in ihrem eigenen Ordner.

1. Wähle in Canva ein Design und kopiere unter **Teilen** den Link. Prüfe, wer über diesen Link auf das Design zugreifen darf.
2. Öffne in ProDo eine Karte. Wähle unter der Beschreibung **Canva-Designs → Verknüpfen**. Alternativ führt ein Rechtsklick auf die Karte zu **Canva-Designs**.
3. Füge den Link ein, gib einen Namen ein und wähle **Design verknüpfen**. Du kannst bis zu zwölf Designs an eine Karte oder ein To-do hängen.
4. Stelle den Status auf **Zur Prüfung** und speichere die Karte. Öffne das Board erneut. Über **Filter → Canva** findest du die Prüfaufträge.
5. Öffne die Karte, wechsle bei einem Design auf **Freigegeben** und speichere. ProDo merkt sich Person und Zeitpunkt der letzten Statusänderung. Das Kreuz entfernt nur die Verknüpfung in ProDo.

Die manuelle Verknüpfung akzeptiert HTTPS-Links auf `www.canva.com` und `canva.com` mit dem Pfad `/design/…` oder `/d/…`. Kurzlinks wie `https://canva.link/…` lassen sich direkt speichern und öffnen. Die Originaladresse bleibt beim Öffnen erhalten. Eine Freigabe ist ein Arbeitsstatus in ProDo. Sie ändert keine Berechtigung bei Canva und ist kein revisionssicherer Nachweis. In einem Team können alle mit Kartenzugriff den hinterlegten Namen und einen manuell eingefügten Link lesen. Der Link kann selbst Zugriffsrechte vermitteln. Verwende für vertrauliche Inhalte die persönliche Designsuche.

## Rückmeldungen zu einem Design

Bei **Änderungen gewünscht** öffnet sich ein Feld für eine kurze Rückmeldung. Für andere Status klicke auf die Sprechblase neben **Öffnen**. Gib bis zu 500 Zeichen ein und speichere die Karte oder das To-do. Die Rückmeldung erscheint mit deinem Profil, dem Zeitpunkt und dem Status beim Speichern. Ältere Kommentare lassen sich direkt am Design aufklappen. ProDo speichert bis zu 100 Kommentare je Verknüpfung.

Alle mit Kartenzugriff sehen die Rückmeldungen in ProDo. Es wird kein Kommentar an Canva gesendet. Beim Duplizieren einer Karte beginnt die Prüfung neu. Verwende für die Synchronisierung der Kommentare auch auf dem Teamserver mindestens Version 1.6.0.

## Kleine Designvorschauen

Beim Verknüpfen und Öffnen einer Karte fragt die Desktop-App oder der angemeldete Teamserver [Canva oEmbed](https://www.canva.dev/blog/developers/new-canva-oembed-endpoint/) für Designlinks nach einem öffentlichen Vorschaubild. Bei `canva.link` fragt ProDo vorher bei Canva das Ziel des Kurzlinks ab. Wenn Canva direkt auf einen Designpfad verweist, verwendet ProDo diesen für die Vorschau. Angefügte Suchparameter, Cookies und die aufgelöste Zieladresse werden weder als Vorschaubild noch als zusätzlicher Link gespeichert. Die ursprüngliche Verknüpfung bleibt erhalten.

Mit verbundenem Konto kannst du unter **Designs suchen** ein Design direkt auswählen und so die persönliche Vorschau nutzen. Klicke zum Vergrößern auf die Miniatur.

Falls Canva keine Vorschau liefert oder der Abruf blockiert ist, klicke links auf **Bild**. Wähle eine Datei aus oder füge mit **Strg + V** einen Screenshot ein. ProDo speichert nur eine verkleinerte Kopie. Sie hat Vorrang vor automatisch geladenen Bildern und ist bei Teamkarten für alle mit Kartenzugriff sichtbar. Über **Bild entfernen** kehrst du zur automatischen Vorschau zurück.

## Persönliche Designsuche auf dem Teamserver einrichten

Die Suche, persönliche Vorschauen und Änderungshinweise erfordern einen Canva-App-Zugang und eine Internetverbindung. Den OAuth-Ablauf haben wir mit einem lokalen Testdienst geprüft. Teste den Zugriff mit deinem Canva-Konto vor der Freigabe für weitere Teams.

Für einen bestehenden Server hinterlegst du im [Canva Developer Portal](https://www.canva.com/developers/) die HTTPS-Adresse deines Servers mit dem Pfad `/api/canva/callback` als Redirect-URL. Die App benötigt die Leserechte `design:meta:read` und `folder:read`. Setze im App-Container `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_REDIRECT_URI` und einen dauerhaften `PRODO_CANVA_KEY` wie unten beschrieben. Die Redirect-URL muss genau mit dem Eintrag bei Canva übereinstimmen. Starte den App-Dienst neu und fahre mit Schritt 6 fort.

### Testserver auf dem eigenen PC

Entpacke die separate Server-ZIP in einen neuen Ordner. Dafür brauchst du Node.js und Docker mit Compose. Führe die Befehle in diesem Ordner aus.

1. Erzeuge mit `node tools/init-env.mjs` eine eigene `.env`. Das Skript überschreibt keine vorhandene Datei. Setze darin `PRODO_PORT=4786`. Der neu erzeugte Schlüssel `PRODO_CANVA_KEY` bleibt unverändert.
2. Lege im [Canva Developer Portal](https://www.canva.com/developers/) eine öffentliche App für **Outside Canva** mit persönlicher OAuth-Anmeldung an. Verwende für den Test den Entwurfsmodus. Aktiviere die Leserechte `design:meta:read` und `folder:read`. Hinterlege als Redirect-URL exakt `http://127.0.0.1:4786/api/canva/callback`.
3. Trage `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET` und `CANVA_REDIRECT_URI=http://127.0.0.1:4786/api/canva/callback` in die lokale `.env` ein. Bewahre die Datei vertraulich auf. Bei einer gehosteten Installation muss die Redirect-URL eine HTTPS-Adresse desselben Servers sein. Die lokale Adresse funktioniert nur, wenn der Browser auf dem Server-PC läuft.
4. Starte mit `docker compose -p prodo-canva-test up -d --build`. Der erste Build kann einige Minuten dauern.
5. Öffne [ProDo lokal](http://127.0.0.1:4786) im Browser. Erstelle über **Zugang einrichten** das erste Konto mit dem einmaligen `PRODO_SETUP_TOKEN` aus der neuen `.env`. Alternativ verwende in der Desktop-App unter **Arbeitsbereich** den Testserver `http://127.0.0.1:4786`.
6. Aktiviere als Team-Admin unter **Einstellungen → Canva** die Teamsuche. Optional kannst du einen gemeinsamen Startordner per Ordnerlink oder ID festlegen. Speichere die Teameinstellung.
7. Jede Person verbindet das eigene Konto mit **Mit Canva verbinden**. Bestätige im Browser den Zugriff und füge den angezeigten Einmalcode innerhalb von fünf Minuten im ursprünglichen ProDo-Fenster ein. Gib den Code nicht weiter.
8. Wähle auf einer Karte **Verknüpfen → Designs suchen**. Suche ein Design oder öffne den gemeinsamen Ordner. Wähle das Design, setze bei Bedarf **Als Kartentitelbild anzeigen** und speichere die Karte.

Zum Beenden verwende `docker compose -p prodo-canva-test down`. Die Datenvolumes bleiben erhalten. Bei einer geänderten Konfiguration starte erneut mit dem Befehl aus Schritt 4.

### Sichtbarkeit und Grenzen

- Der gemeinsame Ordner ist ein Einstiegspunkt. In Canva entscheidet ihr, wer ihn sehen oder Designs bearbeiten darf. Das Aktivieren in ProDo erteilt keine zusätzlichen Canva-Rechte.
- Die API-Auswahl speichert Design-ID, Name und Status auf der Karte. ProDo lädt persönliche Links und Vorschaubilder für die aktuell angemeldete Person. Ohne Zugriff bleibt die Karte nutzbar. Änderungen am Design werden beim erneuten Öffnen mit dem bei der Freigabe gelesenen Änderungszeitpunkt verglichen. Das funktioniert nur bei verfügbarer Canva-Verbindung und bekannter Version.
- Gespeicherte Canva-Zugänge werden pro Konto auf dem Server verschlüsselt. Bei einer bestehenden Installation erzeugst du einen neuen Schlüssel einmalig mit `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Bewahre ihn getrennt vom Datenbank-Backup auf. Ohne den passenden Schlüssel ist eine neue Canva-Anmeldung erforderlich. Lass die Einstellungen bei Updates unverändert.
- ProDo übernimmt die Canva-Felder weder in den KI-Kontext noch in die MCP-Kartenansicht. Ein in die normale Kartenbeschreibung kopierter Link gehört weiterhin zur Beschreibung.
- ProDo veröffentlicht keine Designs und exportiert keine PDFs.

[Canva-Anmeldung](https://www.canva.dev/docs/apps/rest-apis/authentication/) · [Lokales Canva-Beispiel](https://github.com/canva-sdks/canva-connect-api-starter-kit) · [Designsuche](https://www.canva.dev/docs/apps/rest-apis/reference/designs/list-designs/) · [Ordner](https://www.canva.dev/docs/apps/rest-apis/reference/folders/list-folder-items/)
