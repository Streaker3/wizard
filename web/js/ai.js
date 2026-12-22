/* Wizard – Computergegner.
 *
 * Leicht:  Faustregeln für Ansage und Ausspielen (dieselben Bots wie im KI-Training).
 * Mittel:  Ansage und jede ausgespielte Karte per Simulation (verdeckte Karten werden passend zum
 *          Bekannten ausgelost, die Runde wird mit der Faustregel zu Ende gespielt).
 * Schwer:  die trainierte KI (web/models/wizard_ki.*, siehe nn.js); ohne Modell wie „Mittel“.
 *
 * Die KI sieht nur, was ein echter Spieler sieht (W.viewFor): eigene Karten, Trumpf, Ansagen,
 * gespielte Karten und welche Farben jemand nicht bedienen konnte.
 */
(function (root) {
  "use strict";
  const W = root.W || (typeof require !== "undefined" ? require("./engine.js") : null);
  const { suitOf, valueOf, isZ, isN, legalFrom, winnerIdx, roundScore, ZAUBERER } = W;

  // ---------------------------------------------------------------- Bewertung einzelner Karten

  function strength(c, trump) {
    if (isZ(c)) return 100;
    if (isN(c)) return -1;
    return (suitOf(c) === trump ? 40 : 0) + valueOf(c);
  }

  /** Grobe Stichschätzung für eine Hand (Faustregel). */
  function estimateTricks(hand, trump, n, round) {
    let t = 0;
    const crowd = (n - 3) * 0.06 + Math.min(round, 15) * 0.004; // mehr Spieler/Karten -> weniger sicher
    const trumps = hand.filter((c) => c < 52 && suitOf(c) === trump).length;
    for (const c of hand) {
      if (isZ(c)) { t += 0.95; continue; }
      if (isN(c)) continue;
      const v = valueOf(c);
      if (suitOf(c) === trump) {
        t += v >= 12 ? 0.85 : v >= 9 ? 0.6 - crowd : v >= 5 ? 0.35 - crowd : 0.18;
      } else {
        t += v === 13 ? 0.7 - crowd * 2 : v === 12 ? 0.42 - crowd * 2 : v === 11 ? 0.2 - crowd : 0;
      }
    }
    if (trumps >= 3) t += (trumps - 2) * 0.2;
    if (round === 1 && n >= 5) t *= 0.8;
    return Math.max(0, t);
  }

  // ---------------------------------------------------------------- Faustregel-Spielweise

  /** Wählt eine Karte nach einfachen Regeln: Stiche holen, solange man welche braucht, sonst loswerden. */
  function heuristicCard(hand, trickCards, trump, bid, won, rnd = Math.random, zf = false) {
    const legal = legalFrom(hand, trickCards, zf);
    if (legal.length === 1) return legal[0];
    const want = won < bid;
    const st = (c) => strength(c, trump);
    const byStr = legal.slice().sort((a, b) => st(a) - st(b));
    if (trickCards.length === 0) {
      if (want) {
        // Sichere Karten zuerst: Zauberer, hohe Trümpfe, sonst hohe Farbkarte
        return byStr[byStr.length - 1];
      }
      // Nichts mehr wollen: Narr oder niedrigste Fehlfarbe
      const lowOff = byStr.filter((c) => !isZ(c) && (isN(c) || suitOf(c) !== trump));
      return (lowOff.length ? lowOff : byStr)[0];
    }
    const wins = [], loses = [];
    for (const c of byStr) {
      const cards = trickCards.concat(c);
      (winnerIdx(cards, trump) === cards.length - 1 ? wins : loses).push(c);
    }
    if (want) {
      if (wins.length) {
        // billigster Gewinner; Zauberer nur, wenn nichts anderes reicht
        const nonZ = wins.filter((c) => !isZ(c));
        return nonZ.length ? nonZ[0] : wins[0];
      }
      return loses[0];
    }
    if (loses.length) return loses[loses.length - 1]; // höchste Karte, die trotzdem verliert
    // Gezwungen zu gewinnen: gleich die stärkste Karte verbrauchen
    return wins[wins.length - 1];
  }

  // ---------------------------------------------------------------- Simulation

  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Lost die unbekannten Karten passend zum Wissen von view aus (Fehlfarben werden beachtet). */
  function determinize(view, rnd) {
    const seen = new Set(view.played);
    if (view.trumpCard !== null) seen.add(view.trumpCard);
    view.known.forEach((h) => h && h.forEach((c) => seen.add(c)));
    const pool = [];
    for (let c = 0; c < 60; c++) if (!seen.has(c)) pool.push(c);
    W.shuffle(pool, rnd);
    const hands = view.known.map((h) => (h ? h.slice() : null));
    const order = [];
    for (let p = 0; p < view.n; p++) if (!hands[p]) order.push(p);
    // Spieler mit mehr Fehlfarben zuerst bedienen
    order.sort((a, b) => view.voids[b].filter(Boolean).length - view.voids[a].filter(Boolean).length);
    for (const p of order) {
      const need = view.counts[p];
      const h = [];
      for (let i = 0; i < pool.length && h.length < need; i++) {
        const c = pool[i];
        if (c < 52 && view.voids[p][suitOf(c)]) continue;
        h.push(c);
        pool.splice(i, 1);
        i--;
      }
      while (h.length < need && pool.length) h.push(pool.shift()); // Notfall: Widerspruch, dann beliebig
      hands[p] = h;
    }
    return hands;
  }

  /** Spielt eine Runde ab dem aktuellen Stand zu Ende. firstCard: erzwungene erste Karte für view.me. */
  function rollout(view, hands, bids, firstCard, rnd) {
    const n = view.n, trump = view.trump;
    const won = view.won.slice();
    let trick = view.trick.map((t) => t.c);
    let leader = view.trick.length ? view.trick[0].p : null;
    let p = view.trick.length ? (view.trick[view.trick.length - 1].p + 1) % n : null;
    if (p === null) p = view.leaderNext;
    if (leader === null) leader = p;
    let forced = firstCard;
    // Stiche spielen, bis alle Hände leer sind
    let guard = 0;
    while (guard++ < 200) {
      if (trick.length === n) {
        const w = (leader + winnerIdx(trick, trump)) % n;
        won[w] += 1;
        trick = [];
        leader = w;
        p = w;
        if (hands[w].length === 0) break;
      }
      const h = hands[p];
      if (!h.length) break;
      let c;
      if (forced !== null && forced !== undefined && p === view.me) { c = forced; forced = null; }
      else c = heuristicCard(h, trick, trump, bids[p], won[p], rnd, view.zfrei);
      h.splice(h.indexOf(c), 1);
      trick.push(c);
      p = (p + 1) % n;
    }
    return won;
  }

  function guessBids(view, hands) {
    return hands.map((h, p) =>
      view.bids[p] !== null && view.bids[p] !== undefined
        ? view.bids[p]
        : Math.round(estimateTricks(h, view.trump, view.n, view.round)),
    );
  }

  function leaderOf(view) {
    return (view.dealer + 1) % view.n;
  }

  /** Ansage per Simulation: wählt die Zahl mit dem besten erwarteten Rundenergebnis. */
  function simBid(view, samples, rnd) {
    const r = view.round;
    const allowed = [];
    for (let b = 0; b <= r; b++) if (b !== view.forbidden) allowed.push(b);
    const sum = Array(r + 1).fill(0);
    const v2 = { ...view, leaderNext: leaderOf(view), trick: [] };
    for (let k = 0; k < samples; k++) {
      const hands = determinize(view, rnd);
      const baseBids = guessBids(view, hands);
      for (const b of allowed) {
        const bids = baseBids.slice();
        bids[view.me] = b;
        const won = rollout(v2, hands.map((h) => h.slice()), bids, null, rnd);
        sum[b] += roundScore(b, won[view.me]);
      }
    }
    let best = allowed[0];
    for (const b of allowed) if (sum[b] > sum[best] + 1e-9) best = b;
    return { bid: best, ev: allowed.map((b) => ({ b, ev: sum[b] / samples })) };
  }

  /** Karte per Simulation: jede erlaubte Karte wird mehrfach zu Ende gespielt. */
  function simCard(view, hand, samples, rnd) {
    const legal = legalFrom(hand, view.trick.map((t) => t.c), view.zfrei);
    if (legal.length === 1) return { card: legal[0], ev: [] };
    // gleichwertige Karten zusammenfassen (z. B. zwei Narren)
    const reps = [];
    const seenKey = new Set();
    for (const c of legal) {
      const key = isZ(c) ? "Z" : isN(c) ? "N" : c;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      reps.push(c);
    }
    const v2 = { ...view, leaderNext: view.trick.length ? null : view.me };
    const sum = new Map(reps.map((c) => [c, 0]));
    for (let k = 0; k < samples; k++) {
      const hands = determinize(view, rnd);
      const bids = guessBids(view, hands);
      for (const c of reps) {
        const won = rollout(v2, hands.map((h) => h.slice()), bids, c, rnd);
        sum.set(c, sum.get(c) + roundScore(bids[view.me], won[view.me]));
      }
    }
    let best = reps[0];
    for (const c of reps) if (sum.get(c) > sum.get(best) + 1e-9) best = c;
    return { card: best, ev: reps.map((c) => ({ c, ev: sum.get(c) / samples })) };
  }


  // ---------------------------------------------------------------- „Unmöglich“ ohne Team-Netz: Kapitän + Helfer
  // Kapitän = KI mit den meisten Punkten (spielt wie „Schwer“). Die anderen KIs wählen per Simulation den Zug mit dem
  // größten Vorsprung des Kapitäns vor Sitz H (dir): −10 für den Kapitän ist okay, wenn du dafür −50 bekommst.
  function captainOf(s, H) {
    let c = -1;
    for (let q = 0; q < s.n; q++) if (q !== H && (c < 0 || s.scores[q] > s.scores[c])) c = q;
    return c;
  }
  function helperCard(p, H, hand, trickPC, trump, bids, won, rnd, zf) {
    const trick = trickPC.map((t) => t.c);
    const legal = legalFrom(hand, trick, zf);
    if (legal.length === 1) return legal[0];
    if (trick.length && trickPC[winnerIdx(trick, trump)].p === H) {
      const byStr = legal.slice().sort((a, b) => strength(a, trump) - strength(b, trump));
      const wins = [], loses = [];
      for (const c of byStr) { const cs = trick.concat(c); (winnerIdx(cs, trump) === cs.length - 1 ? wins : loses).push(c); }
      if (won[H] < bids[H] && wins.length) { const nz = wins.filter((c) => !isZ(c)); return nz.length ? nz[0] : wins[0]; }
      if (won[H] >= bids[H] && loses.length) return loses[loses.length - 1];
    }
    return heuristicCard(hand, trick, trump, bids[p], won[p], rnd, zf);
  }
  function teamRollout(view, H, cap, hands, bids, firstCard, rnd) {
    const n = view.n, trump = view.trump, won = view.won.slice();
    let trick = view.trick.map((t) => ({ ...t }));
    let p = trick.length ? (trick[trick.length - 1].p + 1) % n : view.leaderNext;
    let forced = firstCard, guard = 0;
    while (guard++ < 200) {
      if (trick.length === n) {
        const w = trick[winnerIdx(trick.map((t) => t.c), trump)].p;
        won[w]++; trick = []; p = w;
        if (!hands[w].length) break;
      }
      const h = hands[p];
      if (!h.length) break;
      let c;
      if (forced != null && p === view.me) { c = forced; forced = null; }
      else if (p === H || p === cap) c = heuristicCard(h, trick.map((t) => t.c), trump, bids[p], won[p], rnd, view.zfrei);
      else c = helperCard(p, H, h, trick, trump, bids, won, rnd, view.zfrei);
      h.splice(h.indexOf(c), 1);
      trick.push({ p, c });
      p = (p + 1) % n;
    }
    return won;
  }
  // Der Kapitän denkt mit dem trainierten Netz voraus: verdeckte Karten auslosen, jede mögliche Karte probieren und den Rest der
  // Runde vom Netz für alle spielen lassen. Rechenarbeit ist begrenzt, damit das Handy nicht hängt.
  // Bei den Helfern brachte dasselbe nichts (gemessen, siehe README) – sie bleiben bei den Faustregeln oben.
  const NETSIM = { on: true, samples: 12, minSamples: 4, maxSteps: 1500, maxMs: 350 };
  function netRollout(s, p, hands, bids, first) {
    const g = { n: s.n, round: s.round, rounds: s.rounds, dealer: s.dealer, trump: s.trump, trumpCard: s.trumpCard, opts: s.opts, scores: s.scores, phase: "play",
      hands: hands.map((h) => h.slice()), bids, won: s.won.slice(), played: s.played.slice(), trick: s.trick.map((t) => ({ ...t })),
      voids: s.voids.map((v) => v.slice()), trickNo: s.trickNo, toAct: p };
    let c = first;
    for (;;) {
      const q = g.toAct, h = g.hands[q], before = g.trick.map((t) => t.c);
      if (c === null) {
        const legal = legalFrom(h, before, g.opts.zfrei);
        c = legal.length === 1 ? legal[0] : root.NN.bestCard(g, q, legal);
      }
      const ls = W.leadSuit(before);
      if (!(g.opts.zfrei && before.some(isZ)) && ls !== null && ls !== ZAUBERER && c < 52 && suitOf(c) !== ls) g.voids[q][ls] = true;
      h.splice(h.indexOf(c), 1);
      g.trick.push({ p: q, c }); g.played.push(c);
      c = null;
      if (g.trick.length < g.n) { g.toAct = (q + 1) % g.n; continue; }
      const w = g.trick[winnerIdx(g.trick.map((t) => t.c), g.trump)].p;
      g.won[w]++; g.trick = []; g.toAct = w; g.trickNo++;
      if (!g.hands[w].length) return g.won;
    }
  }
  /** Beste Karte aus cards für den Vorsprung des Kapitäns vor H – oder null, wenn es zu viel Rechenarbeit wäre */
  function netSimCard(s, p, H, cap, cards, rnd) {
    const left = s.hands.reduce((a, h) => a + h.length, 0);
    const samples = Math.min(NETSIM.samples, Math.floor(NETSIM.maxSteps / (cards.length * left)));
    if (samples < NETSIM.minSamples) return null;
    const view = W.viewFor(s, p), sum = cards.map(() => 0), t0 = Date.now();
    for (let k = 0; k < samples && (k < NETSIM.minSamples || Date.now() - t0 < NETSIM.maxMs); k++) {
      const hands = determinize(view, rnd), bids = guessBids(view, hands);
      cards.forEach((c, i) => {
        const won = netRollout(s, p, hands, bids, c);
        sum[i] += roundScore(bids[cap], won[cap]) - roundScore(bids[H], won[H]);
      });
    }
    return cards[sum.indexOf(Math.max(...sum))];
  }
  /** Kapitän: die aussichtsreichsten Karten des Netzes (Farb-Mittelung) noch einmal durchspielen */
  function captainCard(s, p, H, rnd) {
    const cards = root.NN.topCards(s, p, 4, 0.02);
    return cards.length < 2 ? null : netSimCard(s, p, H, p, cards, rnd);
  }
  function helperDecide(s, p, H, rnd) {
    const view = W.viewFor(s, p), cap = captainOf(s, H);
    const margin = (bids, won) => roundScore(bids[cap], won[cap]) - roundScore(bids[H], won[H]);
    if (s.phase === "bid") {
      const allowed = W.legalBids(s);
      const samples = Math.max(12, Math.min(90, Math.round(1600 / (s.round + 1))));
      const v2 = { ...view, leaderNext: leaderOf(view), trick: [] };
      const sum = new Map(allowed.map((b) => [b, 0]));
      for (let k = 0; k < samples; k++) {
        const hands = determinize(view, rnd), base = guessBids(view, hands);
        for (const b of allowed) {
          const bids = base.slice(); bids[p] = b;
          sum.set(b, sum.get(b) + margin(bids, teamRollout(v2, H, cap, hands.map((h) => h.slice()), bids, null, rnd)));
        }
      }
      let best = allowed[0];
      for (const b of allowed) if (sum.get(b) > sum.get(best)) best = b;
      return { type: "bid", n: best };
    }
    const hand = s.hands[p], legal = legalFrom(hand, s.trick.map((t) => t.c), s.opts.zfrei);
    if (legal.length === 1) return { type: "play", card: legal[0] };
    const reps = [], seen = new Set();
    for (const c of legal) { const k = isZ(c) ? "Z" : isN(c) ? "N" : c; if (!seen.has(k)) { seen.add(k); reps.push(c); } }
    if (reps.length === 1) return { type: "play", card: reps[0] };
    const samples = Math.max(8, Math.min(80, Math.round(2400 / (legal.length * (hand.length * s.n + 4)))));
    const v2 = { ...view, leaderNext: s.trick.length ? null : p };
    const sum = new Map(reps.map((c) => [c, 0]));
    for (let k = 0; k < samples; k++) {
      const hands = determinize(view, rnd), bids = guessBids(view, hands);
      for (const c of reps) sum.set(c, sum.get(c) + margin(bids, teamRollout(v2, H, cap, hands.map((h) => h.slice()), bids, c, rnd)));
    }
    let best = reps[0];
    for (const c of reps) if (sum.get(c) > sum.get(best)) best = c;
    return { type: "play", card: best };
  }

  // ---------------------------------------------------------------- Öffentliche Schnittstelle

  const LEVELS = {
    leicht: { bidSamples: 0, playSamples: 0, noise: 0 },
    mittel: { bidSamples: 90, playSamples: 1, noise: 0 },
  };

  function chooseTrump(hand) {
    const score = [0, 0, 0, 0];
    for (const c of hand) if (c < 52) score[suitOf(c)] += 2 + valueOf(c) / 4;
    let best = 0;
    for (let s = 1; s < 4; s++) if (score[s] > score[best]) best = s;
    if (score[best] === 0) best = Math.floor(Math.random() * 4);
    return best;
  }

  function decide(s, p, level = "mittel", seed = null) {
    let averaged = false; // Netz über alle Farb-Vertauschungen mitteln (stärker)
    // „Unmöglich“: Team-Netz (web/models/wizard_team.*) – alle KIs gegen Sitz 0 (dich); sonst wie „Schwer“
    if (level === "unmoeglich") {
      const NN = root.NN;
      const hell = s.opts && s.opts.hellsehen && s.round === 1 && (s.phase === "trump" || s.phase === "bid");
      if (!hell && NN && NN.teamReady && (s.phase === "trump" || s.phase === "bid" || s.phase === "play")) return NN.decideTeam(s, p, 0);
      // ohne Team-Netz: Kapitän spielt wie „Schwer“ (mit Farb-Mittelung) und denkt voraus, die anderen helfen per Simulation
      if (p !== captainOf(s, 0) && (s.phase === "bid" || s.phase === "play") && !(hell && s.phase === "bid"))
        return helperDecide(s, p, 0, seed === null ? Math.random : mulberry(seed));
      if (NETSIM.on && s.phase === "play" && NN && NN.ready) {
        const c = captainCard(s, p, 0, seed === null ? Math.random : mulberry(seed));
        if (c !== null) return { type: "play", card: c };
      }
      level = "schwer";
      averaged = true;
    }
    // „Schwer“: trainiertes Netz (web/models/wizard_ki.*), sonst Rückfall auf „Mittel“ (Simulation)
    if (level === "schwer" || level === "profi") {
      const NN = root.NN;
      // Hellsehen, Runde 1: Das Netz kennt die Variante nicht (es sähe die eigene Karte) – Ansage und Trumpfwahl wie „Mittel“
      const hell = s.opts && s.opts.hellsehen && s.round === 1 && (s.phase === "trump" || s.phase === "bid");
      if (!hell && NN && NN.ready && (s.phase === "trump" || s.phase === "bid" || s.phase === "play")) return averaged ? NN.decideAveraged(s, p) : NN.decide(s, p);
      level = "mittel";
    }
    const rnd = seed === null ? Math.random : mulberry(seed);
    const L = LEVELS[level] || LEVELS.mittel;
    const view = W.viewFor(s, p);
    if (s.phase === "trump") return { type: "trump", suit: chooseTrump(s.opts.hellsehen && s.round === 1 ? [] : s.hands[p]) };
    if (s.phase === "bid") {
      let bid;
      if (L.bidSamples) {
        const samples = Math.max(12, Math.min(L.bidSamples, Math.round(1600 / (s.round + 1))));
        bid = simBid(view, samples, rnd).bid;
      } else {
        const hand = view.known[p] || [];
        let est = view.known[p] ? estimateTricks(hand, s.trump, s.n, s.round) : s.round / s.n;
        if (rnd() < L.noise) est += rnd() < 0.5 ? -1 : 1;
        bid = Math.max(0, Math.min(s.round, Math.round(est)));
      }
      if (bid === view.forbidden) {
        const alt = W.legalBids(s);
        bid = alt.reduce((a, b) => (Math.abs(b - bid) < Math.abs(a - bid) ? b : a), alt[0]);
      }
      return { type: "bid", n: bid };
    }
    if (s.phase === "play") {
      const hand = s.hands[p];
      const trickCards = s.trick.map((t) => t.c);
      if (L.playSamples) {
        const left = hand.length;
        const legalN = legalFrom(hand, trickCards, s.opts.zfrei).length;
        const samples = Math.max(8, Math.min(80, Math.round(2400 / (legalN * (left * s.n + 4)))));
        return { type: "play", card: simCard(view, hand, samples, rnd).card };
      }
      if (L.noise && rnd() < L.noise) {
        const lg = legalFrom(hand, trickCards, s.opts.zfrei);
        return { type: "play", card: lg[Math.floor(rnd() * lg.length)] };
      }
      return { type: "play", card: heuristicCard(hand, trickCards, s.trump, s.bids[p], s.won[p], rnd, s.opts.zfrei) };
    }
    return null;
  }

  /** Tipp für den Menschen: was würde die starke KI ansagen bzw. spielen? */
  function advise(s, p) {
    const view = W.viewFor(s, p);
    const rnd = Math.random;
    if (s.phase === "bid") return simBid(view, Math.max(20, Math.min(120, Math.round(2400 / (s.round + 1)))), rnd);
    if (s.phase === "play") return simCard(view, s.hands[p], 60, rnd);
    return null;
  }

  const AI = { decide, advise, estimateTricks, heuristicCard, determinize, simBid, simCard, chooseTrump, LEVELS, NETSIM, ZAUBERER };
  if (typeof module !== "undefined" && module.exports) module.exports = AI;
  else root.AI = AI;
})(typeof window !== "undefined" ? window : globalThis);
