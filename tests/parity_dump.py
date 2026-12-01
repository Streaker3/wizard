"""Erzeugt Spielstände + Beobachtung/Maske/Netzausgabe aus Python für den Abgleich mit dem Browser-Code.
    .venv/bin/python tests/parity_dump.py   →  tests/parity_states.json
"""
import json
import random
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).parent.parent))
from wizard_ki.bots import HeuristicBot  # noqa: E402
from wizard_ki.encode import legal_mask, observe  # noqa: E402
from wizard_ki.engine import Game  # noqa: E402
from wizard_ki.model import PolicyNet  # noqa: E402

ROOT = Path(__file__).parent.parent
rng = random.Random(7)
ck = ROOT / "checkpoints" / "latest.pt"
net = None
if ck.exists():
    st = torch.load(ck, map_location="cpu", weights_only=False)
    net = PolicyNet(hidden=st["hidden"]); net.load_state_dict(st["model"]); net.eval()
out = []
for k in range(120):
    n = rng.choice((3, 4, 5, 6))
    g = Game(n, seed=rng.randrange(1 << 30), pm1=rng.random() < 0.3, zfrei=rng.random() < 0.3)
    bot = HeuristicBot(seed=k)
    stop = rng.randrange(40, 600)
    s = 0
    while g.phase != "over" and s < stop:
        g.step(bot.act(g)); s += 1
    if g.phase == "over":
        continue
    p = g.to_act
    o = observe(g); m = legal_mask(g)
    item = {"G": {
        "n": g.n, "hands": g.hands, "played": g.played, "trumpCard": g.trump_card, "trump": g.trump, "phase": g.phase,
        "trick": [{"p": q, "c": c} for q, c in g.trick], "bids": g.bids, "won": g.won, "scores": g.scores,
        "voids": g.voids, "dealer": g.dealer, "toAct": g.to_act, "round": g.round, "rounds": g.rounds, "trickNo": g.trick_no,
        "opts": {"pm1": g.pm1, "zfrei": g.zfrei, "hellsehen": False, "verdeckt": False, "geheim": False}},
        "p": p, "obs": o.tolist(), "mask": m.astype(int).tolist()}
    if net is not None:
        with torch.no_grad():
            lg, v = net(torch.from_numpy(o)[None], torch.from_numpy(m)[None])
        item["logits"] = [float(x) if x > -1e8 else None for x in lg[0]]
        item["value"] = float(v[0])
    out.append(item)
(ROOT / "tests" / "parity_states.json").write_text(json.dumps(out))
print(f"{len(out)} Spielstände geschrieben{' (mit Netzausgabe)' if net else ''}")
