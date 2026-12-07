/* Wizard – trainierte KI im Browser.
 * Rechnet das exportierte Netz (web/models/wizard_ki.*) nach und baut dieselbe Beobachtung wie
 * wizard_ki/encode.py. Abgleich: node tests/parity_check.js
 */
(function (root) {
  "use strict";
  const W = root.W || (typeof require !== "undefined" ? require("./engine.js") : null);
  const { suitOf, valueOf, isZ, leadSuit, winnerIdx, ZAUBERER } = W;
  const MAXS = 6, N_ACTIONS = 85, A_BID = 4, A_CARD = 25;
  const OBS = 60 + 60 + 6 + 8 * MAXS + 7 + MAXS + 2 + 14 * MAXS + 15 + 2;

  /** Beobachtung für Spieler p (gleich wie encode.py). bidsOf: sichtbare Ansagen (Varianten mit verdeckten Ansagen). */
  function observe(G, p) {
    const n = G.n, o = new Float32Array(OBS);
    let i = 0;
    for (const c of G.hands[p]) o[i + c] = 1;
    i += 60;
    for (const c of G.played) o[i + c] = 1;
    if (G.trumpCard !== null && G.trumpCard !== undefined) o[i + G.trumpCard] = 1;
    i += 60;
    if (G.phase === "trump") o[i + 5] = 1;
    else if (G.trump === null || G.trump === undefined) o[i + 4] = 1;
    else o[i + G.trump] = 1;
    i += 6;
    const trick = G.trick || [];
    for (const t of trick) {
      const r = (t.p - p + n) % n, b = i + 8 * r;
      o[b] = 1;
      o[b + 1 + suitOf(t.c)] = 1;
      o[b + 7] = valueOf(t.c) / 13;
    }
    i += 8 * MAXS;
    const cards = trick.map((t) => t.c);
    if (!cards.length) o[i] = 1;
    else {
      const ls = leadSuit(cards);
      const free = !!(G.opts && G.opts.zfrei) && cards.some(isZ);
      if (ls === null) o[i + 1] = 1;
      else if (ls === ZAUBERER || free) o[i + 2] = 1;
      else o[i + 3 + ls] = 1;
    }
    i += 7;
    if (cards.length) {
      const w = trick[winnerIdx(cards, G.trump)].p;
      o[i + ((w - p + n) % n)] = 1;
    }
    i += MAXS;
    o[i] = cards.length / MAXS;
    o[i + 1] = G.phase === "play" ? (n - cards.length - 1) / MAXS : 0;
    i += 2;
    const bids = W.viewFor ? W.viewFor(G, p).bids : G.bids;
    const playedNow = new Set(trick.map((t) => t.p));
    let bestOther = -Infinity;
    for (let q = 0; q < n; q++) if (q !== p) bestOther = Math.max(bestOther, G.scores[q]);
    if (bestOther === -Infinity) bestOther = 0;
    for (let r = 0; r < MAXS; r++) {
      const b = i + 14 * r;
      if (r >= n) continue;
      const q = (p + r) % n;
      const bid = bids[q];
      o[b] = 1;
      if (bid !== null && bid !== undefined) {
        o[b + 1] = 1;
        o[b + 2] = bid / 20;
        o[b + 4] = (bid - G.won[q]) / 10;
      }
      o[b + 3] = G.won[q] / 20;
      o[b + 5] = r ? (G.scores[q] - G.scores[p]) / 300 : G.scores[p] / 300;
      for (let s = 0; s < 4; s++) o[b + 6 + s] = G.voids[q][s] ? 1 : 0;
      o[b + 10] = G.dealer === q ? 1 : 0;
      o[b + 11] = G.toAct === q ? 1 : 0;
      o[b + 12] = G.hands[q].length / 20;
      o[b + 13] = playedNow.has(q) ? 1 : 0;
    }
    i += 14 * MAXS;
    const known = bids.filter((b) => b !== null && b !== undefined);
    const sum = known.reduce((a, b) => a + b, 0);
    o[i] = G.round / 20;
    o[i + 1] = G.rounds / 20;
    o[i + 2 + (n - 3)] = 1;
    const ph = ["trump", "bid", "play"].indexOf(G.phase);
    if (ph >= 0) o[i + 6 + ph] = 1;
    o[i + 9] = G.trickNo / 20;
    o[i + 10] = G.phase === "play" ? (G.round - G.trickNo + 1) / 20 : G.round / 20;
    o[i + 11] = sum / 20;
    o[i + 12] = (sum - G.round) / 10;
    o[i + 13] = G.opts && G.opts.pm1 ? 1 : 0;
    o[i + 14] = G.opts && G.opts.zfrei ? 1 : 0;
    i += 15;
    const mean = G.scores.reduce((a, b) => a + b, 0) / n;
    o[i] = (G.scores[p] - bestOther) / 300;
    o[i + 1] = (G.scores[p] - mean) / 300;
    return o;
  }

  function legalMask(G) {
    const m = new Uint8Array(N_ACTIONS);
    if (G.phase === "trump") for (let s = 0; s < 4; s++) m[s] = 1;
    else if (G.phase === "bid") for (const b of W.legalBids(G)) m[A_BID + b] = 1;
    else if (G.phase === "play") for (const c of W.legal(G, G.toAct)) m[A_CARD + c] = 1;
    return m;
  }

  // ------------------------------------------------------------------ Netz
  let net = null;
  function setWeights(meta, buf) {
    const f = new Float32Array(buf);
    let off = 0;
    const layers = meta.layers.map((l) => {
      const w = f.subarray(off, off + l.out * l.in); off += l.out * l.in;
      const b = f.subarray(off, off + l.out); off += l.out;
      return { ...l, w, b };
    });
    net = { meta, layers };
    return net;
  }
  async function load(base = "models/") {
    try {
      const meta = await (await fetch(`${base}wizard_ki.json`, { cache: "no-store" })).json();
      const buf = await (await fetch(`${base}wizard_ki.bin`, { cache: "no-store" })).arrayBuffer();
      return setWeights(meta, buf);
    } catch (e) { net = null; return null; }
  }
  function dense(l, x, relu) {
    const y = new Float32Array(l.out);
    for (let o = 0; o < l.out; o++) {
      let s = l.b[o];
      const row = o * l.in;
      for (let k = 0; k < l.in; k++) s += l.w[row + k] * x[k];
      y[o] = relu && s < 0 ? 0 : s;
    }
    return y;
  }
  function forward(obs) {
    const [l0, l1, l2, pi, v] = net.layers;
    const h = dense(l2, dense(l1, dense(l0, obs, true), true), true);
    return { logits: dense(pi, h, false), value: dense(v, h, false)[0] };
  }

  /** Aktion der trainierten KI (greedy oder mit Temperatur) im Format von W.act */
  function decide(G, p, temperature = 0) {
    return pick(forward(observe(G, p)).logits, legalMask(G), temperature);
  }

  // ------------------------------------------------------------------ Stufe „Unmöglich“ (Team gegen dich)
  // Eigenes Netz (models/wizard_team.*, train_team.py): gleiche Beobachtung + wer das Ziel und wer der Kapitän ist.
  let tnet = null;
  function captainOf(G, target) {
    let c = -1;
    for (let q = 0; q < G.n; q++) if (q !== target && (c < 0 || G.scores[q] > G.scores[c])) c = q;
    return c;
  }
  function observeTeam(G, p, target) {
    const base = observe(G, p), o = new Float32Array(OBS + 2 * MAXS + 2);
    o.set(base);
    const cap = captainOf(G, target), n = G.n;
    o[OBS + (target - p + n) % n] = 1;
    o[OBS + MAXS + (cap - p + n) % n] = 1;
    o[OBS + 2 * MAXS] = (G.scores[cap] - G.scores[target]) / 300;
    o[OBS + 2 * MAXS + 1] = cap === p ? 1 : 0;
    return o;
  }
  async function loadTeam(base = "models/") {
    try {
      const meta = await (await fetch(`${base}wizard_team.json`, { cache: "no-store" })).json();
      const buf = await (await fetch(`${base}wizard_team.bin`, { cache: "no-store" })).arrayBuffer();
      const keep = net;
      tnet = setWeights(meta, buf);
      net = keep;
      return tnet;
    } catch (e) { tnet = null; return null; }
  }
  function decideTeam(G, p, target = 0) {
    const keep = net;
    net = tnet;
    try { return pick(forward(observeTeam(G, p, target)).logits, legalMask(G), 0); } finally { net = keep; }
  }

  function pick(logits, m, temperature) {
    let best = -1, bv = -Infinity;
    if (temperature > 0) {
      const xs = [];
      let mx = -Infinity;
      for (let a = 0; a < N_ACTIONS; a++) if (m[a]) mx = Math.max(mx, logits[a] / temperature);
      let tot = 0;
      for (let a = 0; a < N_ACTIONS; a++) if (m[a]) { const e = Math.exp(logits[a] / temperature - mx); xs.push([a, e]); tot += e; }
      let r = Math.random() * tot;
      for (const [a, e] of xs) { r -= e; if (r <= 0) { best = a; break; } }
      if (best < 0) best = xs[xs.length - 1][0];
    } else {
      for (let a = 0; a < N_ACTIONS; a++) if (m[a] && logits[a] > bv) { bv = logits[a]; best = a; }
    }
    if (best < A_BID) return { type: "trump", suit: best };
    if (best < A_CARD) return { type: "bid", n: best - A_BID };
    return { type: "play", card: best - A_CARD };
  }

  const NN = { observe, observeTeam, captainOf, legalMask, setWeights, load, loadTeam, forward, decide, decideTeam, OBS,
    get teamReady() { return !!tnet; }, get ready() { return !!net; }, get meta() { return net && net.meta; } };
  if (typeof module !== "undefined" && module.exports) module.exports = NN;
  else root.NN = NN;
})(typeof window !== "undefined" ? window : globalThis);
