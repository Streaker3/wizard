// Stufe „Unmöglich“ im Browser-Code testen: Sitz 0 = Schwer-KI (als Ersatz für dich), alle anderen = Team-Netz.
// node tests/eval_team.js [Partien] [Spieler] [unmoeglich|schwer] [opts-json]
"use strict";
const fs = require("fs"), path = require("path");
global.W = require("../web/js/engine.js");
const NN = require("../web/js/nn.js");
global.NN = NN;
const AI = require("../web/js/ai.js");
const mdir = path.join(__dirname, "..", "web", "models");
function weights(name) {
  const meta = JSON.parse(fs.readFileSync(path.join(mdir, name + ".json"), "utf8"));
  const b = fs.readFileSync(path.join(mdir, name + ".bin"));
  return [meta, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)];
}
// Team-Netz laden (setWeights ersetzt das aktive Netz, daher zuerst Team, dann Schwer)
const [tm, tb] = weights("wizard_team");
global.fetch = async (u) => ({ json: async () => tm, arrayBuffer: async () => tb });
(async () => {
  if (!process.env.NOTEAM) await NN.loadTeam("x/");
  NN.setWeights(...weights("wizard_ki"));
  const games = +(process.argv[2] || 200), n = +(process.argv[3] || 4), level = process.argv[4] || "unmoeglich";
  const opts = JSON.parse(process.argv[5] || "{}");
  let wins = 0, hits = 0, rounds = 0, pts = 0, gap = 0;
  for (let k = 0; k < games; k++) {
    const s = W.newGame({ names: Array(n).fill("x"), opts, firstDealer: k % n });
    while (s.phase !== "gameOver") {
      if (s.phase === "trickDone") { W.act(s, { type: "collect" }); continue; }
      if (s.phase === "roundDone") { hits += +(s.roundResult.bids[0] === s.roundResult.won[0]); rounds++; W.act(s, { type: "next" }); continue; }
      const p = s.phase === "trump" ? s.dealer : s.toAct;
      W.act(s, p === 0 ? AI.decide(s, 0, "schwer") : AI.decide(s, p, level));
    }
    const best = Math.max(...s.scores.slice(1));
    wins += s.scores[0] > best ? 1 : s.scores[0] === best ? 0.5 : 0;
    pts += s.scores[0]; gap += best - s.scores[0];
  }
  console.log(JSON.stringify({ level, n, opts, games, youWin: +(wins / games).toFixed(3), youHit: +(hits / rounds).toFixed(3), yourPts: Math.round(pts / games), aiLead: Math.round(gap / games) }));
})();
