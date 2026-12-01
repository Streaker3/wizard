// Trainierte KI (1 Sitz) gegen die Gegner aus dem Spiel.  node tests/eval_nn.js [Partien] [leicht|mittel] [Spieler]
"use strict";
const fs = require("fs"), path = require("path");
global.W = require("../web/js/engine.js");
const AI = require("../web/js/ai.js");
const NN = require("../web/js/nn.js");
const mdir = path.join(__dirname, "..", "web", "models");
const meta = JSON.parse(fs.readFileSync(path.join(mdir, "wizard_ki.json"), "utf8"));
const b = fs.readFileSync(path.join(mdir, "wizard_ki.bin"));
NN.setWeights(meta, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const games = +(process.argv[2] || 40), level = process.argv[3] || "mittel", nArg = +(process.argv[4] || 0);
let wins = 0, pts = 0, diff = 0, hits = 0, rounds = 0, base = 0;
const t0 = Date.now();
for (let k = 0; k < games; k++) {
  const n = nArg || [3, 4, 5, 6][k % 4];
  const s = W.newGame({ names: Array(n).fill("x") });
  const me = k % n;
  while (s.phase !== "gameOver") {
    if (s.phase === "trickDone") { W.act(s, { type: "collect" }); continue; }
    if (s.phase === "roundDone") { hits += +(s.roundResult.bids[me] === s.roundResult.won[me]); rounds++; W.act(s, { type: "next" }); continue; }
    W.act(s, s.toAct === me ? NN.decide(s, me) : AI.decide(s, s.toAct, level));
  }
  const top = Math.max(...s.scores);
  const nTop = s.scores.filter((x) => x === top).length;
  if (s.scores[me] === top) wins += 1 / nTop;
  base += 1 / n;
  pts += s.scores[me];
  diff += s.scores[me] - Math.max(...s.scores.filter((_, q) => q !== me));
}
console.log(`KI (Iteration ${meta.iter}) gegen ${level}, ${games} Partien, ${((Date.now() - t0) / 1000).toFixed(0)} s:`);
console.log(`  Siege ${(100 * wins / games).toFixed(1)} % (Zufall wäre ${(100 * base / games).toFixed(1)} %) · Ø Punkte ${(pts / games).toFixed(0)} · Ø Abstand zum Besten ${(diff / games).toFixed(0)} · Ansagen getroffen ${(100 * hits / rounds).toFixed(0)} %`);

// für die Live-Seite (training.html) mitschreiben
const csv = path.join(__dirname, "..", "runs", "eval_mittel.csv");
if (!fs.existsSync(csv)) fs.writeFileSync(csv, "time,iter,level,games,win,base,points,diff,hit\n");
fs.appendFileSync(csv, [new Date().toISOString(), meta.iter, level, games, (wins / games).toFixed(3), (base / games).toFixed(3),
  (pts / games).toFixed(0), (diff / games).toFixed(0), (hits / rounds).toFixed(3)].join(",") + "\n");
