# Projekte planen und Abläufe einrichten

## Ein Projekt im Chat entwerfen

Öffne **Assistent**. Wenn ein API-Key fehlt, kannst du ihn dort eingeben. GPT-6.3 Astra startet mit **Medium**. Für eine komplexe Planung lässt sich **High** auswählen. Der API-Zugang muss das gewählte Modell unterstützen.

> Plane ein Projekt für eine Organisationsverfügung. Lege ein Kanban-Board für Entwurf, Prüfung und Freigabe und eine To-do-Liste für den Versand an. Ergänze einen Workflow, der beim Wechsel in die Prüfung eine fehlende Frist von zwei Arbeitstagen setzt. Die Freigabe erfolgt manuell.

Den Entwurf kannst du anschließend im selben Chat ändern lassen.

> Plane fünf Arbeitstage für die Prüfung ein und ergänze die Aufgabe „Verteiler prüfen“.

Lies die Vorschau und wähle zusammengehörige Schritte aus. Du kannst vorgeschlagene Regeln aufklappen, Zuordnungen und Fristen ändern und die Regel testen. Fehlende Ziele und zyklische Abhängigkeiten sperren die Übernahme. Prüfe insbesondere, ob die vorgeschlagenen Zuständigkeiten und Fristen stimmen. Eine Freigabespalte ist keine digitale Unterschrift.

Mit **Auswahl übernehmen** speicherst du einen zusammenhängenden Vorgang. Eine Projektanlage braucht mindestens ein Board. Den **Projektcheck** findest du im Drei-Punkte-Menü des Projekts. Über die lokale Prüfung lassen sich fehlende Zuständigkeiten und Termine erkennen und Fristen sortieren.

## Gespräche fortsetzen

**Verlauf** öffnet die linke Spalte mit deinen Chats. Auf einem schmalen Bildschirm liegt sie über dem Chat. Du kannst nach Titel oder Bereich suchen und über **…** ein Gespräch umbenennen oder löschen. Ein Klick auf einen Eintrag öffnet auch das zugehörige Board. **Neuer Chat** beginnt ein eigenes Gespräch im aktuellen Board.

Über **Kontext** wählst du die für OpenAI sichtbaren Daten aus. Der Verlauf eines Board-Chats wird getrennt von Gesprächen über das Projekt oder den gesamten Arbeitsbereich geführt. Prüfe den Bereich vor dem Absenden.

Beim Senden erscheint dein Text sofort im Gespräch. Du kannst schon die nächste Nachricht schreiben. Die Ladeanzeige läuft weiter, während nach der ersten Antwort noch ein Entwurf entsteht. Schließen des Assistenten lässt die Anfrage weiterlaufen. **Abbrechen** stoppt die Anfrage. Wenn du die ganze App beendest, die Seite neu lädst oder den Arbeitsbereich wechselst, kannst du eine unterbrochene Anfrage über **Erneut senden** neu starten.

## Kontext und Datenschutz

ProDo sendet beim Absenden den Auftrag, bis zu zwölf abgeschlossene Nachrichten aus diesem Gespräch, den aktuellen Entwurf und die ausgewählten Boarddaten an OpenAI. Dazu gehören die Namen und IDs aktiver Teammitglieder, Projekt- und Boardnamen, Spalten, Regeln, aktive Karten mit Beschreibungen, Ergebnissen, Labels, Checklisten, Zuständigkeiten, Abhängigkeiten und Terminen. Bilder, Anhänge, Kommentare sowie archivierte Projekte, Boards und Karten bleiben ausgeschlossen. Bei vertraulichen Inhalten prüfe die Freigabe vorab.

Chats, ungesendete Texte und Entwürfe samt Schrittauswahl liegen im lokalen Speicher des Browsers oder der Windows-App, getrennt nach Arbeitsbereich und Benutzer. Sie werden nicht mit dem Team synchronisiert. Die Windows-App und der Browser haben getrennte Verläufe. Browserdaten löschen entfernt auch die Chats. Beim Abmelden mit Entfernen der Teamkopie und beim Wechsel der Rolle oder Projektfreigabe wird der lokale Teamverlauf entfernt.

Ein Projektzugang mit eingeschränkten Rechten kann Boards im freigegebenen Projekt erstellen, aber keine weiteren Projekte anlegen. Gäste besitzen Lesezugriff. Die MCP-Anbindung bleibt schreibgeschützt.

