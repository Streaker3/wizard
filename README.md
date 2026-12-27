# Wizard

Das Stich-Vorhersage-Kartenspiel im Browser, nach den **offiziellen Regeln** der AMIGO-Anleitung,
mit Computergegnern in drei Stufen. Aufbau und Optik wie beim Projekt „Kuhhandel KI“.

> Inoffizielles Fan-Projekt, nicht verbunden mit AMIGO. „Wizard“ ist ein Spiel von Ken Fisher, erschienen bei AMIGO.
> Die Kartenbilder sind eigene Zeichnungen (SVG).

## Spielen

Doppelklick auf `Wizard starten.command` oder

```bash
python3 server.py        # -> http://localhost:8766
```

Das Spiel läuft komplett im Browser. Der Spielstand wird im Browser gespeichert, nach dem Neuladen kann man weiterspielen.

- 3–6 Spieler (du + 2–5 Computergegner), Gegnerstärke Leicht (Faustregeln) / Mittel (Simulation) / Schwer (trainierte KI)
  / Unmöglich (alle KIs als Team gegen dich: die KI mit den meisten Punkten ist Kapitän und spielt wie Schwer, gemittelt über alle 24 Farb-Vertauschungen (`NN.decideAveraged`, Messung: `tests/eval_farben.js`) und denkt voraus (seine bis zu vier besten Karten werden mit ausgelosten Händen vom Netz zu Ende gespielt, `NETSIM` in `ai.js`: +50 Punkte Vorsprung, 82 + 61 Partien; bei den Helfern brachte das nichts), die anderen
  wählen per Simulation den Zug mit dem größten Vorsprung des Kapitäns vor dir – ohne deine Karten zu sehen).
  Ein trainiertes Team-Netz (`train_team.py`, Export als `wizard_team`) würde automatisch genutzt, war im Test aber schwächer.
- Varianten aus der offiziellen Anleitung: **Plus/minus Eins**, **Hellsehen**
- Block der Wahrheit (Taste `B`), Spielverlauf, Regeln, letzter Stich, Tempo, Ton
- 💡 „Was würde die KI tun?“ zeigt die Ansage bzw. Karte der starken KI
- **Trainingsmodus (geheim):** 5× schnell aufs Wizard-Logo tippen → Farbwelle, Lila und Gold tauschen. Jede Ansage und
  Karte wird erst nach dem KI-Vergleich ausgeführt: Karten-Rechnung (Faustregel), Simulation (Ø Punkte je Möglichkeit),
  trainierte KI, Begründung – dann eigene Wahl oder KI-Wahl nehmen. Am Ende ein Trainings-Kasten. Code: `web/js/train.js`
- **Klang:** `web/js/sound.js` – Effekte und interaktive Musik, alles per WebAudio erzeugt. Die Musik wird mit jeder
  Runde voller, wechselt bei knapper Lage nach Moll (Herzschlag-Bass), dämpft bei verlorener Ansage, gespielte Karten
  erklingen als Töne im Takt. Zum Reinhören: `web/music-test.html`
- Handy hochkant hat eine eigene Anordnung

## Regeln (Kurzfassung)

- 60 Karten: Menschen (blau), Elfen (grün), Zwerge (rot), Riesen (gelb) mit 1–13, dazu 4 Zauberer und 4 Narren.
- Runde 1 eine Karte je Spieler, dann jede Runde eine mehr: 3 Spieler 20 Runden, 4 → 15, 5 → 12, 6 → 10.
- Oberste Restkarte bestimmt Trumpf. Narr = kein Trumpf, Zauberer = Geber wählt (nachdem er seine Karten gesehen hat),
  letzte Runde kein Trumpf.
- Ansage reihum ab links vom Geber; der linke Nachbar des Gebers spielt aus.
- Bedienpflicht; Zauberer und Narr dürfen immer gespielt werden. Zauberer eröffnet → alles frei.
  Narr eröffnet → die nächste Farbkarte bestimmt die Farbe.
- Stich: erster Zauberer, sonst höchster Trumpf, sonst höchste Karte der ausgespielten Farbe; nur Narren → erster Narr.
- Punkte: richtig = 20 + 10 je Stich, falsch = −10 je Stich Abweichung. Gleichstand = geteilter Sieg.

## Aufbau

| Datei | Inhalt |
|---|---|
| `web/js/engine.js` | Regel-Engine (auch in Node nutzbar) |
| `web/js/ai.js` | Computergegner: Faustregeln + Monte-Carlo-Simulation (verdeckte Karten werden passend ausgelost, Runde wird zu Ende gespielt) |
| `web/js/cards.js` | Kartenbilder |
| `web/app.js`, `index.html`, `style.css` | Oberfläche, Animationen, Spielleitung, Speichern |

## Tests

```bash
node tests/test_rules.js        # Regeltests + komplette Partien 3–6 Spieler
node tests/test_rules.js 40     # zusätzlich 40 Partien KI gegen KI (Stärkevergleich)
```

## Trainierte KI (Stufe „Schwer“)

Zusätzlich zu den rechnenden Gegnern gibt es eine per Reinforcement Learning trainierte KI (PPO mit Selbstspiel,
älteren Versionen als Liga und Faustregel-Gegnern), aufgebaut wie bei Kuhhandel KI.

| Teil | Datei |
|---|---|
| Regeln in Python (gleich wie `web/js/engine.js`) | `wizard_ki/engine.py` |
| Beobachtung + Aktionen (gleich wie `web/js/nn.js`) | `wizard_ki/encode.py` |
| Netz, Faustregel-Gegner | `wizard_ki/model.py`, `wizard_ki/bots.py` |
| Training | `train.py` (Verlauf: `runs/log.csv`, Checkpoints: `checkpoints/`) |
| Netz im Browser | `web/js/nn.js`, Export: `export_web_model.py` → `web/models/wizard_ki.*` |

- **Trainieren:** Doppelklick auf `KI trainieren.command` (8 Stunden, setzt automatisch fort) oder
  `.venv/bin/python train.py --resume --hours 8`
- **Testen + ins Spiel übernehmen:** Doppelklick auf `KI testen.command` (exportiert `best.pt`, spielt 40 Partien gegen „Mittel“)
- **Belohnung:** Rundenpunkte / 100 plus 2 für den Sieg. „best.pt“ = höchste Siegquote gegen „Mittel“ (Messung alle 50 Iterationen).
- **Abgleich Python ↔ Browser:** `.venv/bin/python tests/parity_dump.py && .venv/bin/python export_web_model.py checkpoints/latest.pt && node tests/parity_check.js`

## Mit Freunden

Über „Mit Freunden“ spielt jeder am eigenen Handy. Die Partie führt ein kleiner Server (Projekt `Spiele-Server`, Cloudflare), der auch fehlende Plätze mit der KI füllt. In `web/app.js` steckt nur der Anschluss (`MP`, `mpAdapter`); `web/js/freunde.js` und `web/js/qr.js` sind Kopien aus `Spiele-Server/browser`. Nach Änderungen an Regeln oder KI muss auch der Server neu hochgeladen werden.
