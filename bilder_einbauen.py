"""Kartenbilder ins Spiel übernehmen:  python3 bilder_einbauen.py

Nimmt die Bilder aus bild_prompts/Bilder/ (Dateiname = Name des Prompts, z. B. volk_elfen.png),
verkleinert sie für das Web (mit dem macOS-Werkzeug sips) nach web/assets/cards/<name>.jpg
und schreibt web/assets/cards/index.json – daran erkennt das Spiel, welche Bilder es gibt.
Fehlende Bilder zeigt das Spiel weiter mit den einfachen Grafiken.

Zahlenkarten (eigenes Motiv je Zahl) liegen in bild_prompts/Zahlenkarten/Bilder/:
  blatt_<volk>_1-9.png   (3×3-Bogen) und blatt_<volk>_10-13.png (2×2-Bogen) werden an den schwarzen
                         Trennlinien zerschnitten; die Einzelbilder landen zur Kontrolle in Bilder/zugeschnitten/.
  zahl_<volk>_<n>.png    einzelnes Bild für eine Karte – hat Vorrang vor dem Bogen (zum Neu-Würfeln).
Fehlt das Bild einer Zahl, zeigt das Spiel das bisherige Volk-Bild.
"""
import os
import re
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
try:
    from PIL import Image
except ImportError:  # Pillow steckt in der Projektumgebung (.venv)
    venv = ROOT / ".venv" / "bin" / "python"
    if venv.exists() and Path(sys.executable).resolve() != venv.resolve() and not os.environ.get("WIZ_NO_VENV"):
        os.environ["WIZ_NO_VENV"] = "1"
        os.execv(str(venv), [str(venv), str(Path(__file__).resolve()), *sys.argv[1:]])
    Image = None

SRC = ROOT / "bild_prompts" / "Bilder"
DST = ROOT / "web" / "assets" / "cards"
VOELKER = ["menschen", "elfen", "zwerge", "riesen"]
NAMES = [f"{k}_{v}" for k in ("volk", "zauberer", "narr") for v in VOELKER] + ["rueckseite"]
AVATARE = [f"avatar_{n}" for n in ("du", "berta", "konrad", "hilde", "gustav", "merlin")]
HINTERGRUND = ["start_hintergrund_quer", "start_hintergrund_hoch"]  # Startbildschirm, volle Größe
BG_DST = ROOT / "web" / "assets" / "bg"
ZSRC = ROOT / "bild_prompts" / "Zahlenkarten" / "Bilder"
ZAHLEN = [f"zahl_{v}_{n}" for v in VOELKER for n in range(1, 14)]
EXTS = (".png", ".jpg", ".jpeg", ".webp")


def find(folder, name):
    return next((folder / f"{name}{e}" for e in EXTS if (folder / f"{name}{e}").exists()), None)


def dark_runs(prof, thr):
    """Zusammenhängende Bereiche, in denen prof (Anteil dunkler Pixel) über thr liegt: [(von, bis), ...]"""
    runs, start = [], None
    for i, v in enumerate(prof + [0]):
        if v >= thr and start is None:
            start = i
        elif v < thr and start is not None:
            runs.append((start, i))
            start = None
    return runs


def splits(prof, parts, size):
    """Grenzen der Felder entlang einer Achse: schwarze Trennlinien suchen, sonst gleichmäßig teilen."""
    runs = dark_runs(prof, 0.93)
    lo = runs[0][1] if runs and runs[0][0] == 0 else 0
    hi = runs[-1][0] if runs and runs[-1][1] == size else size
    edges = [lo]
    for k in range(1, parts):
        guess = lo + (hi - lo) * k / parts
        near = [r for r in runs if abs((r[0] + r[1]) / 2 - guess) < (hi - lo) * 0.08 and r[0] > lo and r[1] < hi]
        if near:
            r = min(near, key=lambda r: abs((r[0] + r[1]) / 2 - guess))
            edges += [r[0], r[1]]
        else:
            g = round(guess)
            edges += [g, g]
    edges.append(hi)
    return [(edges[2 * i], edges[2 * i + 1]) for i in range(parts)]


def cut_sheet(path, cols, rows):
    """Bogen in cols×rows Einzelbilder zerschneiden (an den schwarzen Trennlinien)."""
    im = Image.open(path).convert("RGB")
    W, H = im.size
    g = im.convert("L")
    px = g.load()
    step = 2
    colp = [sum(1 for y in range(0, H, step) if px[x, y] < 28) / len(range(0, H, step)) for x in range(W)]
    rowp = [sum(1 for x in range(0, W, step) if px[x, y] < 28) / len(range(0, W, step)) for y in range(H)]
    xs, ys = splits(colp, cols, W), splits(rowp, rows, H)
    tiles = []
    for (y0, y1) in ys:
        for (x0, x1) in xs:
            t = im.crop((x0, y0, x1, y1))
            # Reste der Trennlinie am Rand abschneiden und aufs Kartenformat 2:3 bringen
            w, h = t.size
            m = max(1, round(min(w, h) * 0.015))
            t = t.crop((m, m, w - m, h - m))
            w, h = t.size
            if w / h > 2 / 3:
                nw = round(h * 2 / 3); t = t.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
            else:
                nh = round(w * 1.5); t = t.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
            tiles.append(t)
    return tiles


