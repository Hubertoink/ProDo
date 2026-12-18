## ProDo {version}

**[Windows-Setup]({base}ProDo-{version}-Setup-x64.exe)** · **[Omarchy und Arch Linux]({base}prodo-{version}-1-x86_64.pkg.tar.zst)** · **[Linux AppImage]({base}ProDo-{version}-x86_64.AppImage)**

## Änderungen

- Das Archiv ist eine eigene Seite mit Suche und Boardfilter. Öffne eine archivierte Karte, um Details, Kommentare und Anhänge vor dem Wiederherstellen anzusehen. Neu archivierte Karten zeigen das Archivierungsdatum.
- Im Profil kannst du lokale Arbeitsbereiche mit dem Papierkorb löschen. Zur Bestätigung gibst du den Namen ein. Teamdaten bleiben erhalten.
- Die Desktop-App kann deine Anmeldung nach einem Neustart aus dem Systemschlüsselbund wiederherstellen. „Auf diesem Gerät angemeldet bleiben“ ist bei der Anmeldung vorausgewählt und lässt sich im Profil ausschalten.
- ProDo unterscheidet eine fehlende oder abgelaufene Anmeldung von einer unterbrochenen Netzwerkverbindung.

## Update von 1.5.0 oder 1.5.1

Unter Windows und im AppImage öffne **Einstellungen → Nach Updates suchen**. Schließe vor der Installation den MCP-Adapter. Auf Omarchy und Arch Linux mit aktiviertem ProDo-Repository genügt `sudo pacman -Syu`.

Wenn deine bisherige Sitzung beim Neustart endet, melde dich einmal erneut an. Die reguläre Sitzung gilt sieben Tage ab Anmeldung. Auf gemeinsam genutzten Geräten solltest du „Auf diesem Gerät angemeldet bleiben“ ausschalten. Browser und Desktop haben getrennte Anmeldungen.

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
