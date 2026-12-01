# Bild-Prompts für die Wizard-Karten

Den kompletten Inhalt einer JSON-Datei aus `bild_prompts/` fügst du als Prompt in dein Bild-Tool ein.

## Grundidee

Die Bilder sind **nur das Artwork**: randlos, ohne Rahmen, ohne Zahlen, ohne Text.
Rahmen, Zahl, Farbsymbol und Namensband legt das Spiel selbst darüber. Darum gilt:

- Zahlen verunglücken nie, und alle 60 Karten sehen einheitlich aus.
- Wir brauchen nur wenige Bilder statt 60 (siehe Bildliste unten).
- Die Ecke oben links und der untere Rand bleiben im Bild ruhig, dort sitzen Zahl und Name.

## Schritt 1: Stil finden

In `bild_prompts/` liegen vier Stiltests. Alle zeigen **dasselbe Motiv** (einen alten Zauberer im
Steinkreis) und dieselbe Farbwelt (Indigo, Mitternachtsblau, Fast-Schwarz, Gold, ein Hauch Violett).
Sie unterscheiden sich nur im **Material**, mit dem das Bild „von Hand“ gemacht wurde:

| Datei | Material | Typische „Fehler“, die echt wirken |
|---|---|---|
| `stiltest_A_oelgemaelde.json` | Ölbild auf Leinwand, abfotografiert | Pinselspuren, dicke Farbe im Licht, Leinwand scheint durch, Vorzeichnung am Rand |
| `stiltest_B_gouache_skizzenbuch.json` | Gouache und Tusche auf dunklem Papier | Bleistiftlinien sichtbar, ungleichmäßiger Farbauftrag, Papierfasern |
| `stiltest_C_linoldruck.json` | Linoldruck mit Goldfarbe | Farbschichten leicht verrutscht, fleckige Druckfarbe, Schnitzspuren |
| `stiltest_D_radierung_aquarell.json` | Kolorierte Radierung wie ein altes Buch | Schraffuren, Aquarell über den Linien, vergilbtes Papier mit Stockflecken |

So wirken die Bilder menschengemacht:
- **Echtes Material benennen** (Öl, Gouache, Linoldruck) statt „digital art“, und „gescannt/abfotografiert“ dazuschreiben.
- **Fehler ausdrücklich verlangen**: Vorzeichnung, verrutschte Farben, unfertige Stellen, Staub im Scan.
- **Ruhige Motive** statt Kinoplakat: keine Heldenpose, nicht perfekt mittig, Blick nicht in die Kamera.
- **Typische KI-Merkmale verbieten** (siehe `negative_prompt`): Hochglanz, HDR, Lichtstrahlen, Bokeh, perfekte Symmetrie, übertriebene Details.

Mach von jedem 2–3 Bilder. Mischen geht auch, z. B. „Ölbild, aber mit der Vorzeichnung aus B“.

## Stil: Pixel-Art (aktuell)

Das Spiel ist jetzt im Pixel-Look. **Jedes Bild wird im Spiel automatisch in Pixel-Art umgerechnet**:
auf eine kleine Auflösung verkleinert und auf eine feste Palette mit Pixelmuster gebracht (`web/js/pixelart.js`).
Deshalb passen deine fertigen Linoldrucke weiterhin – sie werden einfach mit verpixelt.

Die Prompts verlangen jetzt direkt Pixel-Art in genau dieser Palette (Menschen Blau, Elfen Grün, Zwerge Rot,
Riesen Ocker, Gold nur für Magie). Das lohnt sich vor allem für die noch fehlenden Bilder: Echte Pixel-Art
behält nach dem Umrechnen klarere Umrisse und Gesichter als ein verkleinertes Gemälde.

**Pixelgröße:** Die Karten-Prompts verlangen genau **54×81 Pixel** (das entspricht der Einstellung „Grob“ im Spiel,
jedes Pixel ist im Bild ca. 19×19 echte Pixel groß), die Profilbilder **40×40 Pixel**. So passen Bild und Spiel 1:1
zusammen. Im Spiel ist „Grob“ jetzt voreingestellt (⚙️ → „Pixelgröße der Bilder“).

**Anker-Bild:** Das erste Pixel-Bild, das dir gefällt. Gib es bei jedem weiteren Bild als Referenz mit und schreib davor:
*„Use the attached image as the style reference: match its pixel size, outline style, dithering and palette exactly.“*

## Die 13 Bilder

| Prompt-Datei | Wird zu |
|---|---|
| `volk_menschen.json` | alle 13 blauen Zahlenkarten (Ritter mit Banner) |
| `volk_elfen.json` | alle 13 grünen Zahlenkarten (Bogenschützin im Wald) |
| `volk_zwerge.json` | alle 13 roten Zahlenkarten (Schmied am Amboss) |
| `volk_riesen.json` | alle 13 gelben Zahlenkarten (Steinriese im Tal) |
| `zauberer_menschen.json` | ✅ fertig (Linoldruck, wird verpixelt) |
| `zauberer_elfen.json`, `zauberer_zwerge.json`, `zauberer_riesen.json` | die anderen drei Zauberer |
| `narr_menschen.json`, `narr_elfen.json`, `narr_zwerge.json`, `narr_riesen.json` | die vier Narren |
| `rueckseite.json` | alle Kartenrückseiten |

## Profilbilder (6)

| Prompt-Datei | Figur |
|---|---|
| `avatar_du.json` | du: junger Zauberlehrling mit zu großem, schiefem Spitzhut |
| `avatar_berta.json` | Berta: alte Kräuterhexe mit Dutt, Brille auf der Nasenspitze |
| `avatar_konrad.json` | Konrad: schlaksiger Ritter mit Walross-Schnurrbart und schiefem Helm |
| `avatar_hilde.json` | Hilde: Schildmaid mit abstehenden blonden Zöpfen und Flügelhelm |
| `avatar_gustav.json` | Gustav: dicker Alchemist mit Monokel und Trank hinterm Ohr |
| `avatar_merlin.json` | Merlin: uralter Zauberer mit weißem Bart (6. Spieler) |

Speichern wie die Karten: `bild_prompts/Bilder/avatar_berta.png` usw., dann `Bilder einbauen.command`.
Fehlt ein neues Profilbild, nimmt das Spiel weiter das alte.

## Bilder ins Spiel holen

1. Bild als PNG in `bild_prompts/Bilder/` speichern, **Dateiname = Name des Prompts** (z. B. `volk_elfen.png`).
2. Doppelklick auf `Bilder einbauen.command` (oder `python3 bilder_einbauen.py`).
   Das verkleinert die Bilder fürs Web und zeigt an, welche noch fehlen.
3. Spielseite neu laden. Fehlende Bilder zeigt das Spiel als gepixelte Ersatzgrafik (Symbol der Farbe).

Später erweiterbar: mehrere Motive pro Farbe (z. B. Volk / Krieger / Herrscher nach Kartenwert).
