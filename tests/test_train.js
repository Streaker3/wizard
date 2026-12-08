// Trainingsmodus: Erklärungen für zufällige Spielstände (keine Fehler, Faustregel = AI.estimateTricks).  node tests/test_train.js [Partien]
"use strict";
global.W = require("../web/js/engine.js");
global.AI = require("../web/js/ai.js");
const Train = require("../web/js/train.js");
const games = +(process.argv[2] || 6);
let bids = 0, cards = 0, same = 0, maxDiff = 0;
for (let k = 0; k < games; k++) {
  const n = 3 + (k % 4);
  const opts = { pm1: k % 2 === 0, zfrei: k % 3 === 0, hellsehen: k % 4 === 1 };
  const G = W.newGame({ names: Array(n).fill("x"), opts });
  while (G.phase !== "gameOver") {
    if (G.phase === "trickDone") { W.act(G, { type: "collect" }); continue; }
    if (G.phase === "roundDone") { W.act(G, { type: "next" }); continue; }
    const p = G.phase === "trump" ? G.dealer : G.toAct;
    if (p === 0 && G.phase === "bid" && G.round <= 6) {
      const e = Train.explainBid(G);
      if (!W.legalBids(G).includes(e.ai)) throw new Error("KI-Ansage nicht erlaubt");
      if (e.breakdown) maxDiff = Math.max(maxDiff, Math.abs(e.breakdown.total - AI.estimateTricks(G.hands[0], G.trump, G.n, G.round)));
      bids++;
    }
    if (p === 0 && G.phase === "play" && G.round <= 6 && W.legal(G, 0).length > 1) {
      const lg = W.legal(G, 0);
      const mine = lg[Math.floor(Math.random() * lg.length)];
      const e = Train.explainCard(G, mine);
      if (!lg.includes(e.ai) || !e.whyAI) throw new Error("Kartenerklärung fehlt");
      if (!e.same && !e.whyMine) throw new Error("Begründung für deine Karte fehlt");
      cards++; same += e.same;
      if (k === 0 && cards <= 3) console.log(" ", W.cardName(mine), "→ KI", W.cardName(e.ai), "|", e.whyAI, "|", e.whyMine || "");
    }
    W.act(G, AI.decide(G, p, "leicht"));
  }
}
console.log(`${bids} Ansagen, ${cards} Karten erklärt · Faustregel-Abweichung ${maxDiff.toExponential(1)} · gleiche Karte ${same}/${cards}`);
process.exit(maxDiff > 1e-9 ? 1 : 0);
