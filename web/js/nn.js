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
    const hidden = W.bidsHidden(G), bids = G.bids.map((b, q) => (q !== p && hidden ? null : b));   // wie W.viewFor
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
    const y = new Float32Array(l.out), w = l.w;
    const idx = new Int32Array(l.in);          // Nullen überspringen (über die Hälfte): gleiches Ergebnis, viel schneller
    let m = 0;
    for (let k = 0; k < l.in; k++) if (x[k] !== 0) idx[m++] = k;
    let o = 0;
    for (const N = l.in; o + 3 < l.out; o += 4) {   // vier Neuronen auf einmal (schneller, gleiches Ergebnis)
      const r0 = o * N, r1 = r0 + N, r2 = r1 + N, r3 = r2 + N;
      let a = l.b[o], b = l.b[o + 1], c = l.b[o + 2], d = l.b[o + 3];
      for (let j = 0; j < m; j++) {
        const k = idx[j], v = x[k];
        a += w[r0 + k] * v; b += w[r1 + k] * v; c += w[r2 + k] * v; d += w[r3 + k] * v;
      }
      y[o] = relu && a < 0 ? 0 : a; y[o + 1] = relu && b < 0 ? 0 : b; y[o + 2] = relu && c < 0 ? 0 : c; y[o + 3] = relu && d < 0 ? 0 : d;
    }
    for (; o < l.out; o++) {
      let s = l.b[o];
      const row = o * l.in;
      for (let j = 0; j < m; j++) { const k = idx[j]; s += w[row + k] * x[k]; }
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

  // ------------------------------------------------------------------ Farb-Mittelung (stärker als decide)
  // Die vier Farben sind gleichwertig, das Netz hat aber jede einzeln gelernt und zieht je nach Farbname etwas anders.
  // Deshalb: dieselbe Lage mit allen 24 Farb-Vertauschungen fragen (Trumpf wird mitgetauscht), zurückübersetzen, mitteln.
  const PERMS = [];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) for (let d = 0; d < 4; d++)
    if (new Set([a, b, c, d]).size === 4) PERMS.push([a, b, c, d]);
  // Stellen mit Farbbezug: [Anfang, Einträge je Farbe] – Hand, gesehene Karten, Trumpf, Stich, zu bedienende Farbe, Fehlfarben
  const SUIT_OBS = [[0, 13], [60, 13], [120, 1]];
  for (let r = 0; r < MAXS; r++) SUIT_OBS.push([126 + 8 * r + 1, 1], [126 + 8 * MAXS + 15 + 14 * r + 6, 1]);
  SUIT_OBS.push([126 + 8 * MAXS + 3, 1]);
  const SUIT_ACT = [[0, 1], [A_CARD, 13]];
  function swapSuits(x, blocks, perm) {
    const y = x.slice();
    for (const [base, w] of blocks) for (let f = 0; f < 4; f++) for (let k = 0; k < w; k++) y[base + perm[f] * w + k] = x[base + f * w + k];
    return y;
  }
  /** Mittlere Log-Wahrscheinlichkeit je Aktion über alle Farb-Vertauschungen */
  function averagedLogits(G, p) {
    const obs = observe(G, p), mask = legalMask(G), sum = new Float32Array(N_ACTIONS);
    for (const perm of PERMS) {
      const l = forward(swapSuits(obs, SUIT_OBS, perm)).logits, m = swapSuits(mask, SUIT_ACT, perm);
      let mx = -Infinity, tot = 0;
      for (let a = 0; a < N_ACTIONS; a++) if (m[a] && l[a] > mx) mx = l[a];
      for (let a = 0; a < N_ACTIONS; a++) if (m[a]) tot += Math.exp(l[a] - mx);
      const norm = mx + Math.log(tot);
      const back = (base, w, f, k) => { const i = base + f * w + k; if (mask[i]) sum[i] += l[base + perm[f] * w + k] - norm; };
      for (const [base, w] of SUIT_ACT) for (let f = 0; f < 4; f++) for (let k = 0; k < w; k++) back(base, w, f, k);
      for (let a = A_BID; a < A_CARD; a++) if (mask[a]) sum[a] += l[a] - norm;
      for (let a = A_CARD + 52; a < N_ACTIONS; a++) if (mask[a]) sum[a] += l[a] - norm;   // Zauberer, Narren
    }
    for (let a = 0; a < N_ACTIONS; a++) sum[a] /= PERMS.length;
    return sum;
  }
  /** Beste erlaubte Karte ohne den Rest (für die Gedankenspiele in ai.js) */
  function bestCard(G, p, legal) {
    const [l0, l1, l2, pi] = net.layers, l = dense(pi, dense(l2, dense(l1, dense(l0, observe(G, p), true), true), true), false);
    let best = legal[0];
    for (const c of legal) if (l[A_CARD + c] > l[A_CARD + best]) best = c;
    return best;
  }
  /** Aussichtsreichste Karten laut Farb-Mittelung: höchstens max, jede mit mindestens minP Wahrscheinlichkeit */
  function topCards(G, p, max, minP) {
    const legal = W.legal(G, p);
    if (legal.length < 2) return legal;
    const l = averagedLogits(G, p), mx = Math.max(...legal.map((c) => l[A_CARD + c]));
    const e = legal.map((c) => [c, Math.exp(l[A_CARD + c] - mx)]), tot = e.reduce((a, x) => a + x[1], 0);
    return e.filter((x) => x[1] / tot > minP).sort((a, b) => b[1] - a[1]).slice(0, max).map((x) => x[0]);
  }
  function decideAveraged(G, p) {
    const m = legalMask(G);
    let count = 0;
    for (const x of m) count += x;
    return pick(count > 1 ? averagedLogits(G, p) : new Float32Array(N_ACTIONS), m, 0);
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

  const NN = { observe, observeTeam, captainOf, legalMask, setWeights, load, loadTeam, forward, decide, decideAveraged, averagedLogits, bestCard, topCards, swapSuits, SUIT_OBS, PERMS, decideTeam, OBS,
    get teamReady() { return !!tnet; }, get ready() { return !!net; }, get meta() { return net && net.meta; } };
  if (typeof module !== "undefined" && module.exports) module.exports = NN;
  else root.NN = NN;
})(typeof window !== "undefined" ? window : globalThis);
