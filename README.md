# Zefix Team – Website

Website für das Zefix Team mit Neuigkeiten, Datum und Bildergalerie.

## Rollen

| Rolle      | Login                | Ansehen (News, Bilder, Videos) | Bearbeiten / Hochladen | Chat | Benutzer verwalten |
|------------|----------------------|:------:|:------:|:----:|:------------------:|
| **Admin**  | User-ID + PIN        | ✅     | ✅     | ✅   | ✅                 |
| **Team**   | User-ID + PIN        | ✅     | ✅     | ✅   | ❌                 |
| **Kinder** | kein Login nötig     | ✅     | ❌     | ❌   | ❌                 |

- Admins legen neue Benutzer an (User-ID, Name, PIN, Rolle), ändern Rollen, setzen neue PINs und löschen Benutzer.
- Admin und Team können ihre eigene PIN unter „Mein Konto“ ändern.
- Beiträge haben Titel, **Datum**, Text und ein **Bild** (PNG/JPG/GIF/WEBP, max. 5 MB).
- Alle Bilder erscheinen zusätzlich unter „Bilder“ als Galerie (Klick = groß).
- **Videos:** Admin und Team laden Videos hoch (MP4, WEBM, MOV – max. 200 MB) oder fügen einen YouTube-Link ein. Alle (auch Kinder) können sie ansehen. YouTube wird erst nach Klick und über youtube-nocookie.com geladen.
- **Team-Chat:** nur für eingeloggte Admins und Team-Mitglieder. Jeder kann eigene Nachrichten löschen, Admins alle. Die letzten 500 Nachrichten werden aufgehoben.

## Starten

Benötigt nur [Node.js](https://nodejs.org) ab Version 18 – keine weiteren Pakete.

```bash
npm start
```

Dann im Browser öffnen: http://localhost:3000

Beim ersten Start wird ein Admin angelegt: **User-ID `admin`, PIN `1234`**.
Bitte die PIN sofort unter „Mein Konto“ ändern – oder schon beim ersten Start eine eigene setzen:

```bash
ADMIN_PIN=9876 npm start
```

Port ändern: `PORT=8080 npm start`

## Daten

Alle Daten liegen im Ordner `data/` (wird nicht ins Git-Repository übernommen):
- `data/db.json` – Benutzer (PINs nur verschlüsselt/gehasht), Beiträge, Videos und Chat
- `data/uploads/` – hochgeladene Bilder und Videos

Für ein Backup einfach den Ordner `data/` kopieren.

## Sicherheit

- PINs werden mit scrypt gehasht gespeichert, nie im Klartext.
- Nach 5 falschen PIN-Eingaben wird der Login für 10 Minuten gesperrt.
- Sitzung per HttpOnly-Cookie, läuft nach 8 Stunden ab.
- Im Internet bitte nur hinter HTTPS betreiben (z. B. mit einem Reverse Proxy wie Caddy oder nginx).
