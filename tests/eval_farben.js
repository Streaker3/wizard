// Farb-Mittelung messen: Sitz 0 = „Schwer“ (als Ersatz für dich), alle anderen = eine der Gegnerarten.
// node tests/eval_farben.js [Art] [Sekunden] [Spieler] [Startzahl]     gleiche Startzahl = gleiche Karten für jede Art
//   schwer | schwer+ (alle mit Farb-Mittelung) | unmoeglich (wie im Spiel)
//   unmoeglich-farbe (Kapitän ohne Vorausdenken) | unmoeglich-alt (ohne beides) | pruef = Farb-Vertauschung prüfen
"use strict";
const fs = require("fs"), path = require("path");
global.W = require("../web/js/engine.js");
const NN = global.NN = require("../web/js/nn.js"), AI = require("../web/js/ai.js");
const mdir = path.join(__dirname, "..", "web", "models"), b = fs.readFileSync(path.join(mdir, "wizard_ki.bin"));
NN.setWeights(JSON.parse(fs.readFileSync(path.join(mdir, "wizard_ki.json"), "utf8")), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const kind = process.argv[2] || "unmoeglich", secs = +(process.argv[3] || 40), n = +(process.argv[4] || 4);
const averaged = NN.decideAveraged;
if (kind === "pruef") {
  let lagen = 0, fehler = 0, anders = 0;
  for (let k = 0; k < 6; k++) {
    const s = W.newGame({ names: Array(3 + k % 4).fill("x"), firstDealer: 0 });
    while (s.phase !== "gameOver") {
      if (s.phase === "trickDone") { W.act(s, { type: "collect" }); continue; }
      if (s.phase === "roundDone") { W.act(s, { type: "next" }); continue; }
      const p = s.phase === "trump" ? s.dealer : s.toAct;
      if (Math.random() < 0.15) {                     // echte Lage mit umbenannten Farben muss dieselbe Beobachtung ergeben …
        const pm = NN.PERMS[Math.floor(Math.random() * 24)], mc = (c) => c < 52 ? pm[Math.floor(c / 13)] * 13 + c % 13 : c, t = JSON.parse(JSON.stringify(s));
        t.hands = t.hands.map((h) => h.map(mc)); t.played = t.played.map(mc); t.trick = t.trick.map((x) => ({ ...x, c: mc(x.c) }));
        if (t.trumpCard != null) t.trumpCard = mc(t.trumpCard);
        if (t.trump != null) t.trump = pm[t.trump];
        t.voids = t.voids.map((v) => { const o = v.slice(); v.forEach((x, f) => { o[pm[f]] = x; }); return o; });
        const a = NN.observe(t, p), c = NN.swapSuits(NN.observe(s, p), NN.SUIT_OBS, pm);
        lagen++; if (a.some((x, i) => x !== c[i])) fehler++;
        // … und denselben (umbenannten) Zug
        const z1 = averaged(s, p), z2 = averaged(t, p);
        const w = (z, f) => z.type === "play" ? f(z.card) : z.type === "trump" ? (f === mc ? pm[z.suit] : z.suit) : z.n;
        if (w(z1, mc) !== w(z2, (x) => x)) anders++;
      }
      W.act(s, NN.decide(s, p));
    }
  }
  console.log(`${lagen} Lagen geprüft: Beobachtung falsch ${fehler}, Zug hängt vom Farbnamen ab ${anders}`);
  process.exit(fehler || anders > lagen * 0.01 ? 1 : 0);
}
if (kind.startsWith("unmoeglich-")) AI.NETSIM.on = false;
const start = +(process.argv[5] || Math.floor(Math.random() * 1e6)), partien = [];
const mischen = (x) => { let a = x >>> 0; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
let games = 0, wins = 0, hits = 0, rounds = 0, gap = 0, zeit = 0, zuege = 0, max = 0;
const t0 = Date.now();
NN.decideAveraged = kind === "unmoeglich-alt" ? NN.decide : averaged;
const gegner = (s, p) => kind === "schwer+" ? NN.decideAveraged(s, p) : AI.decide(s, p, kind === "schwer" ? "schwer" : "unmoeglich");
while (Date.now() - t0 < secs * 1000) {
  const karten = start * 1e5 + games * 100;
  mischen(karten);
  const s = W.newGame({ names: Array(n).fill("x"), firstDealer: games % n });
  while (s.phase !== "gameOver") {
    if (s.phase === "trickDone") { W.act(s, { type: "collect" }); continue; }
    if (s.phase === "roundDone") { mischen(karten + s.round); hits += +(s.roundResult.bids[0] === s.roundResult.won[0]); rounds++; W.act(s, { type: "next" }); continue; }
    const p = s.phase === "trump" ? s.dealer : s.toAct;
    const t = performance.now(), a = p === 0 ? NN.decide(s, 0) : gegner(s, p), d = performance.now() - t;
    if (p) { zeit += d; zuege++; max = Math.max(max, d); }
    W.act(s, a);
  }
  const best = Math.max(...s.scores.slice(1));
  wins += s.scores[0] > best ? 1 : s.scores[0] === best ? 0.5 : 0; gap += best - s.scores[0]; partien.push([karten, best - s.scores[0], s.scores[0] > best ? 1 : 0]); games++;
}
console.log(JSON.stringify({ kind, n, games, wins, hits, rounds, gap, msJeZug: +(zeit / Math.max(1, zuege)).toFixed(1), msMax: +max.toFixed(0), partien }));