## Abhängigkeiten

Die Karte „Einladung veröffentlichen“ soll erst dann abgeschlossen werden, wenn „Einladung prüfen“ in der Spalte „Freigegeben“ liegt.

1. Öffne „Einladung veröffentlichen“ und klicke auf **Abhängigkeit hinzufügen**.
2. Wähle auf dem Board „Einladung prüfen“. Du kannst oben das Board wechseln oder nach dem Kartentitel suchen. Die Auswahl umfasst alle Boards und To-do-Listen im selben Projekt.
3. Wähle unten **Spalte erreicht ist** und die Zielspalte „Freigegeben“. Die Vorschau zeigt sofort, ob die Bedingung bereits erfüllt ist.
4. Klicke auf **Als Abhängigkeit festlegen**. Du kommst mit deinen bisherigen Eingaben zur Karte zurück. **Abbrechen** oder **Esc** beendet die Auswahl ohne Änderung.
5. Mit **Speichern** übernimmst du den Kartenentwurf. Über das Stiftsymbol änderst du die Bedingung. Das Kreuz an einer Verknüpfung entfernt sie.

Standardmäßig muss die verknüpfte Karte in einer Erledigt-Spalte liegen. Mit **Board zugewiesen ist** genügt die Zugehörigkeit zum ausgewählten Board. Bei mehreren Voraussetzungen müssen alle gleichzeitig erfüllt sein, um die wartende Karte abzuschließen. Die Karte wird dadurch nicht automatisch abgeschlossen.

Bei Board und Spalte zählt die aktuelle Position der verknüpften Karte. Wenn sie den Zielbereich wieder verlässt, kann eine offene Aufgabe erneut blockiert sein. Bereits abgeschlossene Aufgaben bleiben abgeschlossen.

Um eine Karte im selben Projekt zu verschieben, öffne sie und wähle im Kartenkopf das Zielboard. Prüfe die Zielspalte und speichere. Verknüpfungen bleiben beim Verschieben erhalten.

## Workflows

Öffne **Workflows** in der Seitenleiste. Das aktive Board steht oben im Dialog. Bei einem leeren Board ohne Regeln öffnet sich gleich der Editor. Über **Alle & Verlauf** gelangst du zur Liste mit Protokoll und KI-Planung. Dort kannst du Regeln pausieren, duplizieren, bearbeiten und entfernen. Der Verlauf zeigt bis zu 40 Läufe pro Board.

| Auslöser | Beispiel |
|---|---|
| Karte landet in Spalte | Beim Eintritt in die Prüfung Person zuweisen und eine fehlende Frist ergänzen |
| Aufgabe erledigt | Eine Folgeaufgabe „Dokumentation für {karte}“ in der offenen Spalte anlegen |
| Checkliste vollständig | Karte zur Prüfung verschieben |
| Fälligkeit | Einen Tag vor dem Termin um 09 Uhr ein Label ergänzen |
| Zeitplan | Alle sieben Tage „Wochenrunde {datum}“ anlegen |
| Kartenbutton | Über eine Schaltfläche im Kartendialog speichern und verschieben |
| Boardbutton | Alle erledigten Aufgaben nach einer Vorschau archivieren |

Mehrere Filter gelten gemeinsam. Eine Regel führt bis zu zwölf Aktionen der Reihe nach aus. Automatische Änderungen lösen keine weiteren Ereignisregeln aus. Wiederkehrende Regeln benötigen keinen API-Key. Arbeitstage sind Montag bis Freitag, ohne Feiertagskalender. Die Aktion für fehlende Fristen erhält vorhandene Termine. Bei Zeitplänen und Boardbuttons erzeugt „Aufgabe anlegen“ einen Eintrag je Lauf, bei Einzelereignissen einen je Treffer.

Mit **Testen** simulierst du den Auslöser auf einer Kopie. Zeitpläne und Fälligkeiten laufen im Team auf dem Server in der Zeitzone Europe/Berlin. Ein lokaler Bereich wird nach Gerätezeit geprüft, solange er geöffnet ist. Ausstehende Termine werden beim nächsten Öffnen nachgeholt. Bei einem lokalen Probelauf oder einer offenen Bearbeitung wartet die Prüfung bis zum Schließen des Dialogs.

Projektvorlagen und importierte Projekte übernehmen Workflows pausiert. Prüfe Zielspalten, Personen, Ersttermin und Intervall vor der Aktivierung.
