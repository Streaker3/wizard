"""Exportiert ein trainiertes Netz fürs Spiel im Browser: web/models/wizard_ki.json + .bin

    .venv/bin/python export_web_model.py                   # checkpoints/best.pt
    .venv/bin/python export_web_model.py checkpoints/latest.pt
    .venv/bin/python export_web_model.py checkpoints_team/best.pt wizard_team   # Stufe „Unmöglich“
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).parent
LAYERS = ["body.0", "body.2", "body.4", "pi", "v"]


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "checkpoints" / "best.pt"
    ck = torch.load(src, map_location="cpu", weights_only=False)
    oname = sys.argv[2] if len(sys.argv) > 2 else "wizard_ki"
    st = ck["model"]
    out = ROOT / "web" / "models"
    out.mkdir(parents=True, exist_ok=True)
    parts, meta = [], {"layers": [], "iter": ck.get("iter"), "source": src.name}
    for name in LAYERS:
        w = st[f"{name}.weight"].numpy().astype(np.float32)
        b = st[f"{name}.bias"].numpy().astype(np.float32)
        meta["layers"].append({"name": name, "out": int(w.shape[0]), "in": int(w.shape[1])})
        parts += [w.ravel(), b.ravel()]
    blob = np.concatenate(parts).astype("<f4")
    (out / f"{oname}.bin").write_bytes(blob.tobytes())
    (out / f"{oname}.json").write_text(json.dumps(meta, indent=1))
    print(f"exportiert: {src.name} (Iteration {meta['iter']}) → web/models/{oname}.* ({blob.nbytes / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
