/* Wizard – Regel-Engine nach der offiziellen AMIGO-Anleitung (Ken Fisher).
 *
 * 60 Karten: 4 Farben (Menschen blau, Elfen grün, Zwerge rot, Riesen gelb) mit den Werten 1–13,
 * dazu 4 Zauberer und 4 Narren. Kartennummern: 0–51 = Farbe*13 + (Wert-1), 52–55 Zauberer, 56–59 Narren.
 *
 * Läuft im Browser (window.W) und in Node (require), damit die Tests dieselbe Engine prüfen.
 */
(function (root) {
  "use strict";

  const ZAUBERER = 4, NARR = 5;
  const SUITS = [
    { key: "menschen", name: "Menschen", color: "Blau" },
    { key: "elfen", name: "Elfen", color: "Grün" },
    { key: "zwerge", name: "Zwerge", color: "Rot" },
    { key: "riesen", name: "Riesen", color: "Gelb" },
  ];

  const suitOf = (c) => (c < 52 ? Math.floor(c / 13) : c < 56 ? ZAUBERER : NARR);
  const valueOf = (c) => (c < 52 ? (c % 13) + 1 : 0);
  const isZ = (c) => c >= 52 && c < 56;
  const isN = (c) => c >= 56;

  function cardName(c) {
    if (isZ(c)) return "Zauberer";
    if (isN(c)) return "Narr";
    return `${SUITS[suitOf(c)].color} ${valueOf(c)}`;
  }

  function shuffle(a, rnd = Math.random) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Zu bedienende Farbe eines (angefangenen) Stichs:
   *  null = noch frei (leer oder bisher nur Narren), ZAUBERER = Zauberer eröffnet -> alles erlaubt, sonst 0–3. */
  function leadSuit(cards) {
    for (const c of cards) {
      if (isN(c)) continue;
      return suitOf(c);
    }
    return null;
  }

  /** Erlaubte Karten: Farbe bedienen, wenn möglich. Zauberer und Narren dürfen immer gespielt werden. */
  function legalFrom(hand, trickCards, zfrei = false) {
    // Hausregel „Nach Zauberer frei“: liegt schon ein Zauberer im Stich, darf jede Karte gespielt werden
    if (zfrei && trickCards.some(isZ)) return hand.slice();
    const ls = leadSuit(trickCards);
    if (ls === null || ls === ZAUBERER) return hand.slice();
    if (!hand.some((c) => suitOf(c) === ls)) return hand.slice();
    return hand.filter((c) => suitOf(c) === ls || c >= 52);
  }

  /** Index der Gewinnerkarte: erster Zauberer, sonst höchster Trumpf, sonst höchste Karte der
   *  ausgespielten Farbe; liegen nur Narren im Stich, gewinnt der erste Narr. */
  function winnerIdx(cards, trump) {
    const z = cards.findIndex(isZ);
    if (z >= 0) return z;
    let best = -1;
    if (trump !== null && trump !== undefined) {
      for (let i = 0; i < cards.length; i++) {
        if (cards[i] < 52 && suitOf(cards[i]) === trump && (best < 0 || cards[i] > cards[best])) best = i;
      }
      if (best >= 0) return best;
    }
    const ls = leadSuit(cards);
    if (ls === null) return 0; // nur Narren
    for (let i = 0; i < cards.length; i++) {
      if (cards[i] < 52 && suitOf(cards[i]) === ls && (best < 0 || cards[i] > cards[best])) best = i;
    }
    return best;
  }

  const roundScore = (bid, tricks) => (bid === tricks ? 20 + 10 * tricks : -10 * Math.abs(bid - tricks));

  // ------------------------------------------------------------------ Spielzustand

  function newGame({ names, opts = {}, firstDealer = null }) {
    const n = names.length;
    if (n < 3 || n > 6) throw new Error("Wizard braucht 3 bis 6 Spieler");
    const s = {
      v: 1,
      n,
      names: names.slice(),
      // Varianten: Plus/minus Eins, Hellsehen, Verdeckter Tipp (alle sagen gleichzeitig an),
      // Geheime Vorhersage (Ansagen erst am Rundenende sichtbar). Plus/minus Eins braucht offene Ansagen.
      opts: {
        pm1: !!opts.pm1 && !opts.verdeckt && !opts.geheim,
        hellsehen: !!opts.hellsehen,
        zfrei: !!opts.zfrei,
        verdeckt: !!opts.verdeckt && !opts.geheim,
        geheim: !!opts.geheim,
      },
      rounds: 60 / n,
      round: 0,
      dealer: firstDealer ?? Math.floor(Math.random() * n),
      scores: Array(n).fill(0),
      history: [],
      phase: "none",
      log: [],
      seq: 0,
    };
    s.dealer = (s.dealer - 1 + n) % n; // startRound rückt den Geber eins weiter
    startRound(s);
    return s;
  }

  function startRound(s) {
    s.round += 1;
    s.dealer = (s.dealer + 1) % s.n;
    const r = s.round;
    const deck = shuffle([...Array(60).keys()]);
    s.hands = [];
    for (let p = 0; p < s.n; p++) s.hands.push(sortHand(deck.splice(0, r)));
    s.deckLeft = deck.length;
    s.trumpCard = deck.length ? deck.shift() : null;
    s.trump = null;
    s.bids = Array(s.n).fill(null);
    s.won = Array(s.n).fill(0);
    s.trick = [];
    s.trickNo = 1;
    s.lastTrick = null;
    s.played = [];
    s.voids = Array.from({ length: s.n }, () => [false, false, false, false]);
    s.pending = null;
    s.roundResult = null;
    addLog(s, "round", `Runde ${r} – ${s.names[s.dealer]} gibt ${r} Karte${r === 1 ? "" : "n"}`);
    if (s.trumpCard === null) {
      addLog(s, "trump", "Letzte Runde: kein Trumpf");
    } else if (isN(s.trumpCard)) {
      addLog(s, "trump", "Narr aufgedeckt: kein Trumpf in dieser Runde");
    } else if (isZ(s.trumpCard)) {
      addLog(s, "trump", `Zauberer aufgedeckt: ${s.names[s.dealer]} bestimmt die Trumpffarbe`);
      s.phase = "trump";
      s.toAct = s.dealer;
      return;
    } else {
      s.trump = suitOf(s.trumpCard);
      addLog(s, "trump", `Trumpf: ${SUITS[s.trump].color} (${cardName(s.trumpCard)} aufgedeckt)`);
    }
    beginBidding(s);
  }

  function beginBidding(s) {
    s.phase = "bid";
    s.toAct = (s.dealer + 1) % s.n;
  }

  function sortHand(h) {
    // Zauberer links, dann Farben, Narren rechts; innerhalb der Farbe aufsteigend
    const key = (c) => (isZ(c) ? -1 : isN(c) ? 99 : suitOf(c) * 20 + valueOf(c));
    return h.sort((a, b) => key(a) - key(b) || a - b);
  }

  function addLog(s, kind, text) {
    s.log.push({ i: s.seq++, kind, round: s.round, text });
    if (s.log.length > 600) s.log.splice(0, s.log.length - 600);
  }

  /** Bei „Plus/minus Eins“: Zahl, die der letzte Ansager nicht nennen darf (sonst null). */
  function forbiddenBid(s) {
    if (!s.opts.pm1 || s.phase !== "bid") return null;
    const made = s.bids.filter((b) => b !== null);
    if (made.length !== s.n - 1) return null;
    const f = s.round - made.reduce((a, b) => a + b, 0);
    return f >= 0 ? f : null;
  }

  function legalBids(s) {
    const f = forbiddenBid(s);
    const out = [];
    for (let b = 0; b <= s.round; b++) if (b !== f) out.push(b);
    return out;
  }

  function legal(s, p = s.toAct) {
    if (s.phase !== "play" || p !== s.toAct) return [];
    return legalFrom(s.hands[p], s.trick.map((t) => t.c), s.opts.zfrei);
  }

  /** Führt eine Aktion aus. Wirft bei ungültigen Aktionen einen Fehler. Gibt ein Ereignis zurück. */
  function act(s, a) {
    switch (a.type) {
      case "trump": {
        if (s.phase !== "trump") throw new Error("Jetzt wird keine Trumpffarbe gewählt");
        if (![0, 1, 2, 3].includes(a.suit)) throw new Error("Ungültige Farbe");
        s.trump = a.suit;
        addLog(s, "trump", `${s.names[s.dealer]} wählt Trumpf: ${SUITS[a.suit].color}`);
        beginBidding(s);
        return { kind: "trump", p: s.dealer, suit: a.suit };
      }
      case "bid": {
        if (s.phase !== "bid") throw new Error("Jetzt wird nicht angesagt");
        if (!legalBids(s).includes(a.n)) throw new Error("Diese Ansage ist nicht erlaubt");
        const p = s.toAct;
        s.bids[p] = a.n;
        const secret = s.opts.verdeckt || s.opts.geheim;
        addLog(s, "bid", secret ? `${s.names[p]} hat angesagt` : `${s.names[p]} sagt ${a.n} Stich${a.n === 1 ? "" : "e"} an`);
        if (s.bids.every((b) => b !== null)) {
          s.phase = "play";
          s.toAct = (s.dealer + 1) % s.n;
          s.leader = s.toAct;
          const sum = s.bids.reduce((x, y) => x + y, 0);
          if (s.opts.verdeckt) addLog(s, "info", `Ansagen aufgedeckt: ${s.names.map((nm, q) => `${nm} ${s.bids[q]}`).join(", ")}`);
          if (!s.opts.geheim) addLog(s, "info", `Angesagt: ${sum} von ${s.round} Stich${s.round === 1 ? "" : "en"}`);
        } else {
          s.toAct = (p + 1) % s.n;
        }
        return { kind: "bid", p, n: a.n };
      }
      case "play": {
        if (s.phase !== "play") throw new Error("Jetzt wird nicht gespielt");
        const p = s.toAct;
        if (!legal(s, p).includes(a.card)) throw new Error("Diese Karte darf nicht gespielt werden – Farbe bedienen!");
        const before = s.trick.map((t) => t.c);
        const ls = leadSuit(before);
        const free = s.opts.zfrei && before.some(isZ);
        if (!free && ls !== null && ls !== ZAUBERER && suitOf(a.card) < 4 && suitOf(a.card) !== ls) s.voids[p][ls] = true;
        s.hands[p].splice(s.hands[p].indexOf(a.card), 1);
        s.trick.push({ p, c: a.card });
        s.played.push(a.card);
        if (s.trick.length === s.n) {
          const cards = s.trick.map((t) => t.c);
          const w = s.trick[winnerIdx(cards, s.trump)].p;
          s.won[w] += 1;
          s.pending = { winner: w, cards: s.trick.slice() };
          s.phase = "trickDone";
          s.toAct = null;
          addLog(s, "trick", `Stich ${s.trickNo}: ${s.trick.map((t) => `${s.names[t.p]} ${cardName(t.c)}`).join(", ")} → ${s.names[w]}`);
        } else {
          s.toAct = (p + 1) % s.n;
        }
        return { kind: "play", p, card: a.card };
      }
      case "collect": {
        if (s.phase !== "trickDone") throw new Error("Kein fertiger Stich");
        const w = s.pending.winner;
        s.lastTrick = s.pending;
        s.pending = null;
        s.trick = [];
        if (s.hands.every((h) => h.length === 0)) {
          finishRound(s);
        } else {
          s.trickNo += 1;
          s.phase = "play";
          s.toAct = w;
          s.leader = w;
        }
        return { kind: "collect", winner: w };
      }
      case "next": {
        if (s.phase !== "roundDone") throw new Error("Runde läuft noch");
        if (s.round >= s.rounds) {
          s.phase = "gameOver";
          return { kind: "gameOver" };
        }
        startRound(s);
        return { kind: "round" };
      }
      default:
        throw new Error("Unbekannte Aktion");
    }
  }

  function finishRound(s) {
    const delta = s.bids.map((b, p) => roundScore(b, s.won[p]));
    delta.forEach((d, p) => (s.scores[p] += d));
    s.history.push({
      round: s.round,
      dealer: s.dealer,
      trump: s.trump,
      trumpCard: s.trumpCard,
      bids: s.bids.slice(),
      won: s.won.slice(),
      delta,
      total: s.scores.slice(),
    });
    s.roundResult = s.history[s.history.length - 1];
    s.phase = "roundDone";
    s.toAct = null;
    addLog(s, "score", s.names.map((nm, p) => `${nm} ${s.bids[p]}/${s.won[p]} → ${delta[p] > 0 ? "+" : ""}${delta[p]}`).join(" · "));
  }

  /** Platzierung: gleiche Punkte = gleicher Platz (Gleichstand teilt den Sieg). */
  function ranking(s) {
    const order = [...Array(s.n).keys()].sort((a, b) => s.scores[b] - s.scores[a]);
    return order.map((p) => ({ p, score: s.scores[p], place: 1 + s.scores.filter((x) => x > s.scores[p]).length }));
  }

  /** Sind die Ansagen der anderen gerade unsichtbar? (Verdeckter Tipp: bis alle angesagt haben,
   *  Geheime Vorhersage: bis zum Rundenende) */
  function bidsHidden(s) {
    if (s.opts.geheim) return ["trump", "bid", "play", "trickDone"].includes(s.phase);
    if (s.opts.verdeckt) return s.phase === "trump" || s.phase === "bid";
    return false;
  }

  /** Was Spieler p weiß – Grundlage für die KI (keine fremden Handkarten). */
  function viewFor(s, p) {
    const hell = s.opts.hellsehen && s.round === 1 && s.phase === "bid";
    return {
      n: s.n,
      me: p,
      round: s.round,
      dealer: s.dealer,
      trump: s.trump,
      trumpCard: s.trumpCard,
      bids: s.bids.map((b, q) => (q !== p && bidsHidden(s) ? null : b)),
      won: s.won.slice(),
      trick: s.trick.map((t) => ({ ...t })),
      played: s.played.slice(),
      voids: s.voids.map((v) => v.slice()),
      counts: s.hands.map((h) => h.length),
      // Bei „Hellsehen“ sieht man in der ersten Runde nur die Karten der anderen
      known: s.hands.map((h, q) => (hell ? (q === p ? null : h.slice()) : q === p ? h.slice() : null)),
      forbidden: forbiddenBid(s),
      zfrei: s.opts.zfrei,
      pm1: s.opts.pm1,
    };
  }

  const W = {
    ZAUBERER, NARR, SUITS, suitOf, valueOf, isZ, isN, cardName, shuffle, leadSuit, legalFrom, winnerIdx,
    roundScore, newGame, startRound, act, legal, legalBids, forbiddenBid, ranking, viewFor, sortHand, bidsHidden,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = W;
  else root.W = W;
})(typeof window !== "undefined" ? window : globalThis);
