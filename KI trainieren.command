#!/bin/zsh
# Doppelklick: KI-Training starten bzw. fortsetzen (8 Stunden). Fenster offen lassen; Ctrl+C stoppt.
cd "$(dirname "$0")"
if [ -f checkpoints/latest.pt ]; then R="--resume"; else R=""; fi
caffeinate -i .venv/bin/python train.py $R --hours 8
