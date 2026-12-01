"""Lokaler Server: python3 server.py  ->  http://localhost:8766

Das Spiel läuft komplett im Browser (web/). Dieser Server liefert nur die Dateien aus;
online genügt ein reines Datei-Hosting wie GitHub Pages.
"""
from __future__ import annotations

import csv
import json
import mimetypes
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).parent
WEB = ROOT / "web"


def read_csv(path):
    if not path.exists():
        return []
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def training_data():
    """Trainingsverlauf (runs/log.csv) und Vergleiche gegen „Mittel“ (runs/eval_mittel.csv) für training.html."""
    log = ROOT / "runs" / "log.csv"
    age = time.time() - log.stat().st_mtime if log.exists() else None
    tail = ""
    tl = ROOT / "runs_train.log"
    if tl.exists():
        tail = "\n".join(tl.read_text(errors="ignore").splitlines()[-1:])
    return {"rows": read_csv(log), "evals": read_csv(ROOT / "runs" / "eval_mittel.csv"),
            "running": age is not None and age < 120, "updated_s": round(age) if age is not None else None, "last": tail}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, code, body: bytes, ctype: str, cache: str = "no-cache"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/training":
            return self._send(200, json.dumps(training_data()).encode(), "application/json")
        if path == "/":
            path = "/index.html"
        f = (WEB / path.lstrip("/")).resolve()
        if not str(f).startswith(str(WEB.resolve())) or not f.is_file():
            return self._send(404, b"", "text/plain", "no-store")  # fehlende Dateien nicht merken
        self._send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream")


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"Wizard läuft auf http://localhost:{port}")
    srv.serve_forever()


if __name__ == "__main__":
    main()

