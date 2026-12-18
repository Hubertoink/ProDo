# MCP für ProDo

`prodo-mcp.exe` arbeitet als stdio-Server. Er nimmt JSON-RPC über Standardeingabe entgegen. Der MCP-Client startet den Prozess. Ein zusätzlicher öffentlicher Port ist nicht nötig.

## Lokal

Beispiel für einen Client mit `mcpServers`-Konfiguration. Den Dateipfad an den Speicherort des entpackten Programms anpassen.

```json
{
  "mcpServers": {
    "prodo": {
      "command": "C:\\ProDo\\dist\\prodo-mcp.exe",
      "args": ["--local"]
    }
  }
}
```

Einmal vorab ProDo öffnen. Der Adapter liest den aktuellen lokalen Bereich direkt aus SQLite, auch wenn gerade ein Team geöffnet ist. Andere lokale Bereiche, die zwischengespeicherte Teamkopie, Kommentare, Bilddaten und Anhänge sind ausgeschlossen. Als optionales weiteres Argument ist ein eigener Pfad zur Datenbank möglich.

## Team

Öffne **Einstellungen → MCP-Zugriff → Leseschlüssel neu erstellen**. Hinterlege den Schlüssel als `PRODO_MCP_TOKEN` in der geschützten Umgebung des MCP-Clients. Durch Neuerstellung oder Widerruf erlischt der vorherige Schlüssel des Kontos. Die Laufzeit beträgt 30 Tage.

```json
{
  "mcpServers": {
    "prodo-team": {
      "command": "C:\\ProDo\\dist\\prodo-mcp.exe",
      "args": ["--team", "https://prodo.example.de"]
    }
  }
}
```

Zum lokalen Test eignet sich `http://127.0.0.1:4781`. Außerhalb des lokalen Rechners verwendet der Adapter HTTPS. Die Berechtigungen werden bei jedem Abruf auf dem Server geprüft.

## Werkzeuge

| Werkzeug | Eingabe | Ausgabe |
| --- | --- | --- |
| `list_boards` | `{}` | Projekte, Boards und Board-IDs |
| `list_cards` | `{"board_id":"…","title":"optional"}` | Nicht archivierte Karten mit Spalte, Frist, Zuständigkeit, Label, Beschreibung, Checkliste und Ergebnis |

Den Adapter nur in vertrauenswürdigen Clients aktivieren. Der Client kann gelesene Inhalte an seinen eigenen KI-Dienst weitergeben. Der Adapter stellt keine Schreibwerkzeuge und keine Verbindung zu fremden MCP-Servern bereit.
