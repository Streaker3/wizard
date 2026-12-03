/* Wizard – Rückblick nach der Partie (nach dem Vorbild von Kuhhandel KI).
 * Die trainierte KI schaut bei jeder eigenen Ansage und Karte mit (nur mit dem Wissen des Spielers) und merkt sich,
 * was sie getan hätte. Nebenbei: Siegchance aller Spieler nach jedem Stich und jeder Ansage-Runde.
 * Während des Spiels wird nichts angezeigt.
 */
(function (root) {
  "use strict";
  const W = root.W, NN = root.NN;
  const ME = 0;

  const fresh = (G) => ({ points: [], decisions: [], hands: { [G.round]: { hand: G.hands[ME].slice(), trump: G.trump, trumpCard: G.trumpCard } },
    tricks: [], stats: { z: 0, n: 0, trumpWins: 0, over: 0 }, v: 1 });

  function softmax(logits, mask) {
    let m = -Infinity;
    for (let i = 0; i < logits.length; i++) if (mask[i] && logits[i] > m) m = logits[i];
    const e = Array.from(logits, (l, i) => (mask[i] ? Math.exp(l - m) : 0));
    const s = e.reduce((a, b) => a + b, 0) || 1;
    return e.map((x) => x / s);
  }
  const A_BID = 4, A_CARD = 25;
  const sortCards = (h) => h.slice().sort((a, b) => (W.suitOf(a) - W.suitOf(b)) || (W.valueOf(a) - W.valueOf(b)));

  // ------------------------------------------------------------------ Siegchance
  // Der Wert-Kopf der KI schätzt die noch kommenden Punkte (/100) plus 2 × Siegchance (so wurde sie trainiert).
  // Während einer Runde: Summe aller Werte = Summe der Zukunftspunkte + 2 -> bei gleichen Zukunftspunkten f bleibt
  // für jeden Spieler (V − f) / 2 als Siegchance. Zwischen den Runden (keine Karten auf der Hand): nur Punktestand
  // plus die übliche Schwankung der restlichen Runden, per Zufallsziehung (fester Startwert = ruhige Kurve).
  const spread = (r) => 12 + 3.5 * r;   // typische Schwankung der Punkte einer Runde mit r Karten
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const norm = (w) => { const fl = w.map((x) => Math.max(0.01, x)), tot = fl.reduce((a, b) => a + b, 0); return fl.map((x) => Math.round((x / tot) * 1000) / 1000); };
  /** Rest der laufenden Runde k-mal zu Ende spielen (Faustregel, ab und zu ein zufälliger Zug) -> Punkte dieser Runde je Spieler */
  function playOut(G, k) {
    const AI = root.AI, n = G.n, rnd = rng(777 + G.round * 31 + G.played.length), res = [];
    for (let s = 0; s < k; s++) {
      const hands = G.hands.map((h) => h.slice()), won = G.won.slice();
      let trick = G.phase === "trickDone" ? [] : G.trick.map((t) => ({ p: t.p, c: t.c }));
      let p = G.phase === "trickDone" ? G.pending.winner : G.toAct;
      while (hands.some((h) => h.length)) {
        const cards = trick.map((t) => t.c), legal = W.legalFrom(hands[p], cards, G.opts && G.opts.zfrei);
        const c = rnd() < 0.15 ? legal[Math.floor(rnd() * legal.length)]
          : AI.heuristicCard(hands[p], cards, G.trump, G.bids[p], won[p], rnd, G.opts && G.opts.zfrei);
        hands[p].splice(hands[p].indexOf(c), 1);
        trick.push({ p, c });
        if (trick.length === n) {
          const w = trick[W.winnerIdx(trick.map((t) => t.c), G.trump)].p;
          won[w]++; trick = []; p = w;
        } else p = (p + 1) % n;
      }
      res.push(won.map((w, q) => W.roundScore(G.bids[q], w)));
    }
    return res;
  }
  function chances(G) {
    const n = G.n;
    if (G.phase === "gameOver") {
      const best = Math.max(...G.scores), win = G.scores.map((s) => (s === best ? 1 : 0)), k = win.reduce((a, b) => a + b, 0);
      return win.map((x) => x / k);
    }
    // Mitten in der Runde (alle haben angesagt): Rest der Runde mehrmals ausspielen (mit echten Karten, etwas Zufall)
    const outcomes = G.phase === "play" || G.phase === "trickDone" ? playOut(G, 60) : null;
    let var2 = G.phase === "roundDone" || outcomes ? 0 : spread(G.round) ** 2;
    for (let r = G.round + 1; r <= G.rounds; r++) var2 += spread(r) ** 2;
    const sd = Math.sqrt(var2);
    if (sd < 1e-6 && !outcomes) { const b = Math.max(...G.scores); return norm(G.scores.map((e) => (e === b ? 1 : 0))); }
    const rnd = rng(12345), cnt = Array(n).fill(0), N = 800;
    for (let k = 0; k < N; k++) {
      let best = -Infinity, who = 0;
      const o = outcomes ? outcomes[k % outcomes.length] : null;
      for (let p = 0; p < n; p++) {
        const u = Math.max(1e-9, rnd()), v = rnd();
        const x = G.scores[p] + (o ? o[p] : 0) + (sd > 1e-6 ? sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) : 0);
        if (x > best) { best = x; who = p; }
      }
      cnt[who]++;
    }
    return norm(cnt.map((c) => c / N));
  }

  // ------------------------------------------------------------------ Mitschreiben
  /** Vor einer eigenen Entscheidung: was hätte die KI getan? */
  function before(d, G, action) {
    if (!NN.ready || G.toAct !== ME || !["bid", "play", "trump"].includes(action.type)) return;
    // Hellsehen, Runde 1: du kennst deine Karte nicht – das Netz schon; kein fairer Vergleich
    if (G.opts && G.opts.hellsehen && G.round === 1 && action.type !== "play") return;
    const mask = NN.legalMask(G);
    const prob = softmax(NN.forward(NN.observe(G, ME)).logits, mask);
    let top = -1;
    for (let i = 0; i < prob.length; i++) if (mask[i] && (top < 0 || prob[i] > prob[top])) top = i;
    const mine = action.type === "trump" ? action.suit : action.type === "bid" ? A_BID + action.n : A_CARD + action.card;
    if (!mask[mine]) return;   // ungültige Aktion – die Engine lehnt sie gleich ab
    const pMine = prob[mine], pTop = prob[top];
    const rec = { cat: action.type === "play" ? "play" : "bid", round: G.round, agree: top === mine || pMine >= 0.4,
      sev: pMine < 0.15 && pTop >= 0.5 ? pTop - pMine : 0, pt: d.points.length, trump: G.trump };
    if (action.type === "bid") {
      // mittlere Ansage der KI (gewichtet) als Zweitinfo
      let mean = 0;
      for (let b = 0; b <= G.round; b++) mean += (prob[A_BID + b] || 0) * b;
      Object.assign(rec, { ctx: `Runde ${G.round} · Ansage`, you: action.n, ai: top - A_BID, mean, hand: sortCards(G.hands[ME]), trumpCard: G.trumpCard, bids: G.bids.slice(), dealer: G.dealer });
    } else if (action.type === "play") {
      Object.assign(rec, { ctx: `Runde ${G.round} · Stich ${G.trickNo}`, you: action.card, ai: top - A_CARD,
        trick: G.trick.map((t) => ({ p: t.p, c: t.c })), hand: sortCards(G.hands[ME]), bid: G.bids[ME], won: G.won[ME], bids: G.bids.slice(), wonAll: G.won.slice() });
      if (W.isZ(action.card)) d.stats.z++;
      if (W.isN(action.card)) d.stats.n++;
    } else {
      Object.assign(rec, { cat: "bid", ctx: `Runde ${G.round} · Trumpfwahl`, you: action.suit, ai: top, trumpPick: true, hand: sortCards(G.hands[ME]) });
    }
    d.decisions.push(rec);
  }

  /** Nach jedem Schritt: Stiche festhalten, Siegchance messen (nach jedem Stich und wenn alle angesagt haben). */
  function after(d, G, ev) {
    if (!ev) return;
    if (ev.kind === "round") d.hands[G.round] = { hand: G.hands[ME].slice(), trump: G.trump, trumpCard: G.trumpCard };
    if (ev.kind === "trump" && d.hands[G.round]) d.hands[G.round].trump = G.trump;
    let mark = null;
    if (ev.kind === "start") mark = { kind: "start", round: G.round };
    else if (ev.kind === "bid" && G.phase === "play") mark = { kind: "bids", round: G.round, bids: G.bids.slice(), trump: G.trump, dealer: G.dealer };
    else if (ev.kind === "collect" && G.lastTrick) {
      const t = G.lastTrick, w = t.winner;
      const wc = t.cards.find((x) => x.p === w).c;
      const tr = { round: G.phase === "roundDone" ? G.roundResult.round : G.round, no: G.phase === "roundDone" ? G.round : G.trickNo - 1,
        cards: t.cards.map((x) => ({ p: x.p, c: x.c })), winner: w, trump: G.trump, bid: G.bids[ME], won: G.won[ME], bids: G.bids.slice(), wonAll: G.won.slice() };
      if (w === ME) {
        if (!W.isZ(wc) && G.trump !== null && W.suitOf(wc) === G.trump) d.stats.trumpWins++;
        if (G.won[ME] > G.bids[ME]) { d.stats.over++; tr.over = true; }
      }
      tr.pt = d.points.length;
      d.tricks.push(tr);
      mark = { kind: "trick", ...tr };
      if (G.phase === "roundDone") mark.result = { bids: G.roundResult.bids.slice(), won: G.roundResult.won.slice(), delta: G.roundResult.delta.slice() };
    } else if (ev.kind === "gameOver") mark = { kind: "end", round: G.round };
    if (!mark) return;
    const all = chances(G);
    d.points.push({ v: all[ME], all, ...mark, scores: G.scores.slice() });
  }

  // ------------------------------------------------------------------ Auswertung
  /** Klartext zu einem Messpunkt. */
  function describe(G, pt) {
    const nm = (p) => (p === ME ? "Du" : G.names[p]);
    if (pt.kind === "bids") {
      const sum = pt.bids.reduce((a, b) => a + b, 0);
      return { title: `Runde ${pt.round}: alle haben angesagt`, detail: `Du ${pt.bids[ME]} · zusammen ${sum} von ${pt.round} Stichen` };
    }
    if (pt.kind === "trick") {
      const wc = pt.cards.find((x) => x.p === pt.winner).c;
      let title = `Runde ${pt.round}, Stich ${pt.no}: ${nm(pt.winner)} ${pt.winner === ME ? "holst" : "holt"} den Stich`;
      if (W.isZ(wc)) title += " mit dem Zauberer";
      let detail = "";
      if (pt.result) {
        const b = pt.result.bids[ME], w = pt.result.won[ME], dl = pt.result.delta[ME];
        detail = `Rundenende: du ${b} angesagt, ${w} gemacht → ${dl > 0 ? "+" : ""}${dl}`;
      } else if (pt.winner === ME) detail = `Du stehst bei ${pt.won} von ${pt.bid} angesagten Stichen${pt.won > pt.bid ? " – einer zu viel" : ""}`;
      return { title, detail };
    }
    if (pt.kind === "end") return { title: "Spielende", detail: "" };
    return { title: "Spielbeginn", detail: "" };
  }

  function moments(d, G) {
    const pts = d.points;
    if (pts.length < 4) return [];
    const v = (i) => pts[Math.max(0, Math.min(pts.length - 2, i))].v;
    const cand = [];
    for (let i = 1; i < pts.length - 1; i++) {
      const raw = pts[i].v - pts[i - 1].v;
      const smooth = (v(i) + v(i + 1)) / 2 - (v(i - 1) + v(i - 2)) / 2;
      if (Math.abs(raw) >= 0.05 && Math.sign(smooth) === Math.sign(raw) && Math.abs(smooth) >= 0.5 * Math.abs(raw)) cand.push({ i, d: raw });
    }
    cand.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const picked = [];
    for (const c of cand) if (picked.length < 2 && picked.every((q) => Math.abs(q.i - c.i) > 1)) picked.push(c);
    const mk = (i, dd) => ({ i, d: dd, ...describe(G, pts[i]), pt: pts[i], before: pts[i - 1].all, after: pts[i].all });
    const out = new Map(picked.map((c) => [c.i, mk(c.i, c.d)]));
    // bis zu 2 Stellen, an denen die KI ganz anders gespielt hätte
    let extra = 0;
    for (const x of d.decisions.filter((x) => x.sev >= 0.5).sort((a, b) => b.sev - a.sev)) {
      const i = Math.min(Math.max(1, x.pt), pts.length - 1);
      if (out.has(i)) { out.get(i).ai = out.get(i).ai || x; continue; }
      if (extra >= 1) continue;
      out.set(i, { ...mk(i, pts[i].v - pts[i - 1].v), ai: x, kind: "ai", title: `${x.ctx}: die KI hätte anders gespielt` });
      extra++;
    }
    return [...out.values()].sort((a, b) => a.i - b.i);
  }

  function summary(d, G) {
    const dec = d.decisions;
    const share = (c) => {
      const s = dec.filter((x) => !c || x.cat === c);
      return s.length ? { agree: s.filter((x) => x.agree).length, n: s.length } : null;
    };
    const notable = (c, k) => dec.filter((x) => x.cat === c && x.sev >= 0.35).sort((a, b) => b.sev - a.sev).slice(0, k);
    // ---- Ansagen
    const H = G.history;
    const rounds = H.map((h) => ({ round: h.round, bid: h.bids[ME], won: h.won[ME], delta: h.delta[ME], trump: h.trump, trumpCard: h.trumpCard, bids: h.bids.slice(), wonAll: h.won.slice(),
      hand: d.hands[h.round] ? sortCards(d.hands[h.round].hand) : null }));
    const hit = rounds.filter((r) => r.bid === r.won).length;
    const tendency = rounds.length ? rounds.reduce((s, r) => s + (r.won - r.bid), 0) / rounds.length : 0;
    const best = rounds.slice().sort((a, b) => b.delta - a.delta).filter((r) => r.delta >= 40).slice(0, 2).map((r) => ({ ...r, kind: "best" }));
    const worst = rounds.slice().sort((a, b) => a.delta - b.delta).filter((r) => r.delta < 0).slice(0, 2).map((r) => ({ ...r, kind: "worst" }));
    const bids = {
      rounds: rounds.length, hit, high: rounds.filter((r) => r.won < r.bid).length, low: rounds.filter((r) => r.won > r.bid).length,
      tendency, points: rounds.reduce((s, r) => s + r.delta, 0), highlights: [...best, ...worst], notable: notable("bid", 3), agree: share("bid"),
    };
    // ---- Stiche
    const mine = d.tricks.filter((t) => t.winner === ME);
    const plays = {
      won: mine.length, total: d.tricks.length, z: d.stats.z, n: d.stats.n, trumpWins: d.stats.trumpWins, over: d.stats.over,
      overTricks: mine.filter((t) => t.over).slice(-3), notable: notable("play", 3), agree: share("play"),
    };
    const ms = moments(d, G);
    return {
      points: d.points.map((p) => p.v), others: G.names.map((_, q) => d.points.map((p) => p.all[q])),
      kinds: d.points.map((p) => p.kind), rounds: d.points.map((p) => p.round), labels: d.points.map((p) => describe(G, p).title),
      moments: ms, bids, plays, agree: share(), n: G.n, names: G.names.slice(), won: G.phase === "gameOver" && G.scores[ME] === Math.max(...G.scores),
      totalRounds: G.rounds,
    };
  }

  root.Coach = { fresh, before, after, summary, chances };
})(typeof window !== "undefined" ? window : globalThis);
