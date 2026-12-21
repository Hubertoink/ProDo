# ProDo · ProjectDocumentation

ProDo 1.8.0 für Windows und Linux. Der Desktop arbeitet lokal in SQLite. Der optionale Teamserver stellt die gleiche Oberfläche im Browser bereit und speichert gemeinsame Projekte in PostgreSQL.

## Zeitplan und ImpactO

Öffne **Zeitplan** im Kanban-Board oder das Zeitplansymbol neben dem Titel einer To-do-Liste. Tag, Woche und Monat ändern den Maßstab. „Ganzes Projekt“ schließt alle aktiven Boards ein. In den Kartendetails unter Fälligkeit gibt es Start und Meilenstein. Ohne Start zählt nur der Fälligkeitstag. Ziehe einen Balken oder seine Kanten, um die Daten zu ändern. Verknüpfungen zeigen Voraussetzungen an. Eine Terminverschiebung verschiebt andere Aufgaben nicht automatisch. Die Karte selbst bietet die Alternative per Tastatur.

Für die optionale Verbindung setzt der Betreiber am Teamserver IMPACTO_URL (HTTPS-Ursprung von ImpactO) und IMPACTO_BRIDGE_KEY (eigener zufälliger Schlüssel mit mindestens 32 Bytes). ImpactO braucht denselben Schlüssel als PRODO_BRIDGE_KEY und den Teamserver als PRODO_URL. Nur für lokale Tests ist HTTP auf Loopback erlaubt. Beide Server müssen einander vertrauen. Schlüssel ausschließlich in den privaten Umgebungseinstellungen hinterlegen.

Unter **Einstellungen → ImpactO verbinden** erzeugst du einen zehn Minuten gültigen Einmalcode für dein eigenes Teamkonto. In ImpactO unter Einstellungen eintragen. Du kannst dann eine Maßnahme in ein Projekt oder Board übernehmen oder mit einem vorhandenen Board verbinden. Sichtbar sind die übernommenen Angaben für verbundene Personen desselben Mandanten mit Boardzugriff. Das Trennen eines Kontos löscht weder Boards noch die Zuordnung für andere Personen. Die Zuordnung selbst kann in ImpactO aufgehoben werden. Ohne Verbindung funktionieren Board und Zeitplan unabhängig.

## Start

Unter **Sortieren → Board-Standard** legst du die Reihenfolge für das Board fest. Neue Karten werden automatisch einsortiert. Über **⋯ → Spalte sortieren** wählst du eine eigene Reihenfolge. Nur dann erscheint ein violettes Sortiersymbol in der Spalte. Klicke darauf und wähle den mit **Board** markierten Eintrag, um wieder dem Standard zu folgen. **Manuell** zeigt die gespeicherte Reihenfolge. Wenn du eine Karte innerhalb einer sortierten Spalte verschiebst, übernimmt diese Spalte die sichtbare Reihenfolge und wechselt auf manuell. **Strg+Z** macht die Änderung rückgängig.

Bei Karten mit Titelbild sitzt das Label oben rechts auf dem Bild. Unter dem Titel zeigt das Board bis zu zwei Zeilen der Beschreibung. Im Editor kannst du Überschriften, Aufzählungen, nummerierte Listen, Fett, Kursiv, Unterstreichung und Durchstreichung verwenden. Suche und Export verwenden weiterhin den Klartext.

Auf Kanban-Karten findest du unter **Spalte** eine Leiste für Label, Fälligkeit, Titelbild, Canva und Anhänge. Unter **Label → Neues Label** kannst du einen Namen und eine Farbe wählen. Beim Speichern der Karte wird das Label für alle Boards des Projekts verfügbar. Die Bildersuche über Pexafy und Pexels findest du unter **Titelbild**.

Mit [Canva in ProDo](docs/Canva.md) verknüpfst du Designs mit Karten und To-dos. Für Links, Vorschauen und Rückmeldungen brauchst du keinen eigenen API-Schlüssel. Die persönliche Designsuche erfordert eine eingerichtete Canva-App auf dem Teamserver.

