# ProDo für Linux x86_64

## Omarchy und Arch Linux

Lade die Datei `prodo-1.4.0-1-x86_64.pkg.tar.zst` aus dem [Release 1.4.0](https://github.com/Hubertoink/ProDo/releases/tag/v1.4.0) herunter. Öffne ein Terminal im Downloadordner. Auf einem aktuellen System installierst du das Paket so.

```sh
sudo pacman -U ./prodo-1.4.0-1-x86_64.pkg.tar.zst
```

Starte **ProDo** über den App-Starter oder mit `prodo` im Terminal. Für lokale Boards brauchst du keinen Server. Unter **Profil → Mit Teamserver verbinden** kannst du dich mit der HTTPS-Adresse deiner Installation anmelden.

Das Paket wird lokal installiert. Für spätere Updates lade die neue Paketdatei aus den Releases herunter und verwende erneut `pacman -U`. Mit `sudo pacman -R prodo` entfernst du die Programme. Deine Daten im Home-Verzeichnis bleiben erhalten.

## Daten und Schlüssel

- Die lokale Datenbank liegt unter `$XDG_DATA_HOME/studio.prodo.preview/prodo.sqlite3`, normalerweise in `~/.local/share/studio.prodo.preview/`. Beende ProDo vor einer Sicherung und kopiere den ganzen Ordner.
- Zum Speichern von API-Schlüsseln benötigt ProDo einen entsperrten Secret Service, zum Beispiel GNOME Keyring. Alternativ liest die Desktop-App die Umgebungsvariablen `OPENAI_API_KEY`, `PEXAFY_API_KEY` und `PEXELS_API_KEY` beim Start.
- Für die Dateiauswahl unter Wayland muss ein passendes Desktop-Portal aktiv sein. Bei Grafikproblemen kannst du einmalig `WEBKIT_DISABLE_DMABUF_RENDERER=1 prodo` im Terminal testen.

## MCP

Das Arch-Paket installiert den Leseadapter unter `/usr/bin/prodo-mcp`. Öffne ProDo vor der ersten Nutzung einmal und schließe es anschließend. Für den lokalen Zugriff kannst du diesen Eintrag in deinem MCP-Client verwenden.

```json
{
  "mcpServers": {
    "prodo": {
      "command": "/usr/bin/prodo-mcp",
      "args": ["--local"]
    }
  }
}
```

Bei einer abweichenden Datenbank kannst du den Dateipfad nach `--local` angeben. Für den Zugriff auf den Teamserver siehe [MCP](MCP.md).

## Arch-Paket selbst bauen

Der Build benötigt Rust, Cargo, Node.js mit npm, die üblichen Arch-Bauwerkzeuge aus `base-devel` und die Abhängigkeiten aus [PKGBUILD](../tools/arch/PKGBUILD). Die folgenden Befehle laufen im Projektverzeichnis ohne Root-Rechte.

```sh
npm ci
npm run build
cargo build --locked --release
cargo test --locked --release
node --test tests/mcp.test.cjs
cd tools/arch
makepkg
```

Das Rezept verpackt die beiden fertigen Binärdateien aus `target/release` zusammen mit den Symbolen, dem Desktop-Eintrag, den Lizenzhinweisen und der Dokumentation.
