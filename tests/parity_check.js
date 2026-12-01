// Abgleich Python ↔ Browser: Beobachtung, erlaubte Aktionen und Netzausgabe müssen gleich sein.
//   .venv/bin/python tests/parity_dump.py && .venv/bin/python export_web_model.py checkpoints/latest.pt && node tests/parity_check.js
"use strict";
const fs = require("fs"), path = require("path");
global.W = require("../web/js/engine.js");
const NN = require("../web/js/nn.js");
const states = JSON.parse(fs.readFileSync(path.join(__dirname, "parity_states.json"), "utf8"));
const mdir = path.join(__dirname, "..", "web", "models");
let withNet = false;
if (fs.existsSync(path.join(mdir, "wizard_ki.bin"))) {
  const meta = JSON.parse(fs.readFileSync(path.join(mdir, "wizard_ki.json"), "utf8"));
  const b = fs.readFileSync(path.join(mdir, "wizard_ki.bin"));
  NN.setWeights(meta, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  withNet = true;
}
let bad = 0, maxObs = 0, maxLog = 0;
for (const [k, s] of states.entries()) {
  const o = NN.observe(s.G, s.p);
  for (let i = 0; i < o.length; i++) maxObs = Math.max(maxObs, Math.abs(o[i] - s.obs[i]));
  const m = NN.legalMask(s.G);
  if (o.length !== s.obs.length || [...m].some((v, i) => v !== s.mask[i])) { bad++; console.log("Unterschied in Zustand", k); }
  if (withNet && s.logits) {
    const { logits } = NN.forward(o);
    s.logits.forEach((x, i) => { if (x !== null) maxLog = Math.max(maxLog, Math.abs(x - logits[i])); });
  }
}
console.log(`${states.length} Zustände · max. Abweichung Beobachtung ${maxObs.toExponential(1)} · Masken-Fehler ${bad}` +
  (withNet ? ` · max. Abweichung Netz ${maxLog.toExponential(1)}` : ""));
process.exit(bad || maxObs > 1e-5 || maxLog > 1e-3 ? 1 : 0);
