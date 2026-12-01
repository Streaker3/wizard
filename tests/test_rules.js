// Regeltests und KI-Vergleich:  node tests/test_rules.js [Partien]
"use strict";
const assert = require("assert");
const W = require("../web/js/engine.js");
const AI = require("../web/js/ai.js");

const c = (suit, v) => suit * 13 + v - 1;           // Farbkarte
const Z = (i = 0) => 52 + i, N = (i = 0) => 56 + i;  // Zauberer, Narr
const BLAU = 0, GRUEN = 1, ROT = 2, GELB = 3;

let ok = 0;
function t(name, fn) { fn(); ok++; console.log("✓", name); }

t("Kartensatz: 60 Karten, 4 Zauberer, 4 Narren", () => {
  let z = 0, n = 0;
  for (let i = 0; i < 60; i++) { if (W.isZ(i)) z++; if (W.isN(i)) n++; }
  assert.strictEqual(z, 4); assert.strictEqual(n, 4);
  assert.strictEqual(W.valueOf(c(ROT, 13)), 13);
});
t("Erster Zauberer gewinnt, auch gegen Trumpf", () => {
  assert.strictEqual(W.winnerIdx([c(BLAU, 5), Z(0), c(ROT, 13), Z(1)], ROT), 1);
});
t("Höchster Trumpf schlägt ausgespielte Farbe", () => {
  assert.strictEqual(W.winnerIdx([c(BLAU, 13), c(ROT, 2), c(BLAU, 12)], ROT), 1);
});
t("Ohne Trumpf: höchste Karte der ausgespielten Farbe", () => {
  assert.strictEqual(W.winnerIdx([c(BLAU, 5), c(GRUEN, 13), c(BLAU, 9)], null), 2);
});
t("Narr eröffnet: zweite Karte bestimmt die Farbe", () => {
  assert.strictEqual(W.winnerIdx([N(0), c(GELB, 7), c(GELB, 3), c(BLAU, 13)], null), 1);
  assert.deepStrictEqual(W.legalFrom([c(GELB, 2), c(BLAU, 9), N(1)], [N(0), c(GELB, 7)]).sort(), [c(GELB, 2), N(1)].sort());
});
t("Nur Narren im Stich: erster Narr gewinnt", () => {
  assert.strictEqual(W.winnerIdx([N(2), N(0), N(1)], GRUEN), 0);
});
t("Zauberer eröffnet: alle dürfen beliebig abwerfen", () => {
  const h = [c(BLAU, 3), c(ROT, 4)];
  assert.deepStrictEqual(W.legalFrom(h, [Z(0)]), h);
  assert.deepStrictEqual(W.legalFrom(h, [N(0), Z(0)]), h);
});
t("Bedienpflicht, Zauberer/Narr immer erlaubt", () => {
  const h = [c(BLAU, 3), c(ROT, 4), Z(2), N(3)];
  assert.deepStrictEqual(W.legalFrom(h, [c(BLAU, 9)]).sort(), [c(BLAU, 3), Z(2), N(3)].sort());
  assert.deepStrictEqual(W.legalFrom(h, [c(GELB, 9)]), h);
});
t("Wertung: 20 + 10 je Stich, sonst −10 je Abweichung", () => {
  assert.strictEqual(W.roundScore(0, 0), 20);
  assert.strictEqual(W.roundScore(2, 2), 40);
  assert.strictEqual(W.roundScore(2, 1), -10);
  assert.strictEqual(W.roundScore(0, 3), -30);
});
t("Rundenzahl 3→20, 4→15, 5→12, 6→10; letzte Runde ohne Trumpf", () => {
  for (const [n, r] of [[3, 20], [4, 15], [5, 12], [6, 10]]) {
    const s = W.newGame({ names: Array(n).fill("x") });
    assert.strictEqual(s.rounds, r);
  }
});
t("Plus/minus Eins sperrt für den Letzten die passende Zahl", () => {
  const s = W.newGame({ names: ["a", "b", "c"], opts: { pm1: true }, firstDealer: 0 });
  while (s.round < 3) { s.phase = "roundDone"; W.act(s, { type: "next" }); }
  if (s.phase === "trump") W.act(s, { type: "trump", suit: 0 });
  W.act(s, { type: "bid", n: 1 });
  W.act(s, { type: "bid", n: 1 });
  assert.strictEqual(W.forbiddenBid(s), 1);
  assert.ok(!W.legalBids(s).includes(1));
  assert.throws(() => W.act(s, { type: "bid", n: 1 }));
});