def sheet_cards(stem):
    """Welche Karten ein Bogen enthält, aus dem Dateinamen (Reihenfolge = links→rechts, oben→unten):
    blatt_elfen_1-9 / blatt_elfen_10-13 (Bereich), blatt_zwerge_6_8_10_12, blatt_mix_menschen6_elfen8_riesen13"""
    m = re.fullmatch(r"blatt_([a-z]+)_(\d+)-(\d+)", stem)
    if m and m.group(1) in VOELKER:
        return [f"zahl_{m.group(1)}_{n}" for n in range(int(m.group(2)), int(m.group(3)) + 1)]
    out, volk = [], None
    for tok in stem.split("_")[1:]:
        if tok in VOELKER:
            volk = tok
        elif tok.isdigit() and volk:
            out.append(f"zahl_{volk}_{int(tok)}")
        else:
            m = re.fullmatch(r"([a-z]+)(\d+)", tok)
            if m and m.group(1) in VOELKER:
                out.append(f"zahl_{m.group(1)}_{int(m.group(2))}")
    return [c for c in out if c in ZAHLEN]


GRIDS = {4: (2, 2), 9: (3, 3), 2: (2, 1), 6: (3, 2)}


def zahlenkarten(found):
    """Zahlenkarten aus Bögen und Einzelbildern übernehmen. Kommt eine Karte auf mehreren Bögen vor,
    gilt der neueste Bogen."""
    if not ZSRC.exists():
        return
    cut_dir = ZSRC / "zugeschnitten"
    sheets = sorted((p for p in ZSRC.iterdir() if p.is_file() and p.stem.startswith("blatt_") and p.suffix.lower() in EXTS),
                    key=lambda p: p.stat().st_mtime)
    log = cut_dir / "quelle.json"   # welche Karte aus welchem Bogen stammt
    try:
        src_of = json.loads(log.read_text())
    except (OSError, ValueError):
        src_of = {}
    owner = {}
    for sh in sheets:
        for c in sheet_cards(sh.stem):
            owner[c] = sh
    for sh in sheets:
        cards = sheet_cards(sh.stem)
        if len(cards) not in GRIDS:
            print(f"  ⚠️  {sh.name}: Dateiname passt nicht (4 oder 9 Karten erwartet, z. B. blatt_zwerge_6_8_10_12)")
            continue
        mine = [c for c in cards if owner[c] == sh]
        stamp = [sh.name, int(sh.stat().st_mtime)]
        todo = [c for c in mine if not (cut_dir / f"{c}.png").exists() or src_of.get(c) != stamp]
        if not todo:
            continue
        if Image is None:
            print(f"  ⚠️  {sh.name}: zum Zerschneiden fehlt Pillow (pip install pillow)")
            continue
        cut_dir.mkdir(exist_ok=True)
        cols, rows = GRIDS[len(cards)]
        done = set()
        for c, t in zip(cards, cut_sheet(sh, cols, rows)):
            if c in mine:
                if c in done:   # gleiche Karte zweimal auf dem Bogen → zweite Version nur ablegen
                    t.save(cut_dir / f"{c}_v2.png")
                    continue
                done.add(c)
                t.save(cut_dir / f"{c}.png")
                src_of[c] = stamp
        log.write_text(json.dumps(src_of, indent=1))
        print(f"  zerschnitten: {sh.name} → {', '.join(c.replace('zahl_', '') for c in mine)}")
    for name in ZAHLEN:
        src = find(ZSRC, name) or find(cut_dir, name)
        if not src:
            continue
        out = DST / f"{name}.jpg"
        if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "86", str(src), "--out", str(out)],
                           check=True, capture_output=True)
            print(f"  übernommen: {src.name}")
        found[name] = int(out.stat().st_mtime)


def main():
    DST.mkdir(parents=True, exist_ok=True)
    found = {}
    for name in NAMES + AVATARE:
        src = next((SRC / f"{name}{ext}" for ext in (".png", ".jpg", ".jpeg", ".webp") if (SRC / f"{name}{ext}").exists()), None)
        if not src:
            continue
        out = DST / f"{name}.jpg"
        if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
            size = "480" if name.startswith("avatar_") else "960"
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "84", "--resampleHeight", size,
                            str(src), "--out", str(out)], check=True, capture_output=True)
            print(f"  übernommen: {src.name}")
        found[name] = int(out.stat().st_mtime)
    BG_DST.mkdir(parents=True, exist_ok=True)
    for name in HINTERGRUND:
        src = next((SRC / f"{name}{ext}" for ext in (".png", ".jpg", ".jpeg", ".webp") if (SRC / f"{name}{ext}").exists()), None)
        if not src:
            continue
        out = BG_DST / f"{name}.jpg"
        if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "88", str(src), "--out", str(out)],
                           check=True, capture_output=True)
            print(f"  übernommen: {src.name}")
        found[name] = int(out.stat().st_mtime)
    zahlenkarten(found)
    (DST / "index.json").write_text(json.dumps(found, indent=1))
    missing = [n for n in NAMES + AVATARE if n not in found]
    cards = sum(1 for n in NAMES if n in found)
    avs = sum(1 for n in AVATARE if n in found)
    print(f"\n{cards} von {len(NAMES)} Kartenbildern und {avs} von {len(AVATARE)} Profilbildern im Spiel.")
    zk = sum(1 for n in ZAHLEN if n in found)
    print(f"{zk} von {len(ZAHLEN)} Zahlenkarten mit eigenem Motiv.")
    if missing:
        print("Noch offen: " + ", ".join(missing))
    unknown = [p.name for p in SRC.glob("*") if p.is_file() and p.stem not in NAMES + AVATARE and not p.name.startswith(".") and p.stem not in HINTERGRUND]
    if unknown:
        print("Nicht zugeordnet (Dateiname passt zu keinem Prompt): " + ", ".join(unknown))


if __name__ == "__main__":
    sys.exit(main())
