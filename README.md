# NO LIMITS – City of Crime (Version 0.1)

## Starten (PC)
1. Node.js (ab Version 18) von nodejs.org installieren.
2. Ordner entpacken, Terminal darin öffnen: `node server.js`
3. Browser: http://localhost:3000

Es muss nichts nachinstalliert werden.

## Mit Freunden spielen
- Gleiches WLAN: Freunde öffnen `http://DEINE-IP:3000`. Ohne https geht dort kein Voice-Chat.
- Übers Internet (mit Voice): Den Ordner in ein GitHub-Repository laden und bei einem Node-Hoster
  mit https und WebSockets starten (z. B. Render oder Railway). Startbefehl: `node server.js`.
  Ein `Dockerfile` liegt bei.
- Spielstände liegen in `data/players.json` (Ordner per `DATA_DIR` änderbar). Bei Hostern ohne
  dauerhaften Speicher gehen sie beim Neustart verloren, also ein Volume einbinden.

## Steuerung
WASD/Pfeile, Maus ziehen = Kamera, Shift = rennen, Leertaste = springen/Handbremse,
E = ein-/aussteigen bzw. Auto rufen, P = Handy, Enter = Chat, V = Mikrofon.
Controller: Sticks, RT/LT = Gas/Bremse, A = Sprung, Y = Auto, Start = Handy.

## Drin
3D-Stadt (Hochhäuser, Villen, Vorstadt, Industrie, Park, Strand, Hafen, Berge), Tag/Nacht,
Wetter, Verkehr und Fußgänger, Private Räume (bis 16), Einladungslink, Text- und Voice-Chat,
Fahren mit Schaden und Lackieren, 7 Fahrzeuge, 4 Businesses und 1 Penthouse, Lieferung/Taxi/
Nachtfahrt, Rennen, Level, Charakteranpassung, serverseitiges Geld, Speichern.

## Noch nicht drin
Story und Zwischensequenzen, Entscheidungen, begehbare Innenräume, Boote fahren, Polizei und
Kampf, Fußball/Basketball/Gym/Angeln/Schätze, Tageschallenges, Achievements, Freundesliste über
Räume hinweg, Teams, geteilte Businesses, Mitarbeiter, Tattoos/Gesicht/Körperform,
Inventar. Grafik ist stilisiert, nicht fotorealistisch.

## Bekannte Grenzen
- Positionen kommen vom Client: technisch versierte Mitspieler könnten schummeln.
- Räume leben nur im Arbeitsspeicher. Nach einem Server-Neustart neuen Raum erstellen.
- Voice nutzt nur STUN. In manchen Mobilfunknetzen braucht es zusätzlich einen TURN-Server.
- Zwei Tabs im selben Browser nutzen dasselbe Konto.
