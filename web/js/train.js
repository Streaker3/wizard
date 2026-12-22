/* Wizard – Trainingsmodus: erklärt, was die KI an deiner Stelle tun würde und warum.
 *
 * explainBid(G)        → Karten-Rechnung (Faustregel), Simulation (erwartete Punkte je Ansage), Schwer-Netz, Hinweise
 * explainCard(G, card) → erwartete Punkte je erlaubter Karte, KI-Karte, Begründung für deine und die KI-Karte
 * Nur Daten und Texte – die Anzeige macht app.js. Läuft auch in Node (tests/test_train.js).
 */
(function (root) {
  "use strict";
  const W = root.W || (typeof require !== "undefined" ? require("./engine.js") : null);
  const AI = root.AI || (typeof require !== "undefined" ? require("./ai.js") : null);
  const { suitOf, valueOf, isZ, isN, winnerIdx, legalFrom, SUITS } = W;
  const i18 = root.i18 || ((s, ...v) => (s.raw ? s.reduce((a, x, i) => a + v[i - 1] + x) : s));   // im Test (Node) ohne Sprachtabelle
  const cardName = (c) => i18(W.cardName(c));
  const ME = 0;
  const col = (s) => i18(SUITS[s].color);

  // ------------------------------------------------------------------ Ansage

  /** Dieselbe Rechnung wie AI.estimateTricks, aber Karte für Karte aufgeschlüsselt. */
  function bidBreakdown(hand, trump, n, round) {
    const crowd = (n - 3) * 0.06 + Math.min(round, 15) * 0.004;
    const rows = [];
    let t = 0;
    for (const c of hand) {
      let v = 0, why = "";
      if (isZ(c)) { v = 0.95; why = i18("gewinnt fast immer"); }
      else if (isN(c)) { v = 0; why = i18("gewinnt nie"); }
      else {
        const k = valueOf(c);
        if (suitOf(c) === trump) {
          v = k >= 12 ? 0.85 : k >= 9 ? 0.6 - crowd : k >= 5 ? 0.35 - crowd : 0.18;
          why = k >= 12 ? i18("hoher Trumpf") : k >= 9 ? i18("mittlerer Trumpf") : i18("niedriger Trumpf");
        } else {
          v = k === 13 ? 0.7 - crowd * 2 : k === 12 ? 0.42 - crowd * 2 : k === 11 ? 0.2 - crowd : 0;
          why = k >= 11 ? i18("hohe Farbkarte, kann gestochen werden") : i18("zu niedrig");
        }
      }
      // wie AI.estimateTricks: keine Untergrenze je Karte (bei vielen Spielern kann eine Farbkarte leicht negativ zählen)
      t += v;
      rows.push({ c, v, why });
    }
    const extra = [];
    const trumps = hand.filter((c) => c < 52 && suitOf(c) === trump).length;
    if (trumps >= 3) { const b = (trumps - 2) * 0.2; t += b; extra.push({ text: i18`${trumps} Trümpfe: lange Trumpffarbe`, v: b }); }
    if (round === 1 && n >= 5) { extra.push({ text: i18`Runde 1 mit ${n} Spielern: ×0,8`, v: t * 0.8 - t }); t *= 0.8; }
    if (crowd > 0.05) extra.push({ text: i18`${n} Spieler, ${round} Karten: Farbkarten etwas schwächer`, v: null });
    rows.sort((a, b) => b.v - a.v);
    return { rows, extra, total: Math.max(0, t) };
  }

  function softmaxBids(G) {
    const NN = root.NN;
    if (!NN || !NN.ready || !NN.forward) return null;
    const hell = G.opts.hellsehen && G.round === 1;
    if (hell) return null; // das Netz kennt Hellsehen nicht
    const { logits } = NN.forward(NN.observe(G, ME));
    const legal = W.legalBids(G);
    const mx = Math.max(...legal.map((b) => logits[4 + b]));
    const e = legal.map((b) => Math.exp(logits[4 + b] - mx));
    const sum = e.reduce((a, b) => a + b, 0);
    return legal.map((b, i) => ({ b, p: e[i] / sum })).sort((a, b) => b.p - a.p);
  }

  function explainBid(G) {
    const hell = G.opts.hellsehen && G.round === 1;
    const hand = hell ? null : G.hands[ME];
    const sim = AI.advise(G, ME); // {bid, ev:[{b, ev}]}
    const legal = W.legalBids(G);
    const ev = sim.ev.filter((e) => legal.includes(e.b));
    const notes = [];
    const f = W.forbiddenBid(G);
    if (f !== null && f !== undefined && f >= 0) notes.push(i18`Plus/minus Eins: ${f} ist für dich verboten (sonst gingen die Ansagen genau auf).`);
    const known = W.bidsHidden(G) ? [] : G.bids.filter((b, p) => p !== ME && b !== null);
    if (known.length) {
      const s = known.reduce((a, b) => a + b, 0);
      notes.push(i18`Die anderen haben zusammen ${s} von ${G.round} Stichen angesagt${s > G.round ? i18(" – es wird ein Kampf um Stiche") : s < G.round - 1 ? i18(" – es bleiben Stiche übrig") : ""}.`);
    }
    if (G.dealer === ME) notes.push(i18("Du bist Geber: Du sagst als Letzter an und kennst alle anderen Ansagen."));
    else if ((G.dealer + 1) % G.n === ME) notes.push(i18("Du sagst als Erster an und spielst auch als Erster aus."));
    if (G.trump === null || G.trump === undefined) notes.push(i18("Kein Trumpf in dieser Runde: Nur Zauberer und hohe Karten zählen."));
    if (hell) notes.push(i18("Hellsehen: Du kennst deine eigene Karte nicht – die KI rechnet mit den Karten der anderen."));
    return {
      ai: sim.bid,
      ev,
      breakdown: hand ? bidBreakdown(hand, G.trump, G.n, G.round) : null,
      nn: softmaxBids(G),
      notes,
      samples: Math.max(20, Math.min(120, Math.round(2400 / (G.round + 1)))),
    };
  }

  // ------------------------------------------------------------------ Karte

  /** Karten, die du nicht siehst (bei anderen auf der Hand oder nicht ausgeteilt). */
  function unseen(G) {
    const seen = new Set([...G.hands[ME], ...G.played, ...G.trick.map((t) => t.c)]);
    if (G.trumpCard !== null && G.trumpCard !== undefined) seen.add(G.trumpCard);
    const out = [];
    for (let c = 0; c < 60; c++) if (!seen.has(c)) out.push(c);
    return out;
  }

  /** Welche unbekannten Karten könnten c (bzw. den Stich mit c) noch schlagen? → {hi, tr, z, total} */
  function threats(G, c, trickCards) {
    const out = { hi: 0, tr: 0, z: 0, total: 0 };
    if (isZ(c) || trickCards.some(isZ)) return out;
    if (G.n - trickCards.length - 1 <= 0) return out;
    const hasTrump = G.trump !== null && G.trump !== undefined;
    for (const u of unseen(G)) {
      if (isZ(u)) { out.z++; continue; }
      if (isN(u) || isN(c)) continue;
      const s = suitOf(u);
      if (hasTrump && s === G.trump && suitOf(c) !== G.trump) out.tr++;
      else if (s === suitOf(c) && valueOf(u) > valueOf(c)) out.hi++;
    }
    out.total = out.hi + out.tr + out.z;
    return out;
  }
  function threatText(c, th) {
    const bits = [];
    if (th.hi) bits.push(i18`${th.hi} höhere ${col(suitOf(c))}`);
    if (th.tr) bits.push(i18`${th.tr} Trümpfe`);
    if (th.z) bits.push(i18`${th.z} Zauberer`);
    return bits.join(", ");
  }

  function reason(G, c, evOf) {
    const trick = G.trick.map((t) => t.c);
    const need = G.bids[ME] - G.won[ME];
    const last = trick.length === G.n - 1;
    const name = cardName(c);
    const cards = trick.concat(c);
    const winsNow = winnerIdx(cards, G.trump) === cards.length - 1;
    const parts = [];
    if (need > 0) {
      if (!trick.length) {
        if (isZ(c)) parts.push(i18`Du brauchst noch ${need} Stich${need > 1 ? "e" : ""}: Mit dem Zauberer holst du einen sicher.`);
        else if (isN(c)) parts.push(i18`Der Narr macht keinen Stich – du gibst das Ausspielen ab, obwohl du noch ${need} brauchst.`);
        else {
          const th = threats(G, c, []);
          parts.push(th.total === 0 ? i18`${name} kann niemand mehr schlagen – ein sicherer Stich.` : i18`${name} spielt auf Stich. Noch unbekannt und gefährlich: ${threatText(c, th)}.`);
        }
      } else if (winsNow) {
        if (last) parts.push(i18`${name} gewinnt den Stich sicher – du bist als Letzter dran.`);
        else {
          const th = threats(G, c, trick);
          parts.push(isZ(c) ? i18("Der Zauberer gewinnt den Stich sicher.") : th.total === 0 ? i18`${name} liegt vorn und ist nicht mehr zu schlagen.` : i18`${name} liegt vorn, aber nach dir könnte noch etwas drüber kommen (unbekannt: ${threatText(c, th)}).`);
        }
      } else {
        parts.push(isN(c) ? i18("Diesen Stich kannst du nicht holen – der Narr wird abgeworfen.") : i18`${name} gewinnt diesen Stich nicht – sie wird abgeworfen, damit bessere Karten für später bleiben.`);
      }
    } else {
      const over = need < 0 ? i18` (du hast schon ${-need} zu viel)` : "";
      if (!trick.length) {
        parts.push(isN(c) ? i18`Du willst keinen Stich mehr${over}: Der Narr kann nie gewinnen.` : isZ(c) ? i18`Der Zauberer holt einen Stich, den du nicht willst${over}.` : i18`Du willst keinen Stich mehr${over}: ${name} spielt niedrig aus.`);
      } else if (!winsNow) {
        parts.push(isN(c) ? i18`Der Narr verliert sicher – gut, du willst keinen Stich mehr${over}.` : i18`${name} verliert den Stich – gut, du willst keinen mehr${over}. So wirst du eine hohe Karte los.`);
      } else {
        parts.push(i18`${name} gewinnt den Stich – den willst du eigentlich nicht${over}.`);
      }
    }
    return parts.join(" ");
  }

  const keyOf = (c) => (isZ(c) ? "Z" : isN(c) ? "N" : c);

  function explainCard(G, card) {
    const legal = legalFrom(G.hands[ME], G.trick.map((t) => t.c), G.opts.zfrei);
    const sim = AI.advise(G, ME); // {card, ev:[{c, ev}]}
    const evMap = new Map(sim.ev.map((e) => [keyOf(e.c), e.ev]));
    const ev = [];
    const seenKey = new Set();
    for (const c of legal) {
      const k = keyOf(c);
      if (seenKey.has(k)) continue;
      seenKey.add(k);
      ev.push({ c, ev: evMap.has(k) ? evMap.get(k) : 0 });
    }
    ev.sort((a, b) => b.ev - a.ev);
    const ai = sim.card;
    const evOf = (c) => (evMap.has(keyOf(c)) ? evMap.get(keyOf(c)) : 0);
    const same = keyOf(ai) === keyOf(card);
    const loss = same ? 0 : Math.max(0, evOf(ai) - evOf(card));
    return {
      ai, mine: card, same, loss, ev,
      whyAI: reason(G, ai, evOf),
      whyMine: same ? null : reason(G, card, evOf),
    };
  }

  const Train = { explainBid, explainCard, bidBreakdown, reason, threats };
  if (typeof module !== "undefined" && module.exports) module.exports = Train;
  else root.Train = Train;
})(typeof window !== "undefined" ? window : globalThis);