t("Verdeckter Tipp / Geheime Vorhersage: KI sieht fremde Ansagen nicht", () => {
  const s = W.newGame({ names: ["a", "b", "c", "d"], opts: { verdeckt: true, pm1: true }, firstDealer: 0 });
  assert.strictEqual(s.opts.pm1, false); // Plus/minus Eins braucht offene Ansagen
  if (s.phase === "trump") W.act(s, { type: "trump", suit: 0 });
  W.act(s, { type: "bid", n: 1 });
  const v = W.viewFor(s, s.toAct);
  assert.strictEqual(v.bids.filter((b) => b !== null).length, 0);
  const g = W.newGame({ names: ["a", "b", "c"], opts: { geheim: true } });
  if (g.phase === "trump") W.act(g, { type: "trump", suit: 1 });
  while (g.phase === "bid") W.act(g, { type: "bid", n: 0 });
  assert.ok(W.bidsHidden(g));
  assert.strictEqual(W.viewFor(g, 0).bids.filter((b) => b !== null).length, 1);
});

t("Hausregel „Nach Zauberer frei“", () => {
  const h = [c(BLAU, 3), c(ROT, 4)];
  // offiziell: Zauberer nach ausgespielter Farbe ändert nichts -> Blau bedienen
  assert.deepStrictEqual(W.legalFrom(h, [c(BLAU, 9), Z(0)]), [c(BLAU, 3)]);
  // Hausregel: nach dem Zauberer ist alles frei
  assert.deepStrictEqual(W.legalFrom(h, [c(BLAU, 9), Z(0)], true), h);
});

// Ganze Partien: Regeln dürfen nie verletzt werden, Summen müssen stimmen
function playGame(levels, opts = {}) {
  const n = levels.length;
  const s = W.newGame({ names: levels.map((l, i) => `${l}${i}`), opts });
  while (s.phase !== "gameOver") {
    if (s.phase === "trickDone") { W.act(s, { type: "collect" }); continue; }
    if (s.phase === "roundDone") {
      const h = s.roundResult;
      assert.strictEqual(h.won.reduce((a, b) => a + b, 0), s.round);
      W.act(s, { type: "next" });
      continue;
    }
    const a = AI.decide(s, s.toAct, levels[s.toAct]);
    W.act(s, a);
  }
  // Wechsel des Gebers und Endstand
  assert.strictEqual(s.history.length, s.rounds);
  for (let i = 1; i < s.history.length; i++) assert.strictEqual(s.history[i].dealer, (s.history[i - 1].dealer + 1) % n);
  if (s.history[s.rounds - 1].trumpCard !== null) throw new Error("letzte Runde hatte eine Trumpfkarte");
  return s;
}

t("Komplette Partien (3–6 Spieler, mit Varianten) laufen regelkonform durch", () => {
  for (const n of [3, 4, 5, 6]) playGame(Array(n).fill("leicht"), { pm1: n % 2 === 0, hellsehen: n > 4 });
  playGame(["schwer", "mittel", "leicht", "schwer"], { pm1: true });
  playGame(["schwer", "mittel", "leicht"], { verdeckt: true });
  playGame(["schwer", "mittel", "leicht", "leicht"], { zfrei: true });
  playGame(["schwer", "mittel", "leicht", "mittel", "leicht"], { geheim: true });
});

const games = +(process.argv[2] || 0);
if (games) {
  const wins = { leicht: 0, mittel: 0, schwer: 0 };
  const pts = { leicht: 0, mittel: 0, schwer: 0 };
  const t0 = Date.now();
  for (let g = 0; g < games; g++) {
    const lv = W.shuffle(["leicht", "mittel", "schwer", "leicht"].slice());
    const s = playGame(lv);
    const top = Math.max(...s.scores);
    lv.forEach((l, p) => { pts[l] += s.scores[p]; if (s.scores[p] === top) wins[l]++; });
  }
  console.log(`\n${games} Partien (4 Spieler: 2× Leicht, Mittel, Schwer) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log("Siege:", wins, "\nØ Punkte:", Object.fromEntries(Object.entries(pts).map(([k, v]) => [k, Math.round(v / games / (k === "leicht" ? 2 : 1))])));
}
console.log(`\n${ok} Tests bestanden`);
