# Stadtbaron 3D – Lüdenscheid-Edition

Ein 3D-Brettspiel über Grundstücke, Häuser und Mieten – mit Straßen aus Lüdenscheid.
Läuft komplett im Browser (Three.js), auch online mit Freunden.

## Spielen

- **An einem Gerät:** 2–6 Spieler, Menschen und/oder Computer, jeder wählt seinen Sitzplatz und seine Spielfigur.
- **Spielfiguren** (Lüdenscheider Originale, immer in der Spielerfarbe): 🎩 Onkel Willi (mit Hut, Mantel und Zigarre wie die
  Bronze am Sternplatz), 🐕 Hund Felix, 🗼 Phänomenta-Turm, 💡 Glühbirne (Stadt des Lichts), 🌉 Rahmedetalbrücke und
  🛁 Herr Müller-Lüdenscheid in der Badewanne mit Quietscheente. Auswahl im Startbildschirm bzw. in der Online-Lobby.
- **Online-Lobby:** „Neue Lobby erstellen“ → Code oder Link an Freunde schicken → Freunde treten bei → Gastgeber startet.
  Der Browser des Gastgebers führt das Spiel, die anderen verbinden sich direkt (WebRTC über PeerJS).
  Der Gastgeber muss das Fenster bis zum Spielende offen lassen.

- **📺 Gameshow-Modus:** In der Online-Lobby „Gameshow-Modus“ anhaken. Der Bildschirm des Gastgebers (z. B. ein Laptop am
  Fernseher) zeigt dann nur das Spielbrett, die Kamera wechselt zu jedem Spieler am Zug. Beim Ziehen fährt sie nah
  an die Figur heran und verfolgt sie von oben, bis sie steht – danach geht es zurück zur Übersicht. Mit 🎥 oben rechts lässt sich
  die automatische Kameraführung abschalten (dann bleibt die Ansicht, wie man sie dreht und zoomt). Alle Spieler scannen den QR-Code
  (oder geben den Code ein) und steuern ihre Züge mit dem Handy: würfeln, kaufen, bieten, Karte durchziehen, bauen, handeln.
  Das Handy zeigt Kontostand, Grundstücke und die letzten Ereignisse – kein 3D, das schont den Akku.

## Lokal starten

