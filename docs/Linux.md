# ProDo für Linux x86_64

## Omarchy und Arch Linux

Lade das Paket mit der Endung `-x86_64.pkg.tar.zst` aus dem [aktuellen Release](https://github.com/Hubertoink/ProDo/releases/latest) herunter. Öffne ein Terminal im Downloadordner. Ersetze den Dateinamen im Beispiel durch den Namen deines Downloads.

```sh
sudo pacman -U ./prodo-1.7.1-1-x86_64.pkg.tar.zst
```

Starte **ProDo** über den App-Starter oder mit `prodo` im Terminal. Für lokale Boards brauchst du keinen Server. Unter **Profil → Mit Teamserver verbinden** kannst du dich mit der HTTPS-Adresse deiner Installation anmelden.

Das Paket wird lokal installiert. Vergleiche vor der ersten Installation die SHA-256-Prüfsumme mit `SHA256SUMS.txt` im Release. Für spätere Updates kannst du das signierte Repository aktivieren.

```sh
sudo prodo-repo enable
sudo pacman -Syu
```

Bestätige die Einrichtung nur, wenn du dem ProDo-Schlüssel `C9B43627158F6B50F286BA4839DA1D5A69733EB2` vertraust. Er erhält systemweites Vertrauen für pacman. Das Skript sichert die Konfiguration unter `/etc/pacman.conf.before-prodo` und ergänzt am Ende von `/etc/pacman.conf` den Abschnitt `[prodo]`. Pakete und Datenbank müssen signiert sein. Die App startet keine Befehle mit Root-Rechten.

Für Updates genügt anschließend `sudo pacman -Syu`. Ohne Repository kannst du weiterhin das neue Paket über `pacman -U` installieren. Die Deinstallation mit `sudo pacman -R prodo` erhält deine Daten im Home-Verzeichnis. Zum Abschalten des Repositorys entferne den zugehörigen Abschnitt aus der Konfiguration und lösche den Schlüssel mit `sudo pacman-key --delete C9B43627158F6B50F286BA4839DA1D5A69733EB2`.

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
