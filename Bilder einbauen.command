#!/bin/zsh
# Doppelklick: Bilder aus bild_prompts/Bilder ins Spiel übernehmen. Danach die Spielseite neu laden.
cd "$(dirname "$0")"
python3 bilder_einbauen.py
echo ""
read "?Fertig – Enter drücken zum Schließen."