Doppelklick auf `Start.bat` (benötigt [Node.js](https://nodejs.org)), oder:

```
node server.js
```

Dann http://localhost:8080 öffnen.

## Auf GitHub Pages veröffentlichen

1. Auf github.com ein neues **öffentliches** Repository anlegen (z. B. `stadtbaron`).
2. „Add file“ → „Upload files“ → alle Dateien dieses Ordners hineinziehen (`index.html`, `style.css` und alle `.js`-Dateien;
   es gibt keine Unterordner) → „Commit changes“.
3. Im Repository: **Settings → Pages → Build and deployment → Source: „Deploy from a branch“**, Branch `main`, Ordner `/ (root)` → Save.
4. Nach 1–2 Minuten ist das Spiel erreichbar unter `https://DEIN-NAME.github.io/stadtbaron/`.
   Beitrittslinks sehen dann so aus: `https://DEIN-NAME.github.io/stadtbaron/?lobby=ABCDE`.

## Hinweise

- Online-Spiele brauchen eine Internetverbindung; die Verbindungsvermittlung läuft über den kostenlosen PeerJS-Server.
  In sehr restriktiven Netzwerken (manche Firmen-/Schul-WLANs) kann die direkte Verbindung scheitern.
- Verliert ein Mitspieler die Verbindung, übernimmt ein Computer seine Figur – bis er wieder beitritt.
  Nach einem Neuladen oder Verbindungsabbruch verbindet sich der Mitspieler automatisch neu (gleicher Browser).
- Das Spiel wird zu Beginn jedes Zuges automatisch im Browser gespeichert. Im Startbildschirm erscheint dann
  „Fortsetzen“. Online-Spiele startet der Gastgeber so unter demselben Code neu; die Mitspieler kommen von selbst zurück.
- Läuft auch auf Handy und Tablet (Hoch- und Querformat): ein Finger dreht die Ansicht, zwei Finger zoomen und verschieben,
  Felder antippen zeigt Details, die Kreditkarte wird mit dem Finger durchgezogen. Tipp: Seite zum Startbildschirm hinzufügen
  („Zum Home-Bildschirm“), dann startet das Spiel ohne Browserleiste.
- Soundeffekte und Hintergrundmusik werden live im Browser erzeugt (keine Audiodateien). Lautstärke und Stummschaltung
  über 🔊 oben rechts; die Einstellung wird gespeichert.
- „Stadt des Lichts“: Mit ☀️/🌙/🌗 oben rechts zwischen Tag, Nacht und automatischem Tag-Nacht-Wechsel umschalten.
  Nachts leuchten die Fenster der Häuser und Hotels.
- Häuser und Hotels sehen je nach Stadtteil anders aus (Fachwerk, Schiefer, Backstein, Glas …). Auf vier Feldern stehen
  statt Hotels Wahrzeichen: Parktheater, Christuskirche, Nattenberg-Stadion (mit Flutlicht), Klinikum Hellersen
  (mit Hubschrauberlandeplatz), Phänomenta-Turm, Rathaus mit Uhrturm und Stern-Center.
- Bauen: Im Verwalten-Dialog erst alle gewünschten Häuser/Hotels mit „+“ in den Bauplan legen (↺ nimmt eins zurück),
  dann mit „💳 … bezahlen“ einmal die Karte über die Gesamtsumme ziehen. Bei Häusermangel wird weiterhin einzeln versteigert.
- Stadtpark-Kasse (Hausregel): Das Geld in der Kasse liegt als Geldscheine in der Mitte des Spielbretts.
- Die Würfel werden physikalisch simuliert (cannon-es) und prallen von Figuren, Kartenstapeln und Gebäuden ab.
- Hausregeln (im Startbildschirm bzw. vom Gastgeber in der Lobby einstellbar): Stadtpark-Kasse, doppeltes Gehalt auf START,
  keine Miete aus dem Gefängnis, keine Versteigerungen, Startgeld, Zeitlimit. Bei Zeitablauf gewinnt das höchste Vermögen.
- „⚡ Schnellstart“ (Hausregel, schneller Spielmodus): Zu Beginn werden 25, 50, 75 oder 100 % der Grundstücke gerecht verteilt
  (Auswahl „⚡ Verteilen“ bei den Hausregeln, online entscheidet der Gastgeber; der Rest wird normal gekauft) – jeder bekommt gleich
  viele (±1) mit ähnlichem Gesamtwert, niemand startet mit einer fertigen Farbgruppe, kleine Wertunterschiede gleicht die Bank
  mit Bargeld aus. Danach heißt es tauschen, Gruppen vervollständigen und bauen. Gut kombinierbar mit Zeitlimit.
- „Nur im eigenen Zug“ (Hausregel): Bauen, Hypotheken ablösen und Handel vorschlagen nur, wenn man selbst dran ist.
- „Immer versteigern“ (Hausregel): Freie Grundstücke können nicht direkt gekauft werden, sondern gehen sofort in die Versteigerung.
- Computergegner: Spielstil vorsichtig, normal oder aggressiv (bei den Hausregeln). Die Computer bewerten Farbgruppen nach
  ihrem Mietpotenzial, schlagen selbst Tauschgeschäfte vor (um Gruppen zu vervollständigen) und nehmen nur Angebote an, die
  sich für sie lohnen. Lehnen sie ab, sagen sie, zu welchem Preis sie zustimmen würden. Auf jedes Angebot kann man mit
  „Gegenangebot“ antworten.
- Zugzeit (Hausregel, 30–120 Sekunden): Ein Countdown oben zeigt die Restzeit. Ist sie um, spielt der Computer den Zug
  zu Ende (würfeln, nicht kaufen → Versteigerung, Karte durchziehen, Zug beenden). Antworten auf Handelsangebote und
  Gebote haben dieselbe Frist (dann: ablehnen bzw. aussteigen). Nach einem Pasch gibt es wieder die volle Zeit.
- Am Spielende zeigt eine Statistik Rangliste, Vermögensverlauf, Mieten, Rekorde und die meistbesuchten Felder.
