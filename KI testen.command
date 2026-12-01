#!/bin/zsh
# Doppelklick: beste trainierte KI ins Spiel übernehmen und gegen „Mittel“ antreten lassen.
cd "$(dirname "$0")"
.venv/bin/python export_web_model.py checkpoints/best.pt
node tests/eval_nn.js 40 mittel
echo ""
read "?Fertig – Spielseite neu laden, dann ist die neue KI als Stufe „Schwer“ dabei. Enter zum Schließen."
