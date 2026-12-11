# Zefix Team – Website

Website für das Zefix Team mit Neuigkeiten, Datum und Bildergalerie.

## Rollen

| Rolle      | Login            | News, Bilder, Videos ansehen | Neuigkeiten schreiben | Bilder/Videos/Musik hochladen | Dateien hochladen | Team-Chat | Gruppen | Gruppen anlegen | In Gruppe einladen | Benutzer verwalten |
|------------|------------------|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|---|
| **Admin**  | User-ID + PIN    | ✅ | ✅ | ✅ | ✅ | ✅ schreiben | alle, schreiben | ✅ | ✅ | ✅ |
| **Team**   | User-ID + PIN    | ✅ | ❌ | ✅ | ✅ | ✅ schreiben | eigene, schreiben | ❌ | ✅ (nur eigene Gruppen) | nur Kinder anlegen |
| **Kind**   | User-ID + PIN (nur für Gruppen nötig) | ✅ (auch ohne Login) | ❌ | ❌ | ❌ | ❌ | eingeladene, **nur lesen** | ❌ | ❌ | ❌ |

- Admins legen neue Benutzer an (User-ID, Name, PIN, Rolle), ändern Rollen, setzen neue PINs und löschen Benutzer.
- Admin und Team können ihre eigene PIN unter „Mein Konto“ ändern.
- **Neuigkeiten schreibt nur der Admin.** Beiträge haben Titel, **Datum**, Text und ein **Bild** (PNG/JPG/GIF/WEBP, max. 5 MB).
- **Bilder:** Admin und Team laden unter „Bilder“ Fotos direkt hoch – auch mehrere auf einmal, mit Titel und Datum. Große Handy-Fotos werden automatisch auf max. 2000 Pixel verkleinert. Bilder aus Neuigkeiten erscheinen dort ebenfalls. Alle (auch Kinder) können sie ansehen, Klick = groß.
- **Videos:** Admin und Team laden Videos hoch (MP4, WEBM, MOV – max. 200 MB) oder fügen einen YouTube-Link ein. Alle (auch Kinder) können sie ansehen. YouTube wird erst nach Klick und über youtube-nocookie.com geladen.
- **Mentor*innen:** eigene Seite mit Foto (oder bunten Initialen), Name, Schwerpunkt und kurzem Text. Eintragen, bearbeiten und löschen dürfen **Admin und Team**; Kinder haben dort keine Rechte und sehen die Seite nur an (auch ohne Login).
- **Dateien:** **Admin und Team** laden Dateien hoch (max. 100 MB, auch mehrere auf einmal), ändern und löschen sie. **Kinder** dürfen Dateien nur herunterladen. **Besucher ohne Login** sehen und laden nur Dateien „für alle“. Pro Datei wird gewählt, wer sie sehen und herunterladen darf: 🌍 alle (auch ohne Login), 👥 nur Eingeloggte (Admin, Team, Kinder) oder 🔒 nur Admin und Team. Der Server prüft das bei jedem Download. Erlaubt sind Dokumente (PDF, Word, Excel, PowerPoint, OpenOffice, TXT, CSV), Bilder, Ton und Video, ZIP sowie Maker-Dateien (STL, OBJ, 3MF, G-Code, DXF, Scratch SB3, Arduino INO, Python, micro:bit HEX) – keine Programme (.exe usw.) und keine Webseiten. Dateien werden immer als Download ausgeliefert und liegen in `data/files/` (nicht öffentlich erreichbar).
- **Spiele:** vier kleine Spiele für alle, auch ohne Login – Technik-Memory, Kabelsalat fangen, Tic-Tac-Toe (gegen den Computer oder zu zweit) und Zahlen raten. Die Spiele laufen nur im Browser; Rekorde werden nur auf dem jeweiligen Gerät gespeichert (nicht auf dem Server).
- **Wetter:** Oben bei den Neuigkeiten: aktuelles Wetter und 5-Tage-Vorhersage (für alle sichtbar). Daten von [Open-Meteo](https://open-meteo.com) – kostenlos, ohne Anmeldung. Der Server fragt höchstens alle 15 Minuten ab; die Browser der Besucher kontaktieren den Wetterdienst nicht.
- **Musik:** Admin und Team laden **nur MP3- und WAV-Dateien** hoch (max. 100 MB, auch mehrere auf einmal). Der Server prüft dabei auch den Dateiinhalt, nicht nur die Endung. Alle (auch Kinder ohne Login) können zuhören – mit Player-Leiste unten (Play/Pause, vor/zurück, Spulen, Lautstärke), die beim Seitenwechsel weiterläuft.
- **Chat & Gruppen:**
  - *Team-Chat*: nur Admin und Team.
  - *Gruppen*: nur der Admin legt sie an, benennt sie um oder löscht sie.
  - Admin und Team laden Team-Mitglieder und Kinder in Gruppen ein – direkt im Einladen-Fenster kann auch ein neuer Kinder-Login angelegt werden.
  - Schreiben dürfen nur Admin und Team. Kinder lesen in ihren Gruppen mit.
  - Eigene Nachrichten kann man löschen, Admins alle. Pro Chat werden die letzten 500 Nachrichten aufgehoben.
- **Post (interne Nachrichten):**
  - Wie E-Mail, aber nur innerhalb der Website – es werden keine echten E-Mails verschickt.
  - Admin und Team schreiben an einzelne Personen, „Alle Team“, „Alle Kinder“ oder ganze Gruppen und können antworten.
  - Kinder bekommen Nachrichten in ihren Posteingang und lesen sie, schreiben aber selbst keine.
  - Ungelesene Nachrichten werden im Menü als Zahl angezeigt. Jeder kann Nachrichten aus seinem Postfach löschen.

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

Wetter-Ort ändern (Standard: München), z. B. für Traunstein:

```bash
WEATHER_NAME=Traunstein WEATHER_LAT=47.868 WEATHER_LON=12.643 npm start
```

## Daten

Alle Daten liegen im Ordner `data/` (wird nicht ins Git-Repository übernommen):
- `data/db.json` – Benutzer (PINs nur verschlüsselt/gehasht), Beiträge, Bilder, Videos, Musik, Mentor*innen, Gruppen, Chat, Post und Infos zu den Dateien
- `data/files/` – die hochgeladenen Dateien der Dateien-Seite (nicht öffentlich, Download nur über den Server mit Rechteprüfung)
- `data/uploads/` – hochgeladene Bilder, Videos und Musik

Für ein Backup einfach den Ordner `data/` kopieren.

## Sicherheit

- PINs werden mit scrypt gehasht gespeichert, nie im Klartext.
- Nach 5 falschen PIN-Eingaben wird der Login für 10 Minuten gesperrt.
- Sitzung per HttpOnly-Cookie, läuft nach 8 Stunden ab.
- Im Internet bitte nur hinter HTTPS betreiben (z. B. mit einem Reverse Proxy wie Caddy oder nginx).

## Schrift

Die Schrift **Nunito** liegt in `public/fonts/` und wird direkt vom eigenen Server geladen (keine Verbindung zu Google). Lizenz: SIL Open Font License 1.1.