ProDo prüft beim Desktop-Start im Hintergrund das öffentliche GitHub-Release. **Einstellungen → Nach Updates suchen** prüft manuell. Ein Klick auf den Hinweis zeigt Änderungen und Installationsoptionen. **Später erinnern** blendet diese Version für 24 Stunden aus. Windows und AppImage laden nach Bestätigung das signierte Paket und starten neu. Unter Arch steuert pacman die Installation. Browser und Docker werden vom Betreiber aktualisiert.

Für **Omarchy und Arch Linux** findest du im [Release](https://github.com/Hubertoink/ProDo/releases/tag/v1.8.0) das Paket für x86_64. Die [Linux-Anleitung](docs/Linux.md) erklärt Installation, Datenordner und MCP.

Lade im [aktuellen Release](https://github.com/Hubertoink/ProDo/releases/latest) das **Setup für Windows x64** herunter. Es installiert ProDo für dein Windows-Konto und legt eine Verknüpfung im Startmenü an. Falls WebView2 fehlt, benötigt das Setup zum Nachladen eine Internetverbindung. Bei der Deinstallation bleiben lokale Projekte erhalten.

Alternativ kannst du die Windows-ZIP entpacken und `ProDo.exe` mit installiertem WebView2 direkt starten. Beide Varianten verwenden denselben lokalen Datenordner. Schließe ProDo vor einem Update.

* Über das Profil links unten wechselst du den Arbeitsbereich. Mit **Leeren Arbeitsbereich erstellen** beginnst du mit einem eigenen Projekt. Die bisherigen Boards bleiben erhalten.
* Unter **Einstellungen → Mein Profil** kannst du ein JPG, PNG oder WebP bis 12 MB auswählen, den Ausschnitt anpassen und das Bild wieder entfernen. Lokale Bilder gehören zum jeweiligen Arbeitsbereich. Im Team wird beim Speichern nur der verkleinerte Ausschnitt mit den Teammitgliedern geteilt. Dafür brauchst du eine Verbindung zum aktualisierten Teamserver.
* Mit dem Papierkorb neben dem Namen kannst du einen lokalen Arbeitsbereich samt Projekten, Anhängen und Chats löschen. Bestätige dazu den Namen. Falls du den letzten lokalen Bereich löschst, startet ProDo mit einem leeren Bereich. Teamdaten bleiben erhalten.
* Das **Archiv** in der Seitenleiste zeigt archivierte Projekte, einzelne Boards und archivierte Karten aktiver Boards. Im Boardmenü öffnest du das Archiv mit dem aktuellen Board als Filter. Klicke auf eine Karte, um Details und Anhänge vor dem Wiederherstellen anzusehen. Die Suche berücksichtigt auch Personen, Checklisten, Kommentare und Dateinamen.
* Über die drei Punkte neben dem Board in der Seitenleiste oder oben im geöffneten Board wählst du **Board archivieren**. Das Projekt bleibt aktiv, auch wenn du sein letztes Board archivierst. Die Workflows des Boards pausieren, Abhängigkeiten bleiben erhalten. Unter **Archiv** findest du das Board über den Projekt- oder Boardnamen und kannst es mit allen Karten wiederherstellen. Im Team gilt die Änderung für alle mit Projektzugriff. Gäste haben Lesezugriff.
* Über das Plus bei **Projekte** legst du ein Projekt an. Wähle **Board erstellen** unter dem Projektnamen und klicke auf eine der sechs Vorschauen. Das neue Board übernimmt die dargestellte Struktur und Farbe. Die Miniaturkarten dienen der Vorschau und das Board startet ohne Aufgaben.
* Im Drei-Punkte-Menü eines Projekts findest du **Projektcheck**, **Projekt archivieren** und **Projekt löschen**. Archivierte Projekte behalten ihre Boards, Karten und Vorlagen. Ihre Workflows pausieren bis zur Wiederherstellung im **Archiv**. Im Team kannst du mit Schreibzugriff auf alle Projekte archivieren und wiederherstellen.
* Zum Löschen musst du den Projektnamen bestätigen. Das letzte Projekt bleibt erhalten. Teamprojekte können nur Administratoren nach dem Abgleich löschen. Vorher müssen projektgebundene Konten neu zugeordnet und offene Einladungen eingelöst oder abgelaufen sein. Bereits erstellte Sicherungen bleiben erhalten.
* **Kanban** bietet Board, Liste, Kalender und Dokumentation für dieselben Karten. Wenn die Spalten über den Bildschirmrand hinausreichen, ziehst du die freie Fläche mit gedrückter linker Maustaste nach links oder rechts. Eine Karte kannst du direkt in eine andere Spalte ziehen. Im Spaltenmenü legst du fest, welche Spalten als erledigt zählen.
* Mit **Rechtsklick** oder **Umschalt + F10** auf einer Karte öffnest du die Schnellaktionen. Unter **Verschieben** wählst du ein Board im selben Projekt, die Spalte und die Position. **Zielboard öffnen** wechselt nach dem Verschieben dorthin. Die Karte behält ihre Kommentare, Anhänge und Abhängigkeiten. **Duplizieren** erstellt eine eigenständige Kopie ohne Kommentarverlauf.
* **To-do-Liste** hat eigene Einträge. Gib eine Aufgabe ein und drücke **Enter**. Das Personensymbol rechts weist sie jemandem zu. Ein Klick auf den Titel öffnet Notiz, Termin und Zuständigkeiten. Abgehakte Aufgaben findest du unter **Erledigt**. Dort kannst du sie wieder öffnen oder über das Boardmenü gesammelt archivieren.
* **N** öffnet eine neue Karte oder springt zur Schnelleingabe. **Strg K** öffnet die Suche. **Strg Z** macht die letzte lokale Aktion rückgängig, wenn kein Textfeld aktiv ist. Nach dem Abgleich eines neuen Teamstands entfällt diese Möglichkeit.
* Öffne eine Karte, um Personen, Frist, Bild, Anhänge, Checkliste, Beschreibung, Kommentare und Ergebnis zu bearbeiten. Speichere über die Schaltfläche im Dialog. Bei ungespeicherten Änderungen fragt ProDo beim Schließen, Abbrechen, Archivieren und beim Klick außerhalb der Karte nach. **Weiter bearbeiten** behält alle Eingaben. **Verwerfen** verwirft die Änderungen. Dateien dürfen jeweils maximal 8 MiB groß sein. Für Anhänge gilt zusätzlich eine Grenze von etwa 15 MiB pro Karte.
* Öffne eine Karte oder ein To-do und wähle **Abhängigkeit hinzufügen**. Klicke im Board auf die Voraussetzung und lege fest, ob die Aufgabe erledigt sein oder auf einem bestimmten Board oder in einer bestimmten Spalte liegen muss. Mit **Als Abhängigkeit festlegen** kehrst du zum Entwurf zurück. Speichere die Karte, um die Verknüpfung zu übernehmen. [Anleitung zu Abhängigkeiten](docs/Projektarbeit.md#abhängigkeiten)
* Wähle über das Projektmenü **Als Vorlage speichern**. Über das Plus neben **Projekte** lässt sich daraus ein neues Projekt erstellen. Die Vorlage bleibt im Ausgangsprojekt und ist bei Teamprojekten für dessen berechtigte Mitglieder sichtbar. Sie enthält die Aufgabenstruktur, Zuordnungen und Beschreibungen. Kommentare, archivierte Karten, Bilder, Dateien, Termine und Ergebnisse entfallen. Checklisten werden zurückgesetzt. Die ursprüngliche Spalte bleibt erhalten.
* **Workflows** können mehrere Aktionen ausführen. Regeln reagieren auf Kartenänderungen. Weitere Auslöser sind Schaltflächen, Fristen und Zeitpläne. Lies die [Anleitung zu Workflows und Assistent](docs/Projektarbeit.md).
* **Dokumentation** zeigt erledigte Karten mit Ergebnis, einschließlich archivierter Karten. Der Markdown-Export speichert den Text. Wähle im Druckdialog ein PDF-Ziel für die PDF-Ausgabe.
* **Kalender** zeigt Karten mit Frist im gewählten Monat. Beim Anklicken öffnet sich die Karte.

## Team

Im Browser startet ProDo mit der Anmeldung. **Demo starten** öffnet einen getrennten Beispielbereich. Änderungen in der Demo verfallen beim Neuladen. Für gespeicherte Teamdaten prüft ProDo beim Seitenaufruf die Sitzung. Die Desktop-App startet weiterhin lokal.

Über **Verwaltung** kannst du mit einem separaten Betreiberkonto Teams anlegen und deren erste Admins per Code oder E-Mail einladen. Die [Anleitung zur Teamverwaltung](docs/Betrieb.md#betreiber-und-weitere-teams) beschreibt die Einrichtung mit `PRODO_OPERATOR_TOKEN` und die Grenzen der Datentrennung.

Der lokale Docker-Stack ist unter [http://127.0.0.1:4781](http://127.0.0.1:4781) erreichbar, solange Docker läuft. Für einen anderen Rechner ist eine eigene HTTPS-Adresse erforderlich.

1. Öffne in der App **Profil → Einladung oder Einrichtungscode verwenden**. Im Browser befindet sich derselbe Eintrag unter der Anmeldung.
2. Verwende einmalig `PRODO_SETUP_TOKEN` aus der lokalen `.env` oder den [Umgebungsvariablen des Mittwald-Containers **app**](docs/Betrieb.md#erster-zugang). Lege Namen, Benutzername und ein eigenes Passwort mit mindestens zwölf Zeichen fest. Der erste Zugang erhält die Adminrolle.
3. Über **Avatar → Team → Person einladen** kannst du eine Rolle und ein Projekt auswählen. Gib eine E-Mail-Adresse an oder teile den einmaligen Code und die Serveradresse vertraulich mit der eingeladenen Person. Codes gelten sieben Tage.
4. Bei [aktiviertem Mailversand](docs/Betrieb.md#mailversand) bestätigst du unter **Avatar → Team → E-Mail für Passwort-Reset** deine eigene Adresse. Für das Betreiberkonto gibt es dieselbe Funktion in der Verwaltung. Bei Bedarf wähle auf der jeweiligen Web-Anmeldung **Passwort vergessen?**.
5. Zum Übernehmen eines lokalen Projekts nutze im Team unter **Profil** die Funktion **Lokales Projekt ins Team kopieren**. Die Kopie enthält Karten, Kommentare und Anhänge. Lokale Zuweisungen und personenbezogene Regeln entfallen. Anschließend entwickeln sich lokale und gemeinsame Kopie unabhängig voneinander.

Adminzugänge verwalten Rollen und Zugänge. Mitglieder bearbeiten freigegebene Projekte. Gäste können lesen und Dateien herunterladen. Profilnamen sind für die Teamzuordnung im ganzen Team sichtbar.

Teamdaten bleiben für Offline-Arbeit auf dem Gerät. Der Browser und die Desktop-App haben getrennte Anmeldungen. **Auf diesem Gerät angemeldet bleiben** ist beim Desktop-Login voreingestellt. Auf einem gemeinsam genutzten Gerät kannst du die Option beim Anmelden oder im Profil ausschalten. ProDo speichert den Sitzungsschlüssel für das Konto und den Server im Systemschlüsselbund. Eine reguläre Sitzung gilt serverseitig sieben Tage ab Anmeldung. Bei **Neu anmelden** kannst du dich mit dem gleichen Konto anmelden und ausstehende Änderungen abgleichen. **Offline** weist auf Verbindungsprobleme hin, die App versucht den Abgleich erneut.

Bei Konflikten zwischen zwei Versionen derselben Karte wählst du die gewünschte Fassung. Über **Profil → Abmelden und Teamkopie entfernen** entfernst du den aktiven lokalen Teamstand nach erfolgreicher Synchronisation.

## Assistent, Bildersuche und MCP

* **Assistent** öffnet den Chat. Wähle ein Beispiel oder schreib einen Auftrag. **Enter** sendet, **Umschalt + Enter** fügt einen Zeilenumbruch ein. Für die Verarbeitung durch OpenAI können Kosten entstehen. Die lokale Prüfung und Sortierung kommt ohne KI aus.
* **Verlauf** blendet links deine Chats ein. **Neuer Chat** startet ein separates Gespräch. Nachrichten, Eingaben und offene Entwürfe bleiben lokal auf diesem Gerät. Bei einer laufenden Anfrage kannst du den Assistenten schließen und später wieder öffnen. Die Ladeanzeige zeigt die verstrichene Zeit.
* Der Assistent öffnet das letzte Gespräch des aktuellen Boards. Über die Kontextauswahl gibst du zusätzlich das Projekt oder den gesamten zugänglichen Arbeitsbereich für die nächste Anfrage frei. Die Auswahl wird auch beim Prüfen des Entwurfs berücksichtigt. Über **Auswahl übernehmen** führst du die Änderungen aus. **Strg Z** macht die letzte Aktion rückgängig, solange kein neuer Teamstand eingetroffen ist.
* Als Team-Admin hinterlegst du im Browser unter **Einstellungen → OpenAI & Bildersuche** je einen Schlüssel für OpenAI und Pexafy. Wähle **Für Team speichern**. Alle Mitglieder außer Gästen können den Zugang sofort nutzen. Nur Admins können ihn ersetzen oder entfernen. Die Nutzung kann Kosten verursachen. Die Schlüssel bleiben verschlüsselt auf dem Teamserver, auch nach Abmeldung oder Neustart. Nutze das nur bei einem vertrauenswürdigen Server. Zeigt die App nur die Sitzungsoption, fehlt die [Serverkonfiguration](docs/Betrieb.md#api-schlüssel-für-teams).
* Die Desktop-App bevorzugt eigene Schlüssel im Systemschlüsselbund. Ohne eigenen Schlüssel nutzt sie in Teamprojekten den gespeicherten Teamzugang über den Teamserver. Lokale Projekte bleiben davon getrennt.
* Alternativ können Desktop und Teamserver die Umgebungsvariablen `OPENAI_API_KEY`, `PEXAFY_API_KEY` und `PEXELS_API_KEY` nutzen. Das Standardmodell ist `gpt-6.3-astra` mit Medium, optional High. Das Modell ist konfigurierbar über `PRODO_MODEL`.
* Öffne in einer Kanban-Karte **Titelbild suchen → Pexafy → API-Key eingeben**. Einen [Pexafy-Key erstellst du im Dashboard](https://pexafy.com/dashboard/api-keys/create). ProDo sendet den Suchtext an Pexafy und lädt Fotos im Querformat von Pexels. Bereits vorhandene Pexels-Schlüssel kannst du über **Pexels direkt** nutzen. Ein Klick auf ein Foto übernimmt es als Titelbild. **Speichern** sichert es mit Quellenangabe als WebP in der Karte.
* **Einstellungen → MCP-Zugriff** zeigt die Anbindung externer Clients. Siehe [MCP-Anleitung](docs/MCP.md). Der Adapter ist schreibgeschützt.

### Windows im Behördennetz

Unter **Einstellungen → OpenAI & Bildersuche → Netzwerk und Proxy** verwendet ProDo standardmäßig die Proxy- und Zertifikatseinstellungen von Windows über WinHTTP. Das gilt auch für bereits gespeicherte API-Schlüssel. Wenn die IT einen festen HTTP-Proxy vorgibt, kannst du ihn als `http://proxy.example.org:8080` eintragen. Anmeldedaten gehören nicht in die Adresse. **Speichern** hinterlegt die Einstellung in der Windows-Anmeldeinformationsverwaltung. Die Webversion verwendet weiterhin den Teamserver.

1. **Netzwerk testen** verwendet die gerade ausgewählte Einstellung und sendet weder Schlüssel noch Projektdaten. ProDo erwartet von `api.openai.com` und `api.pexafy.com` die jeweilige JSON-Antwort für einen fehlenden Schlüssel und lädt von `images.pexels.com` ein kleines Testbild.
2. Unter **Gespeicherte Zugänge prüfen** liest ProDo mit dem gespeicherten OpenAI-Schlüssel die Modellliste. Die Pexafy-Prüfung sucht nach „Natur“ und lädt ein Foto. Sie kann Suchkontingent verbrauchen. Beide Prüfungen verwenden den gespeicherten Proxy.
3. Bei HTTP 407 die Windows-Anmeldung und die Proxy-Freigabe mit der IT prüfen. Bei TLS-Fehlern die Zertifikatskette prüfen lassen. Die IT benötigt den betroffenen Host und die Fehlermeldung. Direkte Pexels-Suchen verwenden zusätzlich `api.pexels.com`.

## Betrieb und Grenzen

* [Docker, Mittwald, Sicherung und Wiederherstellung](docs/Betrieb.md)
* [Quellen und Lizenzen](docs/Quellen.md)

Die native Datenbank liegt unter `%LOCALAPPDATA%\studio.prodo.preview\prodo.sqlite3`. Die Kennung bleibt für die Übernahme des früheren Entwurfs erhalten. Für eine lokale Sicherung ProDo vollständig beenden und den Datenordner kopieren. Pro Datenordner sollte eine schreibende Instanz geöffnet sein. Der Versionsschutz verweigert konkurrierende lokale Schreibversuche. Bei einem Speicherfehler den Entwurf vor dem Schließen sichern.

Der Teamserver empfängt nur geänderte Objekte mit Versionsnummern. Beim Abruf eines neuen Stands lädt der Client den gesamten freigegebenen Stand inklusive Anhängen. Der Server akzeptiert maximal 48 MiB je Änderungspaket einschließlich Base64-Kodierung. Bei umfangreichen Dateien oder vielen Offline-Änderungen in kleinen Etappen synchronisieren. Der Server richtet sich an kleine Teams. Die lokalen Daten sind nicht separat verschlüsselt. Geräte und Datensicherungen entsprechend schützen. Bereits offline gespeicherte Inhalte lassen sich bei Rechteentzug nicht aus der Ferne löschen.

## Entwicklung

Benötigt werden Rust stable, die Windows-Tauri-Buildwerkzeuge und für das Frontend Node.js 24. Das kompilierte React-Bundle liegt bei. Die bestehende Boardoberfläche nutzt JavaScript und CSS, Kalender und KI-Dialog nutzen React und TypeScript.

```powershell
npm ci
npm run build
cargo build --locked --release
cargo test --locked --release
cargo test --manifest-path providers/Cargo.toml
cargo test --manifest-path server/Cargo.toml --locked
cargo build --manifest-path server/Cargo.toml --locked
npx playwright-core install chromium
npm test
```

`npm test` verwendet frische Browserprofile. MCP-Tests benötigen die gebaute Binärdatei. Serverfälle laufen ausschließlich bei gesetzter Test-URL. Die Integrationstests legen Konten und Karten an. Verwende dazu ausschließlich einen separaten Test-Stack mit `PRODO_TEST_URL`, `PRODO_TEST_PASSWORD` und `PRODO_SETUP_TOKEN`. `cargo run --features smoke --bin prodo` nutzt ein verborgenes Windows-Fenster und eine SQLite-Datenbank im Arbeitsspeicher. Das Ergebnis steht in `target/native-check.log`. Für die Verteilung stets ohne das Feature `smoke` bauen.

Die Windows-Binärdateien liegen nach dem Build unter `target/release`. Der Teamserver ist ein eigenes Rust-Paket im Verzeichnis `server`.
