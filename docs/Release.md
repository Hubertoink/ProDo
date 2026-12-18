## ProDo {version}

**[Windows-Setup]({base}ProDo-{version}-Setup-x64.exe)** · **[Omarchy und Arch Linux]({base}prodo-{version}-1-x86_64.pkg.tar.zst)** · **[Linux AppImage]({base}ProDo-{version}-x86_64.AppImage)**

## Änderungen

- Mit Rechtsklick oder Umschalt + F10 kannst du Karten bearbeiten, duplizieren, dir zuweisen, abhaken, wieder öffnen oder archivieren.
- Unter „Verschieben“ wählst du ein Board im selben Projekt, die Spalte und die Position. Kommentare, Anhänge und Abhängigkeiten bleiben erhalten. Auf Wunsch öffnet ProDo das Zielboard.
- OpenAI, Pexafy und Pexels nutzen in der Windows-App die Proxy- und Zertifikatseinstellungen von Windows. Bei Bedarf kannst du einen festen HTTP-Proxy hinterlegen.
- Unter Einstellungen → OpenAI & Bildersuche kannst du das Netzwerk ohne API-Schlüssel und Projektdaten testen. Gespeicherte Zugänge prüfst du separat über die Modellliste oder eine Bildsuche.

## Update von 1.5.0

Unter Windows und im AppImage öffne **Einstellungen → Nach Updates suchen**. Schließe vor der Installation den MCP-Adapter. Auf Omarchy und Arch Linux mit aktiviertem ProDo-Repository genügt `sudo pacman -Syu`.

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
