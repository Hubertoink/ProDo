## ProDo {version}

**[Windows-Setup]({base}ProDo-{version}-Setup-x64.exe)** · **[Omarchy und Arch Linux]({base}prodo-{version}-1-x86_64.pkg.tar.zst)** · **[Linux AppImage]({base}ProDo-{version}-x86_64.AppImage)**

## Änderungen

- Team-Admins können im Browser unter „Einstellungen → OpenAI & Bildersuche“ je einen Schlüssel für OpenAI und Pexafy verschlüsselt für das Team speichern. Mitglieder brauchen keinen eigenen Schlüssel. Gäste bleiben ausgeschlossen. Die Desktop-App nutzt den Teamzugang, wenn kein eigener Schlüssel eingerichtet ist. Bisherige Sitzungsschlüssel müssen einmal für das Team eingetragen werden.
- Über die drei Punkte neben einem Board in der Seitenleiste oder oben im geöffneten Board kannst du einzelne Kanban-Boards und To-do-Listen archivieren. Das Projekt bleibt aktiv.
- Im Archiv findest du das Board über seinen Namen oder den Projektnamen. „Wiederherstellen“ öffnet es wieder im ursprünglichen Projekt. Karten, Spalten, Anhänge und Abhängigkeiten bleiben erhalten.
- Archivierte Boards pausieren ihre Workflows. Sie erscheinen nicht mehr in der Aufgabensuche, in „Meine Aufgaben“ oder als Ziel beim Verschieben von Karten. Änderungen werden im Team synchronisiert.

## Update von 1.5, 1.6 oder 1.7.0

Für dauerhafte Teamzugänge muss der Betreiber einmalig `PRODO_PROVIDER_KEY` für den App-Dienst einrichten. [Anleitung](https://github.com/Hubertoink/ProDo/blob/v{version}/docs/Betrieb.md#api-schlüssel-für-teams)

Aktualisiere den Teamserver und alle Desktop-Clients vor dem Archivieren. Ältere Clients zeigen archivierte Boards weiterhin als aktiv an.

Unter Windows und im AppImage öffne **Einstellungen → Nach Updates suchen**. Schließe vor der Installation den MCP-Adapter. Auf Omarchy und Arch Linux mit aktiviertem ProDo-Repository genügt `sudo pacman -Syu`.

Aktualisiere auch den Teamserver, damit alle neuen Funktionen im Browser verfügbar sind. Sichere zuerst die Daten. Nach erfolgreichem Abschluss des Release-Workflows kannst du `ghcr.io/hubertoink/prodo:latest` und `ghcr.io/hubertoink/prodo-backup:latest` neu abrufen. Für eine feste Version verwende bei beiden Images den Tag `{version}`. [Anleitung für Mittwald](https://github.com/Hubertoink/ProDo/blob/v{version}/docs/Betrieb.md)

Die offizielle Desktop-Version verwendet den regulären ProDo-Datenordner. Die getrennten lokalen Testdaten der Betaversionen bleiben in ihrem eigenen Ordner.

## Erstinstallation oder Wechsel von 1.4

Die Update-Funktion ist ab 1.5 enthalten. Schließe ProDo und den MCP-Adapter vor der ersten manuellen Installation. Sichere deine lokalen Daten. Tauri-Signaturen dienen der Update-Prüfung. Das Windows-Setup hat keine Authenticode-Signatur.

### Omarchy und Arch Linux

Lade das Arch-Paket herunter und prüfe die [Prüfsumme]({base}SHA256SUMS.txt). Führe im Downloadordner diese Befehle aus.

```sh
sudo pacman -U ./prodo-{version}-1-x86_64.pkg.tar.zst
sudo prodo-repo enable
```

Der zweite Befehl ist optional. Er fügt das ProDo-Repository hinzu und markiert den Signaturschlüssel mit dem Fingerabdruck `C9B43627158F6B50F286BA4839DA1D5A69733EB2` für pacman systemweit als vertrauenswürdig. Danach erhältst du Updates mit `sudo pacman -Syu`. [Anleitung für Linux](https://github.com/Hubertoink/ProDo/blob/v{version}/docs/Linux.md)

### AppImage

```sh
chmod +x ProDo-{version}-x86_64.AppImage
./ProDo-{version}-x86_64.AppImage
```

Speichere das AppImage in einem beschreibbaren Ordner. Ohne FUSE kannst du es mit `--appimage-extract-and-run` starten.

### Weitere Downloads

- [Windows-ZIP]({base}ProDo-{version}-Windows-x64.zip) zum Entpacken. Das erste integrierte Update installiert ProDo für das aktuelle Windows-Konto.
- [Teamserver für Docker]({base}ProDo-{version}-Server.zip) mit kontrolliertem Update und Sicherung. [Betriebsanleitung](https://github.com/Hubertoink/ProDo/blob/v{version}/docs/Betrieb.md)
- [Prüfsummen]({base}SHA256SUMS.txt) und [Quellstand](https://github.com/Hubertoink/ProDo/commit/{sha}). Die übrigen Dateien sind für den Updater und die Paketverwaltung bestimmt.
