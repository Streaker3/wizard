"use strict";
/* Wizard – Oberfläche und Spielleitung im Browser. Regeln: js/engine.js, KI: js/ai.js, Karten: js/cards.js */

const { cardHTML, suitChip } = Cards;
const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};
const TOUCH = matchMedia("(hover: none)").matches;
const FAST = location.search.includes("fast");
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* egal */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } },
};

// Tempo: [Label, Pause vor Gegnerzug, Stich liegen lassen]
const SPEEDS = [[i18("🐢 Langsam"), 1300, 2100], [i18("🐇 Normal"), 800, 1350], [i18("⚡ Schnell"), 330, 750]];
let speed = +store.get("wz-speed", 1) % 3;

const OPP_NAMES = ["Berta", "Konrad", "Hilde", "Gustav", "Merlin"];
const AVATAR_KEY = ["du", "berta", "konrad", "hilde", "gustav", null];
const SEAT_COLORS = ["#c8372d", "#2f6fbd", "#1b9e77", "#7b52c4", "#c07a0c", "#d0508a"];
// ------------------------------------------------------------------ Besucherzähler (GoatCounter, ohne Cookies)
/** Ereignis zählen, z. B. „Wizard · Start · 4 Spieler · Schwer“ – im Dashboard unter streaker3.goatcounter.com */
function track(...parts) {
  try { const gc = window.goatcounter; if (gc && gc.count) gc.count({ path: parts.join(" · "), title: parts.join(" · "), event: true }); } catch (e) { /* Zähler blockiert */ }
}
const scoreBucket = (s, w = 50) => { const lo = Math.floor(s / w) * w; return `${lo} bis ${lo + w - 1} Punkte`; };
const LV_TRACK = { leicht: "Leicht", mittel: "Mittel", schwer: "Schwer", profi: "Profi", unmoeglich: "Unmöglich" };
const LEVEL_NAME = { leicht: i18("Leicht"), mittel: i18("Mittel"), schwer: i18("Schwer"), profi: i18("Schwer"), unmoeglich: i18("Unmöglich") };
const LV_HINT = "Alle Computergegner spielen als Team gegen dich: Wer gerade vorne liegt, ist Kapitän, die anderen helfen ihm. Deine Karten sehen sie nicht.";

let G = null;            // Spielzustand (W.newGame)
let cfg = null;          // { name, n, level, opts }
let botTimer = null;
let busy = false;        // Animation läuft -> keine Eingaben
let bubbles = {};        // p -> { html, until }
let tip = null;          // Tipp der KI für den aktuellen Zug
let coach = null;        // Mitschrift für den Rückblick nach der Partie (js/coach.js)
let coinPop = {};        // p -> Anzahl Münzen, die gerade neu gefüllt wurden
let dealAnim = false;    // nächste Darstellung: Austeilen animieren
let revealUntil = 0;     // bis wann der Rundenstart-Ablauf läuft (Stapel in der Mitte)
// Rundenstart als feste Abfolge: Stapel kommt in die Mitte und teilt aus → Trumpf wird umgedreht
// → Hintergrund färbt sich → Stapel gleitet zur Seite, erst dann wird angesagt
const INTRO = { deal: 520, flip: 1600, tint: 2350, aside: 3300 };
let intro = { flipped: true, flipAnim: false, tinted: true };
function startReveal() {
  if (FAST) { intro = { flipped: true, flipAnim: false, tinted: true }; return; }
  intro = { flipped: false, flipAnim: false, tinted: false };
  revealUntil = Date.now() + INTRO.aside;
  BG.tint(null);
  // Umdrehen: verdeckte Karte schnell zuklappen, Vorderseite schnell aufklappen
  setTimeout(() => {
    const back = document.querySelector("#trump-card > div");
    if (back && !FAST) back.classList.add("flip-out");
  }, INTRO.flip - 150);
  setTimeout(() => {
    if (!G) return;
    intro.flipped = true; intro.flipAnim = true;
    renderCenter(); renderActions();
    intro.flipAnim = false;
    Snd.play(G.trumpCard !== null && W.isZ(G.trumpCard) ? "wizard" : "card");
    const tc = document.querySelector("#trump-card .wc");
    if (tc) setTimeout(() => FX.puff(tc, G.trumpCard !== null && W.isZ(G.trumpCard) ? "magic" : "gold", 30), 600);
  }, INTRO.flip);
  setTimeout(() => { if (!G) return; intro.tinted = true; renderCenter(); }, INTRO.tint);
  setTimeout(() => G && render(), INTRO.aside + 30);
}
const introBusy = () => Date.now() < revealUntil;

// ------------------------------------------------------------------ Aufteilung des Tischs
const LAYOUT = {
  land: {
    name: "land", w: 1600, h: 900,
    trick: { x: 800, y: 330, rx: 200, ry: 112 },
    deck: { center: [800, 330, 1.35], aside: [470, 240, 0.8] },
    // beim Spielen liegt der Stapel oben links über dem linken Gegner (Berta), je nach Spielerzahl
    deckAside: { 3: [235, 190, 0.75], 4: [420, 118, 1.0], 5: [235, 135, 0.75], 6: [185, 165, 0.72] },
    bidboard: [800, 298],
    trumpPick: [800, 478],
    seats: {
      2: [[480, 50], [1120, 50]],
      3: [[235, 240], [1060, 40], [1365, 240]],   // Konrad etwas rechts, seine Stichkarte liegt oben zwischen Trumpf und ihm
      4: [[235, 270], [565, 40], [1035, 40], [1365, 270]],
      5: [[215, 300], [405, 40], [800, 32], [1195, 40], [1385, 300]],
    },
  },
  // Handy hochkant: schmale Bühne (430 breit), Höhe folgt dem Bildschirm – fast 1:1, damit Schrift und Knöpfe groß bleiben
  phone: {
    name: "phone", w: 430, h: 930,
    trick: { x: 215, y: 415, rx: 118, ry: 100 },
    trickN: { 5: { x: 215, y: 470, rx: 120, ry: 104 }, 6: { x: 215, y: 470, rx: 120, ry: 104 } },
    deck: { center: [215, 400, 1.15], aside: [64, 218, 0.85] },
    deckAside: { 3: [64, 232, 0.85], 4: [64, 232, 0.85], 5: [58, 328, 0.7], 6: [58, 328, 0.7] },
    bidboard: [215, 300],
    trumpPick: [215, 480],
    seats: {
      2: [[108, 72], [322, 72]],
      3: [[73, 72], [215, 72], [357, 72]],
      4: [[108, 72], [322, 72], [108, 172], [322, 172]],
      5: [[73, 72], [215, 72], [357, 72], [108, 172], [322, 172]],
    },
  },
  // Handy quer: flache Bühne (860 breit), Höhe folgt dem Bildschirm – gleiche Schriftgrößen wie hochkant
  pland: {
    name: "pland", w: 860, h: 423,
    trick: { x: 430, y: 160, rx: 150, ry: 22 },
    deck: { center: [430, 165, 0.9], aside: [178, 172, 0.8] },
    bidboard: [430, 62],
    trumpPick: [430, 120],
    seats: {
      2: [[70, 80], [790, 80]],
      3: [[70, 80], [430, 6], [790, 80]],
      4: [[70, 80], [345, 6], [515, 6], [790, 80]],
      5: [[70, 80], [340, 6], [485, 6], [630, 6], [790, 80]],
    },
  },
  port: {
    name: "port", w: 800, h: 1560,
    trick: { x: 400, y: 770, rx: 225, ry: 130 },
    deck: { center: [400, 700, 1.4], aside: [95, 585, 0.65] },
    bidboard: [400, 820],
    trumpPick: [400, 850],
    seats: {
      2: [[220, 110], [580, 110]],
      3: [[160, 330], [400, 110], [640, 330]],
      4: [[160, 330], [270, 110], [530, 110], [640, 330]],
      5: [[150, 330], [150, 110], [400, 110], [650, 110], [650, 330]],
    },
  },
};
let L = LAYOUT.land;
let stageScale = 1;

/** Sicherer Bereich (iPhone-Notch, Kamera-Insel, Home-Balken): Abstände in px aus env(safe-area-inset-*) */
function safeArea() {
  const p = $("#safe-probe");
  if (!p) return { t: 0, r: 0, b: 0, l: 0 };
  const cs = getComputedStyle(p);
  return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
}

// Grundpositionen der Handy-Gegner (ohne Rand-Abstände); fit() rechnet daraus die aktuellen Plätze
const PHONE_SEATS = JSON.parse(JSON.stringify(LAYOUT.phone.seats)), PHONE_DECK = JSON.parse(JSON.stringify(LAYOUT.phone.deckAside));
/** Handy quer: Plätze für eine Bühne der Breite W (Mitte und rechter Rand wandern mit), plus sichere Ränder */
function plandSeats(W, sa) {
  const c = W / 2, L0 = 70 + sa.l, R0 = W - 70 - sa.r;
  return {
    2: [[L0, 80], [R0, 80]],
    3: [[L0, 80], [c, 6 + sa.t], [R0, 80]],
    4: [[L0, 80], [c - 85, 6 + sa.t], [c + 85, 6 + sa.t], [R0, 80]],
    5: [[L0, 80], [c - 145, 6 + sa.t], [c, 6 + sa.t], [c + 145, 6 + sa.t], [R0, 80]],
  };
}

function fit() {
  if (scrollX || scrollY) scrollTo(0, 0);
  const sa0 = safeArea();
  const vw = innerWidth, vh = innerHeight;
  // Hochkant/quer wird am sicheren Bereich entschieden
  const w = vw - sa0.l - sa0.r, h = vh - sa0.t - sa0.b;
  const port = h > w * 1.15;
  const phone = port && w < 700;
  const pland = !port && h < 560;           // Handy quer (oder sehr flaches Fenster)
  const nl = phone ? LAYOUT.phone : pland ? LAYOUT.pland : port ? LAYOUT.port : LAYOUT.land;
  const st = $("#stage");
  if (nl !== L) {
    L = nl;
    st.classList.toggle("port", port && !phone);
    st.classList.toggle("phone", phone || pland);   // gemeinsame Handy-Größen (Schrift, Knöpfe, Gegner)
    st.classList.toggle("pland", pland);            // nur quer: andere Anordnung
    // Handy: Rundeninfo nach oben links, Deck-Knopf zu den Knöpfen oben rechts
    if (phone || pland) { st.appendChild($("#plaque")); $("#top-buttons").prepend($("#deckbtn")); }
    else { $("#dock").appendChild($("#plaque")); $("#dock").appendChild($("#deckbtn")); }
  }
  let left, top;
  if (phone || pland) {
    // Handy: Bühne füllt den ganzen Bildschirm (keine leeren Ränder); nur die Bedienelemente halten Abstand
    // zu Notch, Kamera-Insel und Home-Balken (--sa-* in Bühnen-Pixeln)
    let W, H;
    if (phone) {
      W = 430; stageScale = vw / W; H = Math.round(vh / stageScale);
      if (H < 700) { H = 700; stageScale = vh / H; W = Math.round(vw / stageScale); }
    } else {
      H = Math.round(Math.min(520, Math.max(380, vh))); stageScale = vh / H; W = Math.round(Math.max(700, vw / stageScale));
    }
    const sa = { t: sa0.t / stageScale, r: sa0.r / stageScale, b: sa0.b / stageScale, l: sa0.l / stageScale };
    L.w = W; L.h = H; L.sa = sa;
    st.style.width = `${W}px`; st.style.height = `${H}px`;
    ["t", "r", "b", "l"].forEach((k) => st.style.setProperty(`--sa-${k}`, `${sa[k].toFixed(1)}px`));
    st.style.setProperty("--stage-h", `${H}px`);
    if (phone) {
      // Gegner und Ansage-Tafel rutschen um den oberen Rand nach unten
      for (const n in PHONE_SEATS) L.seats[n] = PHONE_SEATS[n].map(([x, y]) => [x, y + sa.t]);
      L.bidboard = [215, 300 + sa.t];
      for (const n in PHONE_DECK) L.deckAside[n] = [PHONE_DECK[n][0], PHONE_DECK[n][1] + sa.t, PHONE_DECK[n][2]];
    } else {
      L.seats = plandSeats(W, sa);
      L.trick = { ...L.trick, x: W / 2 };
      L.deck = { center: [W / 2, 165, 0.9], aside: [178 + sa.l, 172, 0.8] };
      // Ansage-Tafel genau in die Lücke zwischen Trumpfkarte (links) und Hilde (rechts)
      const le = 178 + sa.l + 36, re = W - 138 - sa.r - 6;
      L.bidboard = [(le + re) / 2, 62 + sa.t];
      st.style.setProperty("--bbw", `${Math.round(Math.min(430, re - le))}px`);
      L.trumpPick = [W / 2, 120];
    }
    left = vw / 2; top = vh / 2;
  } else {
    st.style.width = ""; st.style.height = "";
    stageScale = Math.min(w / L.w, h / L.h);
    left = sa0.l + w / 2; top = sa0.t + h / 2;
  }
  if (G) render();
  if (window.FX) FX.resize();
  if (window.BG) BG.resize();
  st.style.left = `${left}px`;
  st.style.top = `${top}px`;
  st.style.transform = `translate(-50%, -50%) scale(${stageScale})`;
  $("#banner-wrap").style.transform = `translate(-50%, -50%) scale(${Math.min(1, stageScale * 1.15)})`;
}
window.addEventListener("resize", fit);
const refitSoon = () => [0, 120, 350, 700].forEach((ms) => setTimeout(() => { fit(); fitPanel(); }, ms));
window.addEventListener("orientationchange", refitSoon);
if (window.visualViewport) visualViewport.addEventListener("resize", () => setTimeout(fit, 60));

const isMe = (p) => p === 0;
/** Angezeigter Name: „Du“ (Standardname) erscheint in der gewählten Sprache */
const shownName = (n) => (n === "Du" ? i18("Du") : n);
const pName = (p) => shownName(G.names[p]);
const nameOf = (p) => (isMe(p) ? i18("Du") : pName(p));
const cName = (c) => i18(W.cardName(c));
const sColor = (s) => i18(W.SUITS[s].color);
const seatPos = (p) => L.seats[G.n - 1][p - 1];

function avatarHTML(p) {
  const k = AVATAR_KEY[p];
  if (PixelArt.ok) return `<div class="avatar av-${k || "merlin"}"></div>`;
  if (!k) return `<div class="avatar">🧙</div>`;
  return `<div class="avatar" style="background-image:url(assets/avatar_${k}.webp)"></div>`;
}

// ------------------------------------------------------------------ Ton (Effekte + interaktive Musik: js/sound.js)
const MVOL = { leise: 0.3, mittel: 0.55, laut: 0.85 };
let musicVol = store.get("wz-mvol", "mittel");
Sound.on = store.get("wz-sound", "1") !== "0";
Music.vol = MVOL[musicVol] || 0.55;
Music.on = store.get("wz-music", "1") !== "0";
const Snd = {
  get on() { return Sound.on; },
  set on(v) { Sound.on = v; },
  init() { Sound.init(); },
  play(name) { if (!FAST) Sound.play(name); },
};
// Ton darf auf dem iPhone erst nach einer Berührung starten
document.addEventListener("pointerdown", () => { if (Sound.on || Music.on) Sound.init(); if (Music.on) Music.start(); }, true);
/** Spielzustand für die Musik: Runde, Spannung (auf Kurs / knapp / verloren), du bist dran, Training, dunkel */
function musicState() {
  if (!G || $(".panel.start")) return { menu: true, training: TRAIN };
  const s = { menu: false, round: G.round, rounds: G.rounds, training: TRAIN, tension: "ok",
    myTurn: G.toAct === 0 && (G.phase === "play" || G.phase === "bid") };
  s.dark = (cfg && cfg.level === "unmoeglich") || Math.max(...G.scores.slice(1)) - G.scores[0] > 100;
  if ((G.phase === "play" || G.phase === "trickDone") && G.bids[0] !== null) {
    const need = G.bids[0] - G.won[0];
    const left = G.hands[0].length + (G.phase === "play" && G.trick.some((t) => t.p === 0) ? 1 : 0);
    const strong = G.hands[0].some((c) => W.isZ(c) || (G.trump !== null && c < 52 && W.suitOf(c) === G.trump && W.valueOf(c) >= 11));
    if (need < 0 || need > left) s.tension = "lost";
    else if ((need > 0 && need >= left) || (need === 0 && strong && left > 0)) s.tension = "tight";
  }
  return s;
}

// ------------------------------------------------------------------ Darstellung
function render() {
  if (!G) return;
  Music.setState(musicState());
  renderSeats();
  renderCenter();
  // erst die untere Leiste (Hand bestimmt ihre Höhe), dann Stich und Ansage-Tafel, die über ihr enden müssen
  renderMe();
  renderHand();
  renderTrick();
  renderBidboard();
  renderActions();
  renderLog();
}

/** Ist die Ansage von p für dich gerade verborgen? (Verdeckter Tipp / Geheime Vorhersage) */
const hiddenBid = (p) => p !== 0 && W.bidsHidden(G);

/** Gezeigte Stiche: Der gerade fertige Stich zählt erst, wenn seine Karten zum Gewinner geflogen sind (collect). */
const wonShown = (p) => (G.won[p] || 0) - (G.phase === "trickDone" && G.pending && G.pending.winner === p ? 1 : 0);

function coinsHTML(p) {
  const bid = G.bids[p];
  if (bid === null || bid === undefined) {
    if (G.phase === "bid" && G.toAct === p) return i18`<div class="coins"><span class="lbl">überlegt<span class="dots"></span></span></div>`;
    if (G.phase === "trump" || G.phase === "bid") return i18`<div class="coins"><span class="lbl">noch keine Ansage</span></div>`;
    return `<div class="coins"></div>`;
  }
  const won = wonShown(p);
  if (hiddenBid(p)) return i18`<div class="coins"><span class="lbl">Ansage <b>?</b>${won ? i18` · ${won} Stich${won === 1 ? "" : "e"}` : ""}</span></div>`;
  const fresh = coinPop[p] || 0;
  let h = i18`<div class="coins"><span class="lbl albl">Ansage <b>${bid}</b></span>`;
  if (bid === 0) h += `<span class="coin zero ${won > 0 ? "bad" : ""}">${won > 0 ? i18`${won} zu viel` : i18("keinen")}</span>`;
  for (let i = 0; i < Math.max(bid, won); i++) {
    const cls = i < bid ? (i < won ? "got" : "") : "over";
    if (bid === 0) break;
    h += `<span class="coin ${cls} ${i >= won - fresh && i < won ? "pop" : ""}"></span>`;
  }
  return h + "</div>";
}

function badgesHTML(p) {
  let h = "";
  if (G.dealer === p) h += i18`<span class="badge dealer" title="Geber: hat ausgeteilt">GEBER</span>`;
  if (G.phase === "gameOver") {
    const top = Math.max(...G.scores);
    if (G.scores[p] === top) h += `<span class="badge crown">👑</span>`;
  }
  return h;
}

function bubbleHTML(p) {
  const b = bubbles[p];
  return b && b.until > Date.now() ? `<div class="bubble">${b.html}</div>` : "";
}

function tricksHTML(p) {
  const n = wonShown(p);
  return `<div class="tricks ${n ? "" : "none"}" data-tricks="${p}">${n ? cardHTML(null) + `<span class="cnt">${n}</span>` : ""}</div>`;
}

/** Wer beginnt gerade: beim Ansagen der linke Nachbar des Gebers, beim Spielen wer den Stich eröffnet */
function starterOf() {
  if (!G) return null;
  if (G.phase === "trump" || G.phase === "bid") return (G.dealer + 1) % G.n;
  if (G.phase === "play") return G.trick.length ? G.trick[0].p : G.toAct;
  return null;
}
const starterTag = (p) => `<span class="startag">${G.phase === "play" ? i18("spielt aus") : i18("beginnt")}</span>`;

function renderSeats() {
  const box = $("#seats");
  box.innerHTML = "";
  const hell = G.opts.hellsehen && G.round === 1;
  for (let p = 1; p < G.n; p++) {
    const [x, y] = seatPos(p);
    const st = starterOf() === p;
    const s = el("div", `seat ${G.toAct === p ? "active" : ""} ${st ? "starter" : ""} ${x > L.w / 2 + 10 ? "rside" : ""}`);
    // nach dem Portal: Plätze nacheinander einblenden; wird neu gezeichnet, läuft die Animation an derselben Stelle weiter
    if (document.body.classList.contains("enter")) s.style.animationDelay = `${250 + p * 130 - (performance.now() - (window.__enterT0 || 0))}ms`;
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.dataset.p = p;
    if (L.name === "phone" && G.n >= 5) {
      // 5–6 Spieler: zwei Gegner-Reihen – die offenen Karten liegen gesammelt in einer Reihe darunter
      const cx = 250 + (p - 1 - (G.n - 2) / 2) * 62, cy = 262 + (L.sa ? L.sa.t : 0);
      s.style.setProperty("--sdx", `${cx - x}px`);
      s.style.setProperty("--sdy", `${cy - y}px`);
      s.classList.add("seen-row");
    } else if (L.name === "phone") s.style.setProperty("--sdx", `${x < 120 ? 86 : x < 260 ? 26 : 0}px`);
    if (L.name === "pland" && G.n >= 5 && y < 40) s.classList.add("seen-below");
    if (L.name === "pland" && G.n >= 5 && y < 40 && x < L.w * 0.35) s.classList.add("seen-nudge");   // Platz für die Karte links daneben
    if (L.name === "pland" && y >= 40 && x < L.w / 2) s.classList.add("seen-far");   // links: neben den Trumpf statt darüber
    const hand = G.hands[p];
    let cards;
    if (hell && hand.length) {
      cards = `<div class="seen" data-nm="${pName(p)}">${cardHTML(hand[0], "vision")}</div>`;
    } else {
      const step = Math.min(18, 190 / Math.max(1, hand.length));
      const w = hand.length ? 52 + step * (hand.length - 1) : 0;
      cards = `<div class="backs" data-backs="${p}" style="width:${w}px">${hand.map((_, i) => cardHTML(null).replace('class="wc back', `style="left:${i * step}px" class="wc back`)).join("")}</div>`;
    }
    s.innerHTML = i18`
      <div class="seat-head">
        <div class="avatar-wrap">${avatarHTML(p)}${badgesHTML(p)}</div>
        <div class="nameplate"><b>${pName(p)}</b><div class="sub"><span class="pts">${G.scores[p]}</span> Punkte</div>${st ? starterTag(p) : ""}</div>
        ${bubbleHTML(p)}
      </div>
      ${coinsHTML(p)}
      <div class="seat-cards">${cards}${tricksHTML(p)}</div>`;
    box.appendChild(s);
  }
}

function renderCenter() {
  // Stapel + Trumpfkarte: während Trumpfwahl und Ansage groß in der Mitte, beim Spielen an der Seite
  const deck = $("#deck");
  const left = G.trumpCard === null ? 0 : G.deckLeft - 1;
  const show = Math.max(G.deckLeft > 0 ? 1 : 0, Math.min(5, Math.ceil(left / 6)));
  deck.innerHTML = Array.from({ length: show }, (_, i) => cardHTML(null).replace('class="wc back', `style="left:${i * 1.5}px;top:${-i * 1.5}px" class="wc back`)).join("");
  const tc = $("#trump-card");
  tc.innerHTML = G.trumpCard === null ? "" : intro.flipped
    ? `<div class="${intro.flipAnim ? "flip-in" : ""}">${cardHTML(G.trumpCard)}</div>` : `<div>${cardHTML(null)}</div>`;
  tc.classList.toggle("hidden-trump", !intro.flipped);
  tc.classList.toggle("glow", G.phase === "trump");
  let lbl;
  if (!intro.flipped) lbl = i18`Trumpf wird aufgedeckt<span class="dots"></span>`;
  else if (G.trumpCard === null) lbl = i18`Letzte Runde: ${suitChip(null)}`;
  else if (W.isN(G.trumpCard)) lbl = i18`Narr: ${suitChip(null)}`;
  else if (W.isZ(G.trumpCard)) lbl = G.trump === null ? i18`Zauberer! ${nameOf(G.dealer)} ${isMe(G.dealer) ? i18("wählst") : i18("wählt")}` : i18`Gewählt: ${suitChip(G.trump)}`;
  else lbl = i18`Trumpf: ${suitChip(G.trump)}`;
  const zPicked = intro.flipped && G.trumpCard !== null && W.isZ(G.trumpCard) && G.trump !== null;
  $("#trump-lbl").innerHTML = zPicked && onPhone() ? suitChip(G.trump) : lbl;
  $("#trump-lbl").classList.toggle("zlbl", zPicked);
  const da = $("#deck-area");
  da.title = i18`${G.deckLeft} Karten nicht verteilt`;
  // Kurz nach dem Austeilen (und während ein Zauberer-Trumpf gewählt wird) liegt der Stapel groß in der Mitte
  const centered = G.phase === "trump" || ((G.phase === "bid" || G.phase === "play") && introBusy());
  const [x, y, sc] = centered ? L.deck.center : (L.deckAside && L.deckAside[G.n]) || L.deck.aside;
  da.style.left = `${x}px`;
  da.style.top = `${y}px`;
  da.style.setProperty("--sc", sc);
  da.classList.toggle("centered", centered);
  da.classList.toggle("empty", G.trumpCard === null && G.deckLeft === 0);
  BG.tint(intro.tinted ? G.trump : null);

  // Rundeninfo (rechts in der unteren Leiste)
  const sum = G.bids.reduce((a, b) => a + (b || 0), 0);
  const allBid = G.bids.every((b) => b !== null);
  let tag = "";
  if (allBid) tag = sum > G.round ? i18`<span class="tag hi">${sum - G.round} zu viel</span>` : sum < G.round ? i18`<span class="tag lo">${G.round - sum} übrig</span>` : i18`<span class="tag eq">genau</span>`;
  const pl = $("#plaque");
  pl.classList.toggle("mini", L.name === "pland" && G.n >= 6);
  const endBtn = G.phase === "roundDone" ? i18`<button class="btn small primary lastbtn" id="show-res2">Abrechnung</button>`
    : G.phase === "gameOver" ? i18`<button class="btn small primary lastbtn" id="show-end2">Ergebnis</button>`
    : G.lastTrick ? i18`<button class="btn small lastbtn" id="last-trick">↺ Letzter Stich</button>` : "";
  pl.innerHTML = i18`
    <div class="pq-round"><div class="lbl">Runde</div><div class="big">${G.round}<small>/${G.rounds}</small></div>${endBtn}</div>
    <div class="pq-rows">
      <div class="row"><span>Trumpf</span>${!intro.flipped ? `<span class="schip none">…</span>` : G.phase === "trump" ? i18`<span class="schip none">wird gewählt</span>` : suitChip(G.trump)}</div>
      <div class="row"><span>Angesagt</span><span>${tag && !W.bidsHidden(G) ? tag : ""}<b>${W.bidsHidden(G) ? "?" : sum}</b> / <b>${G.round}</b></span></div>
      <div class="row"><span>Stich</span><span><b>${Math.min(G.trickNo, G.round)}</b> / <b>${G.round}</b></span></div>
    </div>`;
  const lb = $("#last-trick");
  if (lb) lb.onclick = showLastTrick;
  const r2 = $("#show-res2");
  if (r2) r2.onclick = showRoundResult;
  const e2 = $("#show-end2");
  if (e2) e2.onclick = showResults;
  renderDeckBtn();
}

// Kartendeck (unten rechts): Klick zeigt alle 60 Karten, schon gespielte sind ausgegraut
function renderDeckBtn() {
  const b = $("#deckbtn");
  const out = G.played.length;
  b.innerHTML = i18`<div class="dstack">${cardHTML(null)}${cardHTML(null)}${cardHTML(null)}</div>
    <div class="dlbl">Deck</div><div class="dcnt"><b>${out}</b> gespielt</div>`;
  b.onclick = showDeck;
}
function showDeck() {
  if (!G) return;
  // „Unmöglich“: kein Kartenzählen – nur das Deck an sich, ohne gespielte Karten, Hand oder Stich
  const blind = cfg && cfg.level === "unmoeglich";
  const played = new Set(G.played);
  const inTrick = new Set(G.trick.map((t) => t.c));
  const mine = new Set(G.opts.hellsehen && G.round === 1 ? [] : G.hands[0] || []); // Hellsehen: eigene Karten bleiben geheim
  const cell = (c) => {
    const cls = blind ? "blind" : inTrick.has(c) ? "trick" : played.has(c) ? "gone" : c === G.trumpCard ? "trumpc" : mine.has(c) ? "mine" : "";
    return `<div class="dk ${cls}" data-c="${c}">${cardHTML(c)}</div>`;
  };
  const rows = [0, 1, 2, 3].map((s) => {
    const cs = Array.from({ length: 13 }, (_, i) => s * 13 + i);
    const left = blind ? "?" : cs.filter((c) => !played.has(c)).length;
    return i18`<div class="dk-row"><div class="dk-h">${suitChip(s)}<span>${left} übrig</span></div><div class="dk-cards">${cs.map(cell).join("")}</div></div>`;
  });
  const zn = [52, 53, 54, 55, 56, 57, 58, 59];
  const zl = blind ? "?" : zn.filter((c) => c < 56 && !played.has(c)).length, nl = blind ? "?" : zn.filter((c) => c >= 56 && !played.has(c)).length;
  rows.push(i18`<div class="dk-row dk-zn"><div class="dk-h"></div><div class="dk-cards">
    <div class="dk-zl">${Cards.specialChip("z")}<span>${zl} übrig</span></div>${zn.slice(0, 4).map(cell).join("")}
    <i class="dk-gap"></i>${zn.slice(4).map(cell).join("")}<div class="dk-zl r">${Cards.specialChip("n")}<span>${nl} übrig</span></div></div></div>`);
  const info = blind
    ? i18`<p class="sub dk-blindinfo">Bei <b>Unmöglich</b> gibt es keine Kartenübersicht. Hier siehst du nur, welche Karten es im Spiel gibt – nicht, welche schon gespielt wurden.</p>`
    : i18`<p class="sub">Runde ${G.round}: <b>${G.played.length}</b> von 60 Karten gespielt · ausgegraut = schon gespielt</p>
    <div class="dk-legend"><span><i class="lg mine"></i>deine Hand</span><span><i class="lg trick"></i>im Stich</span>${G.trumpCard !== null ? i18`<span><i class="lg trumpc"></i>Trumpfkarte</span>` : ""}<span><i class="lg gone"></i>gespielt</span></div>`;
  overlay(i18`<h2>Kartendeck</h2>
    ${info}
    <div class="dk-grid${blind ? " dk-blind" : ""}">${rows.join("")}</div>
    <button class="bigbtn alt" id="dk-close">Schließen</button>`, "deckview");
  $("#dk-close").onclick = closeOverlay;
  document.querySelectorAll("#overlay .dk").forEach((d) => {
    d.onclick = () => zoomCard(+d.dataset.c);
  });
}

/** Karte kippen: fx/fy = 0…1 (Position von Finger oder Maus auf der Karte); Glanz, Folie und Tiefe folgen */
function tiltCard(wc, fx, fy, k = 1) {
  if (!wc) return;
  fx = Math.max(0, Math.min(1, fx)); fy = Math.max(0, Math.min(1, fy));
  wc.style.setProperty("--ry", `${(fx - 0.5) * 26 * k}deg`);
  wc.style.setProperty("--rx", `${(0.5 - fy) * 22 * k}deg`);
  wc.style.setProperty("--mx", `${fx * 100}%`);
  wc.style.setProperty("--my", `${fy * 100}%`);
  wc.style.setProperty("--fx", fx.toFixed(3));
  wc.style.setProperty("--fy", fy.toFixed(3));
}

/** Großansicht einer Karte: Hintergrund abgedunkelt, Karte dreht sich unter Daumen oder Maus; Tippen daneben schließt */
function zoomCard(c) {
  if (!Number.isFinite(c)) return;
  const z = el("div", "", `<div class="zm-card">${cardHTML(c)}</div><div class="zm-hint">${TOUCH ? i18("Mit dem Finger drehen · tippen zum Schließen") : i18("Maus bewegen zum Drehen · klicken zum Schließen")}</div>`);
  z.id = "zoom";
  document.body.appendChild(z);
  Snd.play("tick");
  const wc = z.querySelector(".wc");
  let sx = 0, sy = 0, moved = false, down = false;
  const follow = (x, y) => {
    const r = wc.getBoundingClientRect();
    // auch neben der Karte noch kippen – nur eben bis zum Anschlag
    tiltCard(wc, (x - r.left) / r.width, (y - r.top) / r.height);
    wc.classList.add("tilting");
  };
  const rest = () => { wc.classList.remove("tilting"); tiltCard(wc, 0.5, 0.5, 0); };
  const close = () => {
    z.classList.add("out");
    document.removeEventListener("keydown", onKey, true);
    setTimeout(() => z.remove(), 160);
  };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  z.addEventListener("pointerdown", (e) => { down = true; moved = false; sx = e.clientX; sy = e.clientY; if (e.pointerType !== "mouse") follow(e.clientX, e.clientY); });
  z.addEventListener("pointermove", (e) => {
    if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 10) moved = true;
    if (e.pointerType === "mouse" || down) follow(e.clientX, e.clientY);
  });
  z.addEventListener("pointerup", (e) => {
    down = false;
    if (e.pointerType !== "mouse") rest();
    if (!moved) close();
  });
  z.addEventListener("pointercancel", () => { down = false; rest(); });
  z.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") rest(); });
}

// Nach der letzten Ansage bleibt die Übersicht kurz stehen, dann zeigt ein Stempel,
// wie weit die Ansagen über oder unter der Stichzahl liegen – erst danach geht es los
const BID_HOLD = { stamp: 700, end: 2300 };
let bidHold = { until: 0, stampAt: 0 };
const holdBusy = () => Date.now() < bidHold.until;
function startBidHold() {
  if (FAST) return;
  const now = Date.now();
  bidHold = { until: now + BID_HOLD.end, stampAt: now + BID_HOLD.stamp };
  setTimeout(() => {
    if (!G) return;
    renderBidboard();
    if (W.bidsHidden(G)) return;
    const d = G.bids.reduce((a, b) => a + b, 0) - G.round;
    Snd.play(d === 0 ? "good" : "stamp");
    const st = document.querySelector("#bidboard .bstamp");
    if (st) FX.puff(st, d > 0 ? "blood" : d < 0 ? "storm" : "gold", 26);
  }, BID_HOLD.stamp);
  setTimeout(() => G && render(), BID_HOLD.end + 20);
}
function stampHTML(d) {
  const cls = d > 0 ? "hi" : d < 0 ? "lo" : "eq";
  const big = d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "±0";
  const txt = d > 0 ? i18`${d} Stich${d === 1 ? "" : "e"} mehr angesagt als es gibt – es wird gekämpft!`
    : d < 0 ? i18`${-d} Stich${d === -1 ? "" : "e"} weniger angesagt – jemand bekommt mehr als gewollt`
    : i18("Genau aufgeteilt – jeder Stich ist verplant");
  // nur beim ersten Erscheinen einknallen, spätere Neuzeichnungen ohne Animation
  const fresh = Date.now() < bidHold.stampAt + 120;
  return `<div class="bstamp ${cls} ${fresh ? "" : "still"}"><b>${big}</b><span>${txt}</span></div>`;
}

/** Ansage-Knöpfe auf Reihen verteilen: bis 8 Knöpfe (0–7) eine Reihe; danach wächst die erste Reihe
 *  von 0–6 bis höchstens 0–8, der Rest kommt in Reihen zu je 9 darunter. */
function bidRows(count) {
  const all = [...Array(count).keys()];
  // Handy: gleichmäßige Reihen, die in die Tafel passen (hochkant 7, quer 10 pro Reihe)
  if (L.name === "phone" || L.name === "pland") {
    const per = L.name === "phone" ? 7 : 8, n = Math.ceil(count / per), size = Math.ceil(count / n);
    return Array.from({ length: n }, (_, i) => all.slice(i * size, (i + 1) * size));
  }
  if (count <= 8) return [all];
  const first = Math.min(9, count - 2);
  const rows = [all.slice(0, first)];
  for (let i = first; i < count; i += 9) rows.push(all.slice(i, i + 9));
  return rows;
}

/** Übersicht der Ansagen in der Tischmitte (nur während Trumpfwahl und Ansage) */
function renderBidboard() {
  const bb = $("#bidboard");
  // Zauberer aufgedeckt und du bist Geber: Farbwahl groß unter dem Stapel
  if (G.phase === "trump" && intro.flipped && G.toAct === 0) {
    const [x, y] = L.trumpPick;
    bb.style.left = `${x}px`;
    bb.style.top = `${y}px`;
    bb.className = "show pick";
    bb.innerHTML = i18`<div class="bq">🧙 Zauberer aufgedeckt – du bestimmst den Trumpf</div>
      <div class="btns">${[0, 1, 2, 3].map((s) => `<button class="btn suit big s${s}" data-suit="${s}"><i>${Cards.icon(s)}</i>${sColor(s)}</button>`).join("")}</div>
      <div class="bsum">Schau dir ruhig vorher deine Karten an.</div>`;
    bb.querySelectorAll("[data-suit]").forEach((b) => (b.onclick = () => humanAct({ type: "trump", suit: +b.dataset.suit })));
    keepAboveDock(bb, y);
    return;
  }
  bb.classList.remove("pick");
  const hold = holdBusy() && G.phase === "play";
  const on = (G.phase === "bid" && !introBusy()) || hold;
  bb.classList.toggle("hold", hold);
  bb.classList.toggle("show", on);
  if (!on) { bb.innerHTML = ""; return; }
  let [x, y] = L.bidboard;
  const hellR1 = G.opts.hellsehen && G.round === 1 && G.phase === "bid";
  bb.classList.toggle("inhand", false);
  if (hellR1 && L.name === "phone" && G.n >= 5) y = 362 + (L.sa ? L.sa.t : 0);   // unter der Reihe der offenen Gegnerkarten
  if (hellR1 && L.name === "pland") {
    // quer: Tafel in den Bereich der eigenen Hand (dort liegt nur eine Karte, die rutscht nach rechts)
    const d = $("#dock"), sb = $("#sortbar");
    const left = (sb ? sb.offsetLeft + sb.offsetWidth : 210) + d.offsetLeft + 12;
    const right = d.offsetLeft + d.offsetWidth - (parseFloat(getComputedStyle($("#stage")).getPropertyValue("--own-w")) || 82) - 24 - (L.sa ? L.sa.r : 0);
    x = (left + right) / 2; y = dockTop() + 6;
    $("#stage").style.setProperty("--bbw", `${Math.round(right - left)}px`);
    bb.classList.add("inhand");
  }
  bb.style.left = `${x}px`;
  bb.style.top = `${y}px`;
  const order = Array.from({ length: G.n }, (_, i) => (G.dealer + 1 + i) % G.n);
  const sum = G.bids.reduce((a, b) => a + (b || 0), 0);
  const chips = order.map((p) => {
    const b = G.bids[p];
    const now = G.phase === "bid" && G.toAct === p;
    const val = b !== null ? (hiddenBid(p) ? `<b class="v sec">✓</b>` : `<b class="v">${b}</b>`) : now ? `<b class="v think">…</b>` : `<b class="v wait">?</b>`;
    return `<div class="bchip ${now ? "now" : ""} ${b !== null ? "done" : ""} ${isMe(p) ? "me" : ""}">
      ${avatarHTML(p)}<span class="bn">${isMe(p) ? i18("Du") : pName(p)}${G.dealer === p ? ` <i class="gtag">${i18.pick("G", "D", "R")}</i>` : ""}</span>${val}</div>`;
  }).join("");
  // Balken: ein Feld pro Stich, gefüllt mit den Ansagen, rot darüber hinaus
  const cells = Math.max(G.round, sum);
  let bar = "";
  for (let i = 0; i < cells; i++) bar += `<i class="${i < sum ? (i < G.round ? "f" : "x") : ""}"></i>`;
  const rest = G.round - sum;
  const msg = rest > 0 ? i18`noch <b>${rest}</b> Stich${rest === 1 ? "" : "e"} frei` : rest === 0 ? i18("genau aufgeteilt") : i18`<b>${-rest}</b> zu viel angesagt`;
  const f = W.forbiddenBid(G);
  const myTurn = G.phase === "bid" && G.toAct === 0;
  const pick = myTurn ? i18`<div class="bpick"><div class="bq">Wie viele Stiche machst du?</div>${bidRows(G.round + 1).map((row) =>
    `<div class="btns">${row.map((b) => `<button class="btn bidn" data-bid="${b}" ${W.legalBids(G).includes(b) ? "" : i18("disabled title='Plus/minus Eins'")}>${b}</button>`).join("")}</div>`).join("")}</div>` : "";
  bb.classList.toggle("mine", myTurn);
  const secret = W.bidsHidden(G);
  const title = G.opts.verdeckt ? (hold ? i18("Ansagen aufgedeckt!") : i18("Verdeckter Tipp · alle sagen geheim an"))
    : G.opts.geheim ? i18("Geheime Vorhersage · aufgedeckt wird erst am Rundenende") : i18("Ansagen");
  const info = secret
    ? i18`<div class="bsum">Die Ansagen der anderen siehst du ${G.opts.geheim ? i18("erst am Rundenende") : i18("erst, wenn alle angesagt haben")}.</div>`
    : i18`<div class="bbar">${bar}</div>
    <div class="bsum">Angesagt <b>${sum}</b> von ${G.round} – ${msg}${f !== null && myTurn && !onPhone() ? i18` · <span class="warn">${f} ist gesperrt (Plus/minus Eins)</span>` : ""}</div>`;
  bb.innerHTML = i18`
    <div class="bt">${title} · ${G.round} Stich${G.round === 1 ? "" : "e"} zu vergeben</div>
    <div class="bchips">${chips}</div>
    ${info}
    ${pick}${hold && !secret && Date.now() >= bidHold.stampAt ? stampHTML(sum - G.round) : ""}`;
  bb.querySelectorAll("[data-bid]").forEach((b) => (b.onclick = () => humanAct({ type: "bid", n: +b.dataset.bid })));
  keepAboveDock(bb, y);
}
const onPhone = () => L.name === "phone" || L.name === "pland";
if (window.ResizeObserver) {
  const ro = new ResizeObserver(() => {
    const bb = $("#bidboard");
    if (bb && bb.classList.contains("show") && bb.dataset.y) keepAboveDock(bb, +bb.dataset.y);
  });
  addEventListener("DOMContentLoaded", () => { ["#bidboard", "#dock"].forEach((s) => $(s) && ro.observe($(s))); });
  if (document.readyState !== "loading") ["#bidboard", "#dock"].forEach((s) => $(s) && ro.observe($(s)));
}
/** Oberkante der unteren Leiste (in Bühnen-Koordinaten) */
const dockTop = () => { const d = $("#dock"); return d && d.offsetHeight ? d.offsetTop : L.h; };
/** Handy: Tafel so weit hochschieben, dass sie mit Abstand über dem eigenen Kasten endet */
function keepAboveDock(el, y) {
  if (el.classList.contains("inhand")) { el.dataset.y = ""; el.classList.remove("tight"); return; }   // liegt absichtlich im Handbereich
  el.dataset.y = y;
  el.style.top = `${y}px`;
  el.classList.remove("tight");
  if (!onPhone()) return;
  const lim = dockTop() - 10;
  if (y + el.offsetHeight <= lim) return;
  // zu eng: Tafel kompakter (ohne Bilder und Balken) und notfalls über die Gegner-Schilder – sie zeigt ja alle Ansagen
  el.classList.add("tight");
  const hellRow = G && G.opts.hellsehen && G.round === 1 && G.n >= 5;
  const minTop = L.name === "pland" ? 46 : hellRow ? 362 + (L.sa ? L.sa.t : 0) : G && G.n >= 5 ? 262 : 158;   // unter den Gegnern (und offenen Karten) bleiben
  el.style.top = `${Math.max(minTop, Math.min(y, lim - el.offsetHeight))}px`;
}

/** Mitte und Radien des Stich-Kreises; auf dem Handy so hoch, dass die eigene Karte über dem eigenen Kasten endet */
function trickBox() {
  let t0 = (L.trickN && L.trickN[G.n]) || L.trick;
  if (L.name === "pland" && G.opts.hellsehen && G.round === 1) t0 = { ...t0, rx: 112 };
  if (!onPhone()) return t0;
  const maxY = dockTop() - 12 - trickW() * 0.75 - t0.ry;
  return t0.y > maxY ? { ...t0, y: maxY } : t0;
}
function trickSlot(p) {
  // Gleichmäßig um die Tischmitte, im Uhrzeigersinn ab „unten“ (du) – wie die Sitzordnung
  const t = trickBox();
  const a = Math.PI / 2 + (p * 2 * Math.PI) / G.n;
  const k = 1 + ((trickW() / 84) - 1) * 0.6;   // größere Karten → Kreis wächst mit
  const side = L.name === "land" ? 34 * Math.abs(Math.cos(a)) : 0;   // seitliche Karten (Berta, Hilde) etwas tiefer
  // Handy quer (flacher Kreis): Karten oben und unten seitlich versetzen, damit keine die Zahl der anderen verdeckt
  const shift = L.name === "pland" ? 42 * Math.sin(a) : 0;
  return { x: t.x + t.rx * k * Math.cos(a) + shift, y: t.y + t.ry * k * Math.sin(a) + side, rot: isMe(p) ? -3 : ((p * 37) % 13) - 6 };
}

const trickW = () => parseFloat(getComputedStyle($("#stage")).getPropertyValue("--trick-w")) || 130;
function renderTrick() {
  const box = $("#trick");
  box.innerHTML = "";
  const cards = G.phase === "trickDone" ? G.pending.cards : G.trick;
  const win = G.phase === "trickDone" ? G.pending.winner : null;
  if (G.phase === "play" && !cards.length && !holdBusy()) {
    const h = el("div", "lead-hint", isMe(G.toAct) ? i18("Du spielst aus") : i18`${pName(G.toAct)} spielt aus`);
    const tb = trickBox();
    h.style.left = `${tb.x}px`;
    h.style.top = `${tb.y}px`;
    box.appendChild(h);
  }
  const ch = trickW() * 1.5;
  // Welche Karte würde den Stich gerade holen?
  const lead = G.phase === "play" && cards.length ? cards[W.winnerIdx(cards.map((t) => t.c), G.trump)].p : null;
  cards.forEach((t, i) => {
    const s = trickSlot(t.p);
    const d = el("div", `tc ${win === t.p ? "win" : ""} ${lead === t.p && cards.length > 1 ? "lead" : ""}`, cardHTML(t.c));
    d.style.left = `${s.x}px`;
    d.style.top = `${s.y}px`;
    d.style.setProperty("--rot", `${s.rot}deg`);
    d.style.zIndex = 10 + i;
    d.dataset.p = t.p;
    box.appendChild(d);
    // Namen in eigener Ebene über allen Karten, damit sich nichts verdeckt
    const w = el("span", `who ${win === t.p ? "win" : ""} ${lead === t.p && cards.length > 1 ? "lead" : ""}`, lead === t.p && cards.length > 1 ? `👑 ${nameOf(t.p)}` : nameOf(t.p));
    w.style.left = `${s.x}px`;
    w.style.top = `${s.y - ch / 2 - 2}px`;
    box.appendChild(w);
  });
}

function renderMe() {
  const mp = $("#me-plate");
  mp.className = `${G.toAct === 0 ? "active" : ""} ${starterOf() === 0 ? "starter" : ""}`;
  const bid = G.bids[0];
  mp.innerHTML = i18`
    <div class="avatar-wrap">${avatarHTML(0)}${badgesHTML(0)}</div>
    <div class="me-info">
      <div class="me-top">${starterOf() === 0 ? starterTag(0) : ""}<b class="me-name">${pName(0)}</b><span class="pts">${G.scores[0]}</span><span class="ptl">Punkte</span></div>
      ${bid === null ? `<div class="coins"><span class="lbl">${G.phase === "bid" && G.toAct === 0 ? i18("du bist dran") : i18("noch keine Ansage")}</span></div>` : coinsHTML(0)}
    </div>
    ${tricksHTML(0)}
    ${bubbleHTML(0)}`;
}

function myLegal() {
  return G.phase === "play" && G.toAct === 0 ? W.legal(G, 0) : null;
}

let premove = null;   // vorgemerkte Karte (wird automatisch gespielt, sobald du dran bist)
let sortMode = store.get("wz-sort", "farbe");
/** Hand sortieren: „farbe“ = nach Farben gruppiert, in der Farbe absteigend (Zauberer links, Narren rechts),
 *  „rang“ = nach Wert absteigend über alle Farben (Zauberer zuerst, Narren zuletzt) */
function sortedHand(h) {
  const a = h.slice();
  if (sortMode === "rang") {
    const key = (c) => (W.isZ(c) ? 100 : W.isN(c) ? -1 : W.valueOf(c) * 4 + (3 - W.suitOf(c)));
    return a.sort((x, y) => key(y) - key(x));
  }
  // nach Farbe: Zauberer links, dann die Farben, innerhalb der Farbe hohe Karten links (wie bei „Rang“), Narren rechts
  const key = (c) => (W.isZ(c) ? -1 : W.isN(c) ? 99 : W.suitOf(c) * 20 + (13 - W.valueOf(c)));
  return a.sort((x, y) => key(x) - key(y) || x - y);
}
function renderSortBar() {
  let bar = $("#sortbar");
  if (!bar) {
    bar = el("div", "", "");
    bar.id = "sortbar";
    $("#dock").appendChild(bar);
  }
  // Handy: „Letzter Stich“ als kleiner Knopf neben dem Sortieren (oben wäre er über den Gegnern)
  const last = onPhone() && G.lastTrick && G.phase !== "roundDone" && G.phase !== "gameOver" ? i18`<button class="btn small lastt" title="Letzter Stich">↺</button>` : "";
  // hochkant: alle Karten in einer Reihe (an/aus)
  let canTwo = false;
  if (L.name === "phone" && G.hands[0].length > 1) {
    const cw = parseFloat(getComputedStyle($("#stage")).getPropertyValue("--own-w")) || 92, W0 = $("#hand").clientWidth || 414;
    canTwo = (W0 - cw) / (G.hands[0].length - 1) < cw * 0.42;
  }
  const one = canTwo ? i18`<button class="btn small onerow ${oneRow ? "primary" : ""}" title="Alle Karten in einer Reihe"><i></i></button>` : "";
  bar.innerHTML = i18`<span>Sortieren</span>${one}${last}<button class="btn small ${sortMode === "rang" ? "primary" : ""}" data-sort="rang">Rang</button><button class="btn small ${sortMode === "farbe" ? "primary" : ""}" data-sort="farbe">Farbe</button>`;
  const lt = bar.querySelector(".lastt");
  if (lt) lt.onclick = showLastTrick;
  const ob = bar.querySelector(".onerow");
  if (ob) ob.onclick = () => {
    oneRow = !oneRow;
    store.set("wz-onerow", oneRow ? "1" : "0");
    Snd.play("card");
    $("#hand").dataset.key = "";
    renderHand();
    if (G) { renderTrick(); renderBidboard(); }
  };
  bar.querySelectorAll("[data-sort]").forEach((b) => (b.onclick = () => {
    sortMode = b.dataset.sort;
    store.set("wz-sort", sortMode);
    Snd.play("card");
    renderHand();
    renderSortBar();
  }));
}

function renderHand() {
  renderSortBar();
  if (TOUCH) bindHandTouch();
  if (handTouch.down) { handTouch.dirty = true; return; }
  const box = $("#hand");
  const hand = sortedHand(G.hands[0]);
  const hidden = G.opts.hellsehen && G.round === 1 && G.phase !== "play" && G.phase !== "trickDone";
  if (!hand.length) {
    box.innerHTML = ""; box.dataset.key = "";
    if (G.phase !== "roundDone" && G.phase !== "gameOver") box.appendChild(el("div", "hand-empty", i18("Keine Karten mehr auf der Hand")));
    return;
  }
  const legal = myLegal();
  box.classList.toggle("mine-turn", !!legal);
  const W0 = box.clientWidth || (L.name === "phone" ? 414 : L.name === "pland" ? 640 : L.name === "port" ? 740 : 940);
  // Nichts geändert? Dann die Karten stehen lassen – sonst springen sie unter der Maus neu
  // (Hover-Anhebung startet von vorn) und ein Klick kann zwischen Drücken und Loslassen verloren gehen.
  const premovable = !legal && !hidden && (G.phase === "play" || G.phase === "trickDone" || (G.phase === "bid" && G.bids[0] !== null));
  if (handSel !== null && !hand.includes(handSel)) handSel = null;
  const key = JSON.stringify([hand, legal, premove, hidden, premovable, intro.flipped, G.trump, W0, tip && tip.card, frontRow, oneRow]);
  if (box.dataset.key === key && box.children.length) { applySel(); return; }
  box.dataset.key = key;
  box.innerHTML = "";
  const cw = parseFloat(getComputedStyle($("#stage")).getPropertyValue("--own-w")) || 104;
  const n = hand.length;
  // Handy: eine Reihe über die volle Breite, solange von jeder Karte genug zu sehen ist (Zahl unten links);
  // sonst zwei Reihen – die obere liegt vorne und verdeckt nur den oberen Teil der unteren.
  const phone = L.name === "phone" || L.name === "pland";
  const minStep = cw * 0.42;
  const rows = phone && !oneRow && n > 1 && (W0 - cw) / (n - 1) < minStep ? 2 : 1;
  if (rows === 1) frontRow = 0;
  const perRow = rows === 2 ? Math.ceil(n / 2) : n;
  const ch = cw * 1.5, rowGap = ch * 0.5;
  if (phone) box.style.height = `${Math.round(rows === 2 ? ch + rowGap + 14 : ch + 14)}px`;
  else box.style.height = "";
  const place = (i) => {
    const r = rows === 2 && i >= perRow ? 1 : 0;
    const k = r ? i - perRow : i, m = r ? n - perRow : perRow;
    const step = m > 1 ? Math.min(cw + (phone ? 4 : 10), (W0 - cw) / (m - 1)) : 0;
    let x0 = (W0 - (cw + step * (m - 1))) / 2;
    if (L.name === "pland" && G.opts.hellsehen && G.round === 1 && n === 1) x0 = W0 - cw - 4;   // Platz für die Ansage-Tafel
    // rechts liegt immer über links; bei zwei Reihen liegt die gewählte Reihe vorne
    return { x: x0 + k * step, bottom: rows === 2 && r === 0 ? rowGap : 0, z: (rows === 2 && r === frontRow ? 100 : 0) + k + 1, r };
  };
  hand.forEach((c, i) => {
    const ok = legal && legal.includes(c);
    const cls = legal ? (ok ? "ok" : "no") : "";
    const isTrump = !hidden && intro.flipped && G.trump !== null && c < 52 && W.suitOf(c) === G.trump;
    const d = el("div", `hc ${cls} ${isTrump ? "trump" : ""} ${hidden ? "mystery" : ""} ${premove === c ? "pre" : ""} ${handSel === c ? "sel" : ""}`, hidden ? cardHTML(null) + `<span class="qm">?</span>` : cardHTML(c));
    const pos = place(i);
    d.style.left = `${pos.x}px`;
    if (phone) d.style.bottom = `${pos.bottom}px`;   // sonst gilt die Höhe aus dem CSS
    d.style.zIndex = pos.z;
    d.style.setProperty("--z", pos.z);
    d.dataset.row = rows === 2 ? pos.r : 0;
    d.style.setProperty("--i", i);
    d.dataset.c = c;
    if (!TOUCH) {
      // Karte kippt zur Maus, Glanz folgt dem Zeiger
      d.onmousemove = (e) => {
        const wc = d.querySelector(".wc");
        const r = wc.getBoundingClientRect();
        const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
        wc.style.setProperty("--ry", `${(fx - 0.5) * 22}deg`);
        wc.style.setProperty("--rx", `${(0.5 - fy) * 18}deg`);
        wc.style.setProperty("--mx", `${fx * 100}%`);
        wc.style.setProperty("--my", `${fy * 100}%`);
        wc.style.setProperty("--fx", fx.toFixed(3));   // Zahlen 0…1 für Folie und Tiefe
        wc.style.setProperty("--fy", fy.toFixed(3));
      };
      d.onmouseleave = () => {
        const wc = d.querySelector(".wc");
        ["--rx", "--ry"].forEach((v) => wc.style.setProperty(v, "0deg"));
        ["--fx", "--fy"].forEach((v) => wc.style.setProperty(v, ".5"));
      };
    }
    if (TOUCH) { box.appendChild(d); return; }   // Finger: siehe bindHandTouch / tapCard
    if (premovable) {
      // nicht dran: Karte vormerken (nochmal klicken = abwählen).
      // Schon beim Drücken (pointerdown) statt beim Loslassen: Die Hand wird bei jedem Zug der
      // Gegner neu gezeichnet – fiel das zwischen Drücken und Loslassen, ging ein „click“ verloren.
      d.onpointerdown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        togglePremove(c);
      };
    }
    if (legal) {
      d.onclick = () => {
        // Animation läuft noch: Karte vormerken, sie wird gespielt, sobald es weitergeht
        if (busy || holdBusy()) {
          if (!ok) return;
          if (premove !== c) togglePremove(c, false);
          return;
        }
        if (!ok) {
          const ls = W.leadSuit(G.trick.map((t) => t.c));
          toast(i18`Du musst ${sColor(ls)} bedienen (oder Zauberer/Narr spielen).`);
          Snd.play("err");
          d.classList.add("shake");
          setTimeout(() => d.classList.remove("shake"), 500);
          return;
        }
        humanAct({ type: "play", card: c }, d.querySelector(".wc"));
      };
    }
    box.appendChild(d);
  });
}

// Finger-Steuerung der Hand (Handy/Tablet):
// · antippen = Karte anheben (auswählen), dieselbe Karte nochmal antippen = spielen
// · nicht dran: antippen = vormerken / Vormerkung aufheben
// · über die Hand wischen = Karte unter dem Finger groß und hoch zeigen (spielt nichts)
// Solange ein Finger auf der Hand liegt, wird sie nicht neu gezeichnet – sonst gingen Tipps verloren.
const handTouch = { down: false, dirty: false, suppress: 0 };
let handSel = null;   // angehobene (ausgewählte) Karte
let frontRow = 0;     // zwei Reihen: welche liegt vorne (0 = obere, 1 = untere) – antippen holt eine Reihe nach vorne
let oneRow = store.get("wz-onerow", "0") === "1";   // TEMPORÄR: alle Karten in einer Reihe
const premovableNow = () => {
  const hidden = G.opts.hellsehen && G.round === 1 && G.phase !== "play" && G.phase !== "trickDone";
  return !myLegal() && !hidden && (G.phase === "play" || G.phase === "trickDone" || (G.phase === "bid" && G.bids[0] !== null));
};
/** Ausgewählte Karte nur per Klasse markieren – die Hand bleibt stehen, die Karte gleitet sanft nach oben */
function applySel() {
  document.querySelectorAll("#hand .hc").forEach((d) => d.classList.toggle("sel", handSel !== null && +d.dataset.c === handSel));
}
function tapCard(c) {
  if (!G || !G.hands[0].includes(c)) return;
  const legal = myLegal();
  const elc = () => document.querySelector(`#hand .hc[data-c="${c}"] .wc`);
  if (legal) {
    if (handSel !== c) { handSel = c; Snd.play("tick"); applySel(); return; }
    if (!legal.includes(c)) {
      const ls = W.leadSuit(G.trick.map((t) => t.c));
      toast(i18`Du musst ${sColor(ls)} bedienen (oder Zauberer/Narr spielen).`);
      Snd.play("err");
      const d = document.querySelector(`#hand .hc[data-c="${c}"]`);
      if (d) { d.classList.add("shake"); setTimeout(() => d.classList.remove("shake"), 500); }
      return;
    }
    if (busy || holdBusy()) { if (premove !== c) togglePremove(c, false); return; }
    handSel = null;
    humanAct({ type: "play", card: c }, elc());
  } else if (premovableNow()) {
    handSel = null;
    togglePremove(c);
  } else {
    handSel = handSel === c ? null : c;   // z. B. beim Ansagen: Karte zum Ansehen anheben
    Snd.play("tick");
    applySel();
  }
}
/** Karte per Wisch nach oben spielen (oder vormerken, wenn du nicht dran bist) */
function swipePlay(c) {
  if (!G || !G.hands[0].includes(c)) return;
  const legal = myLegal();
  handSel = null;
  if (legal) {
    if (!legal.includes(c)) { handSel = c; tapCard(c); return; }   // gleiche Rückmeldung wie beim Antippen (bedienen!)
    if (busy || holdBusy()) { if (premove !== c) togglePremove(c, false); return; }
    humanAct({ type: "play", card: c }, document.querySelector(`#hand .hc[data-c="${c}"] .wc`));
  } else if (premovableNow()) {
    if (premove !== c) togglePremove(c);
  }
}
/** Pixel-Pfeil mit Welle und „SPIELEN“ über der scharf geschalteten Karte */
const PLAY_ARROW = (() => {
  // 9×9-Pfeil aus Pixeln, drei Stufen laufen als Welle nach oben
  const rows = ["....#....", "...###...", "..#####..", ".###.###.", "###...###"];
  const chevron = (y0, cls) => rows.map((r, y) => [...r].map((ch, x) => (ch === "#" ? `<rect class="${cls}" x="${x}" y="${y + y0}" width="1.02" height="1.02"/>` : "")).join("")).join("");
  return `<svg class="pa" viewBox="0 0 9 17" aria-hidden="true">${chevron(0, "w1")}${chevron(6, "w2")}${chevron(12, "w3")}</svg>`;
})();
// Antippen außerhalb der Hand hebt die Auswahl wieder auf
document.addEventListener("pointerdown", (e) => {
  if (handSel === null || !G) return;
  if (e.target.closest && (e.target.closest("#hand") || e.target.closest("#sortbar"))) return;
  handSel = null;
  applySel();
}, true);
function bindHandTouch() {
  const box = $("#hand");
  if (box.dataset.touch) return;
  box.dataset.touch = "1";
  document.body.classList.add("touch");
  // Daumen-Vorschau: liegt frei über allem (nicht mitskaliert), Karte steht über dem Daumen
  const peek = document.createElement("div");
  peek.id = "peek";
  peek.innerHTML = i18`<div class="pk-hint">${PLAY_ARROW}<b>SPIELEN</b></div><div class="pk-card"></div>`;
  document.body.appendChild(peek);
  let step = 26;    // so viele Pixel seitlich = eine Karte weiter (wird beim Aufsetzen angepasst)
  const ARM = 64;    // so weit nach oben ziehen (etwa bis zur Karte) = scharf
  let sx = 0, sy = 0, t0 = 0, list = [], i0 = -1, idx = -1, moved = false, armed = false, pw = 130, shown = false, holdT = null;
  const HOLD = 230;   // so lange gedrückt halten, bis die große Karte erscheint (kurzes Tippen = auswählen)
  const showPeek = () => { if (shown || i0 < 0) return; shown = true; setCard(idx < 0 ? i0 : idx); peek.classList.add("show"); };
  const cardAt = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest("#hand .hc"); };
  const place = (x) => {
    const vw = innerWidth;
    peek.style.left = `${Math.min(vw - pw / 2 - 8, Math.max(pw / 2 + 8, x))}px`;
  };
  const setCard = (k) => {
    idx = k;
    list.forEach((hc, j) => hc.classList.toggle("peeked", j === k));
    const c = +list[k].dataset.c;
    peek.querySelector(".pk-card").innerHTML = cardHTML(c);
    peek.dataset.c = c;
    const lg = myLegal();
    peek.classList.toggle("no", !!lg && !lg.includes(c));
  };
  const setArmed = (on) => {
    if (on === armed) return;
    armed = on;
    peek.classList.toggle("armed", on);
    if (!on) { const wc = peek.querySelector(".wc"); if (wc) { wc.classList.remove("tilting"); tiltCard(wc, 0.5, 0.5, 0); } }
    if (on) {
      const lg = myLegal(), c = +peek.dataset.c, bad = !!lg && !lg.includes(c);
      peek.classList.toggle("pre", !lg);
      peek.classList.toggle("bad", bad);
      peek.querySelector(".pk-hint b").textContent = bad ? i18("BEDIENEN!") : lg ? i18("SPIELEN") : i18("VORMERKEN");
      if (navigator.vibrate) navigator.vibrate(10);
    }
  };
  const hide = () => {
    clearTimeout(holdT);
    setArmed(false);
    peek.classList.remove("show", "armed", "pre", "bad", "no");
    list.forEach((hc) => hc.classList.remove("peeked"));
  };
  const finish = () => {
    handTouch.down = false;
    if (handTouch.dirty) { handTouch.dirty = false; box.dataset.key = ""; renderHand(); }
  };
  box.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    const p = e.touches[0];
    sx = p.clientX; sy = p.clientY; t0 = Date.now(); moved = false; armed = false;
    list = [...box.querySelectorAll(".hc:not(.mystery)")];
    // eine Reihe: Blätterweg = Abstand der Karten auf dem Bildschirm; zwei Reihen: fester kurzer Weg
    step = 26;
    if (list.length > 1 && !box.querySelector('.hc[data-row="1"]')) {
      const a = list[0].getBoundingClientRect(), b = list[1].getBoundingClientRect();
      step = Math.max(26, b.left - a.left);
    }
    const hc = cardAt(sx, sy);
    i0 = hc ? list.indexOf(hc) : -1;
    if (i0 < 0) return;
    handTouch.down = true;
    // Größe: so groß wie möglich, die Karte muss über den Daumen passen
    pw = Math.round(Math.max(88, Math.min(150, (sy - 44 - 70) / 1.5)));
    peek.style.setProperty("--pw", `${pw}px`);
    peek.style.top = `${sy - 40 - pw * 1.5}px`;
    place(sx);
    idx = i0; shown = false;
    clearTimeout(holdT);
    holdT = setTimeout(showPeek, HOLD);
  }, { passive: true });
  box.addEventListener("touchmove", (e) => {
    if (i0 < 0) return;
    const p = e.touches[0];
    const dx = p.clientX - sx, dy = sy - p.clientY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
    if (e.cancelable) e.preventDefault();
    if (!shown) { if (!moved) return; clearTimeout(holdT); showPeek(); }
    if (!armed && dy > ARM) { setArmed(true); return; }
    if (armed && dy < ARM * 0.6) setArmed(false);
    if (armed) {
      // scharf: Karte kippt zum Daumen (seitlich wie die Maus, Höhe über den Zugweg)
      const wc = peek.querySelector(".wc"), r = wc && wc.getBoundingClientRect();
      if (r) { tiltCard(wc, 0.5 + (p.clientX - (r.left + r.width / 2)) / r.width, 1 - (dy - ARM) / 140, 1.5); wc.classList.add("tilting"); }
      return;
    }
    // seitlich: Karte für Karte weiterblättern (auch durch die untere Reihe)
    const k = Math.max(0, Math.min(list.length - 1, i0 + Math.round(dx / step)));
    if (k !== idx) { setCard(k); Snd.play("tick"); }
    place(p.clientX);
    const wc = peek.querySelector(".wc");
    if (wc) wc.style.setProperty("--ry", `${((dx / step) - Math.round(dx / step)) * 24}deg`);
  }, { passive: false });
  box.addEventListener("touchend", (e) => {
    if (e.cancelable) e.preventDefault();   // kein künstlicher Klick hinterher
    if (i0 < 0) { finish(); return; }
    clearTimeout(holdT);
    const c = +peek.dataset.c, wasArmed = armed, tap = !shown;
    const startHc = list[i0], startC = startHc ? +startHc.dataset.c : null;
    hide();
    shown = false; i0 = -1;
    handTouch.down = false;
    if (wasArmed) swipePlay(c);
    else if (tap && startC !== null) {
      // zwei Reihen: Tipp auf die hintere Reihe holt sie erst nach vorne
      const row = startHc.dataset.row !== undefined ? +startHc.dataset.row : 0;
      if (row !== frontRow && startHc.parentNode && box.querySelector('.hc[data-row="1"]')) { frontRow = row; Snd.play("card"); handTouch.dirty = true; }
      else tapCard(startC);
    }
    finish();
  }, { passive: false });
  box.addEventListener("touchcancel", () => { clearTimeout(holdT); hide(); shown = false; i0 = -1; finish(); });
}

function togglePremove(c, msg = true) {
  premove = premove === c ? null : c;
  Snd.play("tick");
  renderHand();
  if (premove !== null && msg) toast(i18`Vorgemerkt: ${cName(c)} – wird gespielt, sobald du dran bist.`);
  if (premove !== null && G.phase === "play" && G.toAct === 0 && !busy) playPremove();
}

function renderActions() {
  const a = $("#actions");
  a.className = "";
  $("#dock").classList.toggle("mine", G.toAct === 0 && ["trump", "bid", "play"].includes(G.phase));
  let h = "";
  const me = G.toAct === 0;
  if (G.phase === "trump" && !intro.flipped) {
    h = i18`<div class="waiting">Trumpf wird aufgedeckt<span class="dots"></span></div>`;
  } else if (G.phase === "trump") {
    if (me) {
      h = i18`<h4>Trumpf wählen</h4><div class="hint">Wähle in der Tischmitte die Trumpffarbe.</div>`;
      a.classList.add("mine");
    } else h = i18`<div class="waiting">${pName(G.toAct)} wählt die Trumpffarbe<span class="dots"></span></div>`;
  } else if (G.phase === "bid") {
    if (me) {
      const allowed = W.legalBids(G);
      const f = W.forbiddenBid(G);
      h = i18`<h4>Deine Ansage</h4><div class="hint">Wähle in der Tischmitte, wie viele Stiche du machst.<br>Tasten 0–9 gehen auch.</div>
        ${G.opts.hellsehen && G.round === 1 ? i18`<div class="hint">Hellsehen: Du siehst nur die Karten der anderen!</div>` : ""}`;
      a.classList.add("mine");
    } else h = i18`<div class="waiting">${pName(G.toAct)} überlegt die Ansage<span class="dots"></span></div>`;
  } else if (G.phase === "play") {
    if (me) {
      const cards = G.trick.map((t) => t.c);
      const ls = W.leadSuit(cards);
      let rule;
      if (!cards.length) rule = i18("Du spielst aus – freie Wahl.");
      else if (ls === W.ZAUBERER) rule = i18("Ein Zauberer liegt vorn – du darfst jede Karte spielen.");
      else if (G.opts.zfrei && cards.some(W.isZ)) rule = i18("Ein Zauberer liegt im Stich – Hausregel: du darfst jede Karte spielen.");
      else if (ls === null) rule = i18("Bisher nur Narren – die nächste Farbkarte bestimmt die Farbe.");
      else rule = i18`Bedienen: ${suitChip(ls)} – Zauberer und Narr gehen immer`;
      const need = G.bids[0] - G.won[0];
      const goal = need > 0 ? i18`Du brauchst noch <b>${need}</b> Stich${need === 1 ? "" : "e"}.` : need === 0 ? i18("Ziel erreicht – keinen Stich mehr!") : i18`<span class="warn">${-need} Stich${need === -1 ? "" : "e"} zu viel.</span>`;
      h = i18`<h4>Du bist dran – spiel eine Karte</h4><div class="hint">${rule}</div><div class="hint">${goal}</div>`;
      a.classList.add("mine");
    } else h = i18`<div class="waiting">${pName(G.toAct)} spielt<span class="dots"></span></div>`;
  } else if (G.phase === "trickDone") {
    const w = G.pending.winner;
    h = i18`<div class="waiting"><b>${isMe(w) ? i18("Du gewinnst") : i18`${pName(w)} gewinnt`}</b> den Stich.</div>`;
  } else if (G.phase === "roundDone") {
    h = i18`<h4>Runde ${G.round} ist vorbei</h4><div class="btns"><button class="btn primary" id="show-res">Abrechnung ansehen</button></div>`;
  } else if (G.phase === "gameOver") {
    h = i18`<h4>Spiel vorbei</h4><div class="btns"><button class="btn primary" id="show-end">Ergebnis</button><button class="btn" id="again">Neues Spiel</button></div>`;
  }
  a.innerHTML = h;
  a.querySelectorAll("[data-suit]").forEach((b) => (b.onclick = () => humanAct({ type: "trump", suit: +b.dataset.suit })));
  a.querySelectorAll("[data-bid]").forEach((b) => (b.onclick = () => humanAct({ type: "bid", n: +b.dataset.bid })));
  const tb = $("#tip-btn");
  if (tb) tb.onclick = askTip;
  const sr = $("#show-res");
  if (sr) sr.onclick = showRoundResult;
  const se = $("#show-end");
  if (se) se.onclick = showResults;
  const ag = $("#again");
  if (ag) ag.onclick = MP.an ? Freunde.zumRaum : showStart;
}

function tipLine() {
  if (!tip) return i18`<button class="tipbtn" id="tip-btn">💡 Was würde die KI tun?</button>`;
  if (tip.bid !== undefined) return i18`<div class="hint">💡 Die KI würde <b>${tip.bid}</b> ansagen (erwartet ${fmtEv(tip.ev)}).</div>`;
  return i18`<div class="hint">💡 Die KI würde <b>${cName(tip.card)}</b> spielen (erwartet ${fmtEv(tip.ev)}).</div>`;
}
const fmtEv = (v) => i18`${v >= 0 ? "+" : ""}${Math.round(v)} Punkte`;

// ------------------------------------------------------------------ Trainingsmodus (geheim: 5× aufs Logo tippen)
// Deine Ansage bzw. Karte wird erst nach dem KI-Vergleich ausgeführt: was die KI täte, warum, und was es kostet.
let TRAIN = store.get("wz-train", "0") === "1";
let trainPass = false;     // true, während die bestätigte Aktion ausgeführt wird
let trainOpen = null;      // { action, data }
document.body.classList.toggle("training", TRAIN);

function trainNeeded(a) {
  if (a.type === "bid") return true;
  if (a.type === "play") return W.legal(G, 0).length > 1;
  return false;
}
const tFmt = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(i18.pick("de-DE", "en-GB", "es-ES"), { minimumFractionDigits: d, maximumFractionDigits: d });
const tPts = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(Math.round(v))}`;
function tBars(items, labelOf, best, mine) {
  const vals = items.map((x) => x.ev);
  const lo = Math.min(0, ...vals), hi = Math.max(1, ...vals);
  return `<div class="tr-bars">${items.map((x) => {
    const w = Math.max(3, Math.round(((x.ev - lo) / (hi - lo)) * 100));
    const cls = [x.key === best ? "best" : "", x.key === mine ? "mine" : ""].join(" ");
    return `<div class="tr-bar ${cls}"><span class="tl">${labelOf(x)}</span><span class="tb"><i style="width:${w}%"></i></span><b>${tPts(x.ev)}</b></div>`;
  }).join("")}</div>`;
}
function trainSheet(html) {
  let sh = $("#trainsheet");
  if (!sh) { sh = el("div", "", ""); sh.id = "trainsheet"; document.body.appendChild(sh); }
  sh.innerHTML = `<div class="tr-in">${html}</div>`;
  sh.classList.add("show");
  return sh;
}
function trainClose() {
  trainOpen = null;
  const sh = $("#trainsheet");
  if (sh) { sh.classList.remove("show"); sh.innerHTML = ""; }
}
function trainGate(action) {
  trainOpen = { action, data: null };
  if (action.type === "play") { handSel = action.card; applySel(); }
  trainSheet(i18`<div class="tr-head"><h3>🎓 KI-Vergleich</h3></div><div class="waiting">KI rechnet<span class="dots"></span></div>`);
  setTimeout(() => {
    if (!trainOpen || trainOpen.action !== action || !G) return;
    try {
      trainOpen.data = action.type === "bid" ? Train.explainBid(G) : Train.explainCard(G, action.card);
    } catch (e) { console.warn("Training:", e); trainClose(); trainPass = true; humanAct(action); trainPass = false; return; }
    action.type === "bid" ? trainShowBid(action, trainOpen.data) : trainShowCard(action, trainOpen.data);
  }, 40);
}
function trainStats() {
  if (!G.train) G.train = { bids: 0, bidsSame: 0, cards: 0, cardsSame: 0, switched: 0, loss: 0, worst: [] };
  return G.train;
}
function trainDecide(action, d, takeAI) {
  const st = trainStats();
  const isBid = action.type === "bid";
  const same = isBid ? d.ai === action.n : d.same;
  if (isBid) { st.bids++; st.bidsSame += same; } else { st.cards++; st.cardsSame += same; }
  let loss = 0;
  if (isBid && !same) {
    const e = (b) => (d.ev.find((x) => x.b === b) || { ev: 0 }).ev;
    loss = Math.max(0, e(d.ai) - e(action.n));
  } else if (!isBid) loss = d.loss;
  if (takeAI && !same) st.switched++;
  else if (loss >= 1) {
    st.loss += loss;
    st.worst.push({ round: G.round, bid: isBid, mine: isBid ? action.n : action.card, ai: d.ai, loss: Math.round(loss) });
    st.worst.sort((a, b) => b.loss - a.loss);
    st.worst = st.worst.slice(0, 3);
  }
  const final = takeAI ? (isBid ? { type: "bid", n: d.ai } : { type: "play", card: d.ai }) : action;
  trainClose();
  handSel = null;
  const src = final.type === "play" ? document.querySelector(`#hand .hc[data-c="${final.card}"] .wc`) : null;
  trainPass = true;
  humanAct(final, src);
  trainPass = false;
}
function trainButtons(action, d, isBid) {
  const same = isBid ? d.ai === action.n : d.same;
  const mineLbl = isBid ? i18`Meine nehmen (${action.n})` : i18("Meine spielen");
  const aiLbl = isBid ? i18`KI-Ansage nehmen (${d.ai})` : i18("KI-Karte spielen");
  return `<div class="tr-btns">${same ? i18`<button class="btn primary" id="tr-mine">Weiter</button>`
    : `<button class="btn" id="tr-mine">${mineLbl}</button><button class="btn primary" id="tr-ai">${aiLbl}</button>`}</div>`;
}
function trainBind(action, d) {
  $("#tr-mine").onclick = () => trainDecide(action, d, false);
  if ($("#tr-ai")) $("#tr-ai").onclick = () => trainDecide(action, d, true);
  $("#tr-x").onclick = () => { trainClose(); handSel = null; applySel(); };
}
function trainShowBid(action, d) {
  const same = d.ai === action.n;
  const b = d.breakdown;
  const calc = b ? i18`<section><h4>Karten-Rechnung <small>Faustregel: so viel ist jede Karte wert</small></h4>
      <div class="tr-calc">${b.rows.map((r) => `<div class="tr-row"><span class="tc">${rvCard(r.c, 22)}</span><span class="tn">${cName(r.c)}${r.c < 52 && W.suitOf(r.c) === G.trump ? i18(" <em>Trumpf</em>") : ""}<small>${r.why}</small></span><b>${tFmt(r.v, 2)}</b></div>`).join("")}
      ${b.extra.map((x) => `<div class="tr-row ex"><span class="tn">${x.text}</span><b>${x.v === null ? "" : (x.v >= 0 ? "+" : "−") + tFmt(Math.abs(x.v), 2)}</b></div>`).join("")}
      <div class="tr-row sum"><span class="tn">Summe</span><b>≈ ${tFmt(b.total, 1)} Stiche</b></div></div></section>` : "";
  const sim = i18`<section><h4>Simulation <small>${d.samples}× die Runde zu Ende gespielt, Ø Punkte je Ansage</small></h4>
      ${tBars(d.ev.map((e) => ({ ...e, key: e.b })), (x) => `${x.b}`, d.ai, action.n)}</section>`;
  const nn = d.nn ? i18`<section><h4>Trainierte KI (Schwer) <small>wie sicher sie sich ist</small></h4>
      <div class="tr-nn">${d.nn.slice(0, 4).map((x) => `<span class="${x.b === action.n ? "mine" : ""}"><b>${x.b}</b> ${Math.round(x.p * 100)} %</span>`).join("")}</div></section>` : "";
  const notes = d.notes.length ? `<ul class="tr-notes">${d.notes.map((t) => `<li>${t}</li>`).join("")}</ul>` : "";
  trainSheet(i18`<div class="tr-head"><h3>🎓 Ansage – KI-Vergleich</h3><button class="round small" id="tr-x" title="Andere Zahl wählen">✕</button></div>
    <div class="tr-vs ${same ? "ok" : "diff"}"><span>Du <b>${action.n}</b></span><span>KI <b>${d.ai}</b></span>${same ? i18("<em>✓ gleich</em>") : ""}</div>
    ${notes}${calc}${sim}${nn}${trainButtons(action, d, true)}`);
  trainBind(action, d);
}
function trainShowCard(action, d) {
  const lossTxt = !d.same && d.loss >= 1 ? i18`<div class="tr-loss">Laut Simulation kostet deine Wahl etwa <b>${Math.round(d.loss)} Punkte</b> in dieser Runde.</div>`
    : !d.same ? i18`<div class="tr-loss ok">Laut Simulation fast gleich gut.</div>` : "";
  trainSheet(i18`<div class="tr-head"><h3>🎓 Karte – KI-Vergleich</h3><button class="round small" id="tr-x" title="Andere Karte wählen">✕</button></div>
    ${G.trick.length ? i18`<div class="tr-trick"><span>Im Stich</span>${G.trick.map((t) => `<div>${rvCard(t.c, 30)}<small>${nameOf(t.p)}</small></div>`).join("")}<span class="need">${(() => { const n = G.bids[0] - G.won[0]; return n > 0 ? i18`Du brauchst noch ${n}` : n === 0 ? i18("Du brauchst keinen mehr") : i18`${-n} zu viel`; })()}</span></div>`
      : i18`<div class="tr-trick"><span>Du spielst aus</span><span class="need">${(() => { const n = G.bids[0] - G.won[0]; return n > 0 ? i18`Du brauchst noch ${n}` : n === 0 ? i18("Du brauchst keinen mehr") : i18`${-n} zu viel`; })()}</span></div>`}
    <div class="tr-cards ${d.same ? "ok" : "diff"}"><div><span>Du</span>${rvCard(d.mine, 52)}</div><div><span>KI</span>${rvCard(d.ai, 52)}</div>${d.same ? i18("<em>✓ gleiche Karte</em>") : ""}</div>
    <p class="tr-why"><b>KI:</b> ${d.whyAI}</p>
    ${d.whyMine ? i18`<p class="tr-why"><b>Du:</b> ${d.whyMine}</p>` : ""}
    ${lossTxt}
    <section><h4>Simulation <small>Ø Punkte dieser Runde je Karte</small></h4>
      ${tBars(d.ev.map((e) => ({ ...e, key: e.c })), (x) => rvCard(x.c, 18) + `<span class="tcn">${cName(x.c)}</span>`, d.ai, d.mine)}</section>
    ${trainButtons(action, d, false)}`);
  trainBind(action, d);
}
function trainResultHTML() {
  const t = G.train;
  if (!t || !(t.bids + t.cards)) return "";
  const nm = (x) => (x.bid ? i18`Ansage ${x.mine} statt ${x.ai}` : i18`${cName(x.mine)} statt ${cName(x.ai)}`);
  return i18`<div class="res-train"><h4>🎓 Training</h4>
    <div class="rt-grid"><div><b>${t.bidsSame}/${t.bids}</b><span>Ansagen wie die KI</span></div>
    <div><b>${t.cardsSame}/${t.cards}</b><span>Karten wie die KI</span></div>
    <div><b>${t.switched}</b><span>zur KI gewechselt</span></div>
    <div><b>≈ ${Math.round(t.loss)}</b><span>Punkte durch Abweichungen verloren</span></div></div>
    ${t.worst.length ? i18`<div class="rt-worst"><span>Teuerste Abweichungen</span>${t.worst.map((x) => i18`<div>Runde ${x.round}: ${nm(x)} <b>−${x.loss}</b></div>`).join("")}</div>` : ""}</div>`;
}

/** Geheimknopf: 5× schnell aufs Logo → Trainingsmodus an/aus, mit Farbwelle vom Logo aus */
function bindTrainLogo(logo) {
  if (!logo) return;
  let taps = [];
  logo.addEventListener("pointerup", () => {
    const now = Date.now();
    taps = taps.filter((t) => now - t < 2500).concat(now);
    if (taps.length < 5) return;
    taps = [];
    const r = logo.getBoundingClientRect();
    trainToggle(r.left + r.width / 2, r.top + r.height / 2);
  });
}
function trainToggle(x, y) {
  TRAIN = !TRAIN;
  store.set("wz-train", TRAIN ? "1" : "0");
  track("Wizard", TRAIN ? "Training an" : "Training aus");
  Snd.play("magic");
  const w = el("div", "", "");
  w.id = "trainwave";
  w.className = TRAIN ? "on" : "off";
  w.style.setProperty("--x", `${x}px`);
  w.style.setProperty("--y", `${y}px`);
  document.body.appendChild(w);
  setTimeout(() => { document.body.classList.toggle("training", TRAIN); Music.setState({ training: TRAIN }); }, 620);
  setTimeout(() => w.remove(), 1300);
  setTimeout(() => toast(TRAIN ? i18("🎓 Trainingsmodus an – die KI erklärt dir jeden Zug") : i18("Trainingsmodus aus")), 700);
}

function askTip() {
  const r = AI.advise(G, 0);
  if (!r) return;
  if (G.phase === "bid") tip = { bid: r.bid, ev: r.ev.find((e) => e.b === r.bid).ev };
  else tip = { card: r.card, ev: (r.ev.find((e) => e.c === r.card) || { ev: 0 }).ev };
  renderActions();
  renderHand();
}

function renderLog() {
  const list = $("#log-list");
  if (!$("#log").classList.contains("open")) return;
  list.innerHTML = G.log.map((e) => `<li class="${e.kind}">${i18(e.text)}</li>`).join("");
  list.scrollTop = list.scrollHeight;
}

// ------------------------------------------------------------------ Animationen
function centerOf(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

/** Lässt elm von der Bildschirmfläche fromRect an seinen Platz fliegen. */
function flyIn(elm, fromRect, { dur = 420, delay = 0, flip = false } = {}) {
  if (!elm || !fromRect || FAST) return null;
  const to = elm.getBoundingClientRect();
  const a = centerOf(fromRect), b = centerOf(to);
  const sc = fromRect.width / Math.max(1, to.width);
  const dx = (a.x - b.x) / stageScale, dy = (a.y - b.y) / stageScale;
  const frames = [
    { transform: `translate(${dx}px, ${dy}px) scale(${sc})${flip ? " rotateY(90deg)" : ""}` },
    { transform: "none" },
  ];
  return elm.animate(frames, { duration: dur, delay, easing: "cubic-bezier(.3,.7,.2,1)", fill: "backwards" });
}

/** Lässt elm zu toRect fliegen und dort verschwinden. */
function flyOut(elm, toRect, { dur = 520, delay = 0 } = {}) {
  const from = elm.getBoundingClientRect();
  const a = centerOf(from), b = centerOf(toRect);
  const dx = (b.x - a.x) / stageScale, dy = (b.y - a.y) / stageScale;
  const sc = toRect.width / Math.max(1, from.width);
  return elm.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, opacity: 0.85 }],
    { duration: dur, delay, easing: "cubic-bezier(.5,.1,.3,1)", fill: "forwards" });
}

function seatRect(p) {
  if (isMe(p)) return $("#hand").getBoundingClientRect();
  const cands = [`[data-backs="${p}"]`, `.seat[data-p="${p}"] .seen`, `.seat[data-p="${p}"] .avatar-wrap`, `.seat[data-p="${p}"]`];
  for (const s of cands) {
    const e = document.querySelector(s);
    const r = e && e.getBoundingClientRect();
    if (r && r.width > 2 && r.height > 2) return r;   // ausgeblendete Elemente liegen bei 0/0 (oben links)
  }
  return null;
}

/** Erst gleitet der Stapel in die Mitte, dann Portal-Funken und Austeilen */
function dealSoon() {
  if (FAST) return;
  $("#stage").classList.add("predeal");
  setTimeout(() => {
    $("#stage").classList.remove("predeal");
    animateDeal();
    FX.portalAt(L.deck.center[0] - 25, L.deck.center[1] - 10);
  }, INTRO.deal);
}

function animateDeal() {
  if (FAST) return;
  // Ausgeteilt wird vom Stapel in der Tischmitte (Zielposition, nicht die gerade gleitende)
  const sr = $("#stage").getBoundingClientRect(), k = sr.width / L.w;
  const [cx, cy] = L.deck.center;
  const src = { left: sr.left + (cx - 60) * k, top: sr.top + (cy - 70) * k, width: 92 * k, height: 138 * k };
  let i = 0;
  document.querySelectorAll("#hand .hc").forEach((c) => flyIn(c, src, { dur: 420, delay: 60 + i++ * 45 }));
  document.querySelectorAll(".seat .backs .wc, .seat .seen .wc").forEach((c, j) => flyIn(c, src, { dur: 380, delay: 40 + j * 18 }));
  Snd.play("deal");
}

// ------------------------------------------------------------------ Geheimer Knopf: Doppeltipp auf die Rundenanzeige
// Die KI spielt die Partie für dich zu Ende (meist wie „Schwer“, manchmal bewusst zufällig) – z. B. um den Rückblick zu testen.
let autoRun = false;
function myAutoAction() {
  const a = AI.decide(G, 0, "schwer");
  if (Math.random() < 0.25) {
    if (a.type === "bid") { const lb = W.legalBids(G); return { type: "bid", n: lb[Math.floor(Math.random() * lb.length)] }; }
    if (a.type === "play") { const lg = W.legal(G, 0); return { type: "play", card: lg[Math.floor(Math.random() * lg.length)] }; }
  }
  return a;
}
async function autoFinish() {
  if (!G || G.phase === "gameOver" || autoRun) return;
  autoRun = true;
  clearTimeout(botTimer);
  closeOverlay();
  toast(i18("⏭ Die KI spielt die Partie für dich zu Ende …"));
  let k = 0;
  while (G.phase !== "gameOver" && k < 20000) {
    let a;
    if (G.phase === "trickDone") a = { type: "collect" };
    else if (G.phase === "roundDone") a = { type: "next" };
    else a = (G.phase === "trump" ? G.dealer : G.toAct) === 0 ? myAutoAction() : AI.decide(G, G.phase === "trump" ? G.dealer : G.toAct, cfg.level);
    try { if (coach) Coach.before(coach, G, a); } catch (e) { /* ohne Rückblick */ }
    const ev = W.act(G, a);
    try { if (coach) Coach.after(coach, G, ev); } catch (e) { /* ohne Rückblick */ }
    if (++k % 25 === 0) await new Promise((r) => setTimeout(r, 0));   // Seite bleibt bedienbar
  }
  autoRun = false;
  bubbles = {}; tip = null; premove = null; handSel = null;
  save();
  render();
  schedule();   // zeigt das Endergebnis
}
const SECRET_SKIP = false;   // auf true setzen, um den Doppeltipp wieder einzuschalten
(() => {
  let last = 0;
  const hit = (e) => {
    if (!SECRET_SKIP) return;
    if (!e.target.closest || !e.target.closest("#plaque")) return;
    const now = Date.now();
    if (now - last < 380) { last = 0; autoFinish(); } else last = now;
  };
  document.addEventListener("pointerup", hit, true);
})();

// ------------------------------------------------------------------ Spielablauf
function save() {
  if (!G || MP.an) return;   // mit Freunden liegt der Stand auf dem Server
  store.set("wz-save", JSON.stringify({ G, cfg }));
  if (coach) store.set("wz-coach", JSON.stringify(coach));
}

/** action ausführen – oder, mit Freunden, den fertigen Schritt vom Server übernehmen */
function apply(action, fromRect = null, schritt = null) {
  let ev;
  try { if (coach) Coach.before(coach, G, action); } catch (e) { console.warn("Rückblick:", e); }
  try {
    ev = schritt ? mpNimm(schritt) : W.act(G, action);
  } catch (e) {
    toast(i18(e.message));
    Snd.play("err");
    return null;
  }
  tip = null;
  try { if (coach) Coach.after(coach, G, ev); } catch (e) { console.warn("Rückblick:", e); }
  coinPop = ev.kind === "collect" ? { [ev.winner]: 1 } : {};
  handleEvent(ev);
  save();
  render();
  if (ev.kind === "play") {
    const tcs = document.querySelectorAll("#trick .tc");
    const last = tcs[tcs.length - 1];
    const wc = last && last.querySelector(".wc");
    flyIn(wc, fromRect, { dur: 380 });
    // Pixel-Effekte, sobald die Karte gelandet ist
    if (wc && !FAST) {
      const c = ev.card;
      const fx = W.isZ(c) ? () => FX.wizardStrike(wc, ZAP[c - 52]) : W.isN(c) ? () => FX.jester(wc)
        : W.valueOf(c) === 13 ? () => SUIT_FX[W.suitOf(c)](wc) : null;
      if (fx) setTimeout(fx, fromRect ? 330 : 0);
    }
  }
  if (ev.kind === "round") {
    dealSoon(); dealAnim = false;
  }
  return ev;
}

function handleEvent(ev) {
  if (!ev) return;
  if (ev.kind === "bid") {
    if (G.phase === "play") startBidHold();   // das war die letzte Ansage
    bubbles[ev.p] = { html: hiddenBid(ev.p) ? i18`<small>Ansage</small>✓` : i18`<small>Ansage</small>${ev.n}`, until: Date.now() + 2600 };
    setTimeout(() => G && render(), 2650);
    Snd.play("tick");
  } else if (ev.kind === "trump") {
    toast(i18`${isMe(ev.p) ? i18("Du wählst") : i18`${pName(ev.p)} wählt`} Trumpf: ${sColor(ev.suit)}`);
    Snd.play("wizard");
  } else if (ev.kind === "play") {
    if (Snd.on && !FAST && Music.cardPlayed(ev.card)) Snd.play("card");   // Karte erklingt als Ton im Takt, darunter leise der Snap
    else Snd.play(W.isZ(ev.card) ? "wizard" : W.isN(ev.card) ? "jester" : "card");
  } else if (ev.kind === "round") {
    premove = null;
    dealAnim = true;
    startReveal();
    bubbles = {};
    if (G.trumpCard !== null && W.isZ(G.trumpCard)) setTimeout(() => toast(i18`Zauberer aufgedeckt – ${isMe(G.dealer) ? i18("du bestimmst") : i18`${pName(G.dealer)} bestimmt`} den Trumpf.`), 500);
    else if (G.trumpCard !== null && W.isN(G.trumpCard)) setTimeout(() => toast(i18("Narr aufgedeckt – diese Runde gibt es keinen Trumpf.")), 500);
  }
}

function humanAct(action, srcEl = null) {
  if (busy || !G || G.toAct !== 0) return;
  if (TRAIN && !MP.an && !trainPass && trainNeeded(action)) { trainGate(action); return; }
  const rect = srcEl ? srcEl.getBoundingClientRect() : null;
  if (MP.an) { if (!MP.q.length && Date.now() > MP.warte) { MP.rect = rect; MP.warte = Date.now() + 4000; Freunde.zug(action); } return; }
  if (apply(action, rect)) schedule();
}

/** Vorgemerkte Karte ausspielen (falls erlaubt), sonst Hinweis */
function playPremove() {
  const c = premove;
  if (holdBusy() || busy) { botTimer = setTimeout(schedule, 200); return; }
  botTimer = setTimeout(() => {
    if (!G || G.phase !== "play" || G.toAct !== 0 || premove !== c) return;
    premove = null;
    if (!G.hands[0].includes(c)) { renderHand(); return; }
    if (!W.legal(G, 0).includes(c)) {
      const ls = W.leadSuit(G.trick.map((t) => t.c));
      toast(i18`Vorgemerkte Karte geht nicht – du musst ${ls !== null && ls < 4 ? sColor(ls) : i18("anders")} bedienen.`);
      Snd.play("err");
      renderHand();
      return;
    }
    const elc = document.querySelector(`#hand .hc[data-c="${c}"] .wc`);
    humanAct({ type: "play", card: c }, elc);
  }, FAST ? 10 : 420);
}

// ------------------------------------------------------------------ Mit Freunden (js/freunde.js): der Server führt die Partie
// Er schickt jeden Zug als { ev, s }: was passiert ist und wie der Tisch danach aus deiner Sicht aussieht.
// Die Züge kommen in eine Warteschlange und werden im gewohnten Tempo gezeigt.
const MP = { an: false, q: [], rect: null, warte: 0 };
const GESICHTER = AVATAR_KEY.slice();
function mpNimm({ s, ev, nr }) {
  s.log = G.log.concat(s.log).slice(-600);
  G = s;
  Freunde.nr = nr;
  return ev;
}
/** Nächsten Zug aus der Warteschlange zeigen (nach der üblichen Denkpause) */
function mpTakt(botDelay) {
  const { ev } = MP.q[0], ich = ev.p === 0;
  if (!ich && introBusy()) { botTimer = setTimeout(schedule, revealUntil - Date.now() + 40); return; }
  if (!ich && holdBusy()) { botTimer = setTimeout(schedule, bidHold.until - Date.now() + 40); return; }
  const los = () => {
    const x = MP.q.shift();
    if (!x) return;
    let r = ich ? MP.rect : null;
    if (!ich && ev.kind === "play") r = platzRect(ev.p);
    MP.rect = null;
    if (ev.kind === "round" || ev.kind === "gameOver") closeOverlay();
    apply(null, r, x);
    schedule();
  };
  if (ich || ev.kind === "round" || ev.kind === "gameOver") return los();
  botTimer = setTimeout(los, FAST ? 5 : (ev.kind === "bid" ? botDelay * 0.9 : botDelay) * (MP.q.length > 10 ? 0.4 : 1));
}
/** Partie (oder der aktuelle Stand nach einer Unterbrechung) beginnt */
function mpStarte(s, c) {
  const neu = s.round === 1 && s.trickNo === 1 && !s.trick.length && s.bids.every((b) => b === null) && s.log.length < 4;
  Snd.init();
  MP.an = true; MP.q = []; MP.rect = null; MP.warte = 0;
  cfg = { name: s.names[0], n: s.n, level: c.level, opts: s.opts, ki: c.ki };
  G = s; coach = null; bubbles = {}; tip = null; premove = null; handSel = null; countUp.done = s.roundResult; showResults.done = false;
  revealUntil = 0; bidHold = { until: 0, stampAt: 0 };
  inGame(true);
  trainClose();
  BG.tint(null, true);
  closeOverlay();
  if (neu) {
    dealAnim = true; startReveal(); render(); dealSoon(); dealAnim = false;
    banner(i18("Runde 1"), i18`${nameOf(G.dealer)} ${isMe(G.dealer) ? i18("gibst") : i18("gibt")} – ${G.rounds} Runden insgesamt`, false, 1.8);
    if (G.trumpCard !== null && W.isZ(G.trumpCard)) toast(i18`Zauberer aufgedeckt – ${isMe(G.dealer) ? i18("du bestimmst") : i18`${pName(G.dealer)} bestimmt`} den Trumpf.`);
  } else { intro = { flipped: true, flipAnim: false, tinted: true }; render(); }
  schedule();
}
/* Kleine Pixel-Zeichen statt der glatten System-Emojis: # = Schriftfarbe, o = blasser */
const pixZeichen = (gitter, farbe = "currentColor") => {
  const z = gitter.split("|"), w = Math.max(...z.map((x) => x.length));
  const teile = z.flatMap((r, y) => [...r].map((c, x) => (c === "." ? "" : `<path d="M${x} ${y}h1v1h-1z"${c === "o" ? ' opacity=".5"' : ""}/>`)));
  return `<svg class="pxz" viewBox="0 0 ${w} ${z.length}" style="width:${w * 2}px;height:${z.length * 2}px" fill="${farbe}" shape-rendering="crispEdges" aria-hidden="true">${teile.join("")}</svg>`;
};
const PIX_ZEICHEN = {
  "👥": pixZeichen("..##....oo..|.####..oooo.|.####..oooo.|..##....oo..|.####..oooo.|######.ooooo|######.ooooo"),
  "🔗": pixZeichen(".####......|#....#.....|#..####....|#..#.#..#.|.###.#...#|...#....#.|....####..."),
  "👑": pixZeichen("#....#....#|##..###..##|###.###.###|###########|###########|...........|###########", "#e8b33a"),
  "💤": pixZeichen("#####.....|...#......|..#.......|.#........|#####.oooo|........o.|.......o..|......oooo", "#b3a6ea"),
  "📡": pixZeichen(".........oo|......oo.oo|...oo.oo.oo|##.oo.oo.oo|##.oo.oo.oo", "#ff8a7a"),
  "🤖": pixZeichen("....#....|.#######.|.#..#..#.|##..#..##|.#######.|.#.....#.|.#######.", "#b3a6ea"),
  "👋": pixZeichen("..#####..|.#######.|##.###.##|##.###.##|#########|##.###.##|.##...##.|..#####..", "#e8b33a"),
  "✕": pixZeichen("##...##|.##.##.|..###..|.##.##.|##...##"),
};
const schmuck = (html) => html.replace(/👥|🔗|👑|💤|📡|🤖|👋|✕/gu, (z) => PIX_ZEICHEN[z]);

/** Rückfrage im Stil des Spiels statt des Browser-Fensters */
function frage(text, ja, nein, tu) {
  document.querySelector("#frage")?.remove();
  const f = el("div", "", `<div class="panel" role="alertdialog" aria-modal="true"><p>${text}</p>
    <button type="button" class="bigbtn" data-ja>${ja}</button><button type="button" class="bigbtn alt" data-nein>${nein}</button></div>`);
  f.id = "frage";
  const zu = () => { f.remove(); document.removeEventListener("keydown", taste, true); };
  const taste = (e) => { if (e.key === "Escape") { e.stopPropagation(); zu(); } };
  document.addEventListener("keydown", taste, true);
  f.onclick = (e) => { if (e.target.closest("[data-ja]")) { zu(); tu(); } else if (e.target === f || e.target.closest("[data-nein]")) zu(); };
  document.body.appendChild(f);
  f.querySelector("[data-nein]").focus({ preventScroll: true });
}

const mpAdapter = {
  spiel: "wizard", titel: "Wizard", min: 3, max: 6, knopf: "bigbtn", knopf2: "bigbtn alt",
  stufen: ["leicht", "mittel", "schwer"].map((l) => [l, LEVEL_NAME[l]]),
  eines: ["pm1", "verdeckt", "geheim"],
  optionen: [["pm1", i18("Plus/minus Eins"), i18("Die Ansagen dürfen zusammen nicht die Stichzahl ergeben.")],
    ["verdeckt", i18("Verdeckter Tipp"), i18("Alle sagen geheim an, dann wird gleichzeitig aufgedeckt.")],
    ["geheim", i18("Geheime Vorhersage"), i18("Die Ansagen bleiben bis zum Rundenende geheim.")],
    ["hellsehen", i18("Hellsehen"), i18("Erste Runde: Du siehst nur die Karten der anderen.")],
    ["zfrei", i18("Hausregel: Nach Zauberer frei"), i18("Liegt ein Zauberer im Stich, muss niemand mehr bedienen.")]],
  name: () => startOpts.name, toast: (t) => toast(schmuck(t)), schmuck, start: () => showStart(),
  /** Ein neuer Raum beginnt mit den Varianten vom Startbildschirm */
  vorgabe: () => ({ opts: { pm1: startOpts.pm1, verdeckt: startOpts.verdeckt, geheim: startOpts.geheim, hellsehen: startOpts.hellsehen, zfrei: startOpts.zfrei } }),
  track: (...x) => track("Wizard", ...x),
  overlay(html) { overlay(schmuck(html), "start fr-panel"); fitPanel(); },
  laeuft: () => MP.an,
  imEnde: () => !!G && G.phase === "gameOver",
  /** Tisch verlassen (zurück in den Raum oder ins Menü) */
  halt() {
    if (!MP.an) return;
    clearTimeout(botTimer);
    MP.an = false; MP.q = []; busy = false; G = null; premove = null; handSel = null;
    AVATAR_KEY.splice(0, 6, ...GESICHTER);
    BG.tint(null, true);
    inGame(false);
  },
  leute(sitze) { AVATAR_KEY.splice(0, 6, ...Freunde.gesichter(sitze, GESICHTER)); },
  starte: mpStarte,
  stand(s) { mpStarte(s, cfg); },
  schritte(liste) {
    MP.q.push(...liste);
    MP.warte = 0;
    if (!G || G.phase === "trickDone") return;   // der Stich wird gerade eingesammelt, danach geht es von selbst weiter
    schedule();
  },
  frei() { MP.warte = 0; },
  nein(text) { MP.rect = null; MP.warte = 0; toast(text); Snd.play("err"); render(); },
};

function schedule() {
  clearTimeout(botTimer);
  if (!G || autoRun) return;
  const [, botDelay, trickPause] = SPEEDS[speed];
  if (G.phase === "trickDone") {
    busy = true;
    const w = G.pending.winner;
    Snd.play(isMe(w) ? "mytrick" : "trick");
    const wcard = G.pending.cards.find((t) => t.p === w).c;
    let pause = trickPause;
    if (W.isZ(wcard) && !FAST) {
      // Zauberer holt den Stich: goldene Explosion
      setTimeout(() => {
        const el = document.querySelector(`#trick .tc.win .wc`);
        if (el) { FX.wizardWin(el); Snd.play("wizard"); }
      }, 380);
      pause += 350;
    } else if (!FAST) {
      setTimeout(() => { const el = document.querySelector(`#trick .tc.win .wc`); if (el) FX.puff(el, isMe(w) ? "gold" : "magic", isMe(w) ? 34 : 18); }, 300);
    }
    botTimer = setTimeout(() => collectTrick(w), FAST ? 10 : pause);
    return;
  }
  busy = false;
  if (MP.an && MP.q.length) { mpTakt(botDelay); return; }
  if (G.phase === "roundDone") {
    roundEndEffects();
    botTimer = setTimeout(showRoundResult, FAST ? 10 : 1200);
    return;
  }
  if (G.phase === "gameOver") { showResults(); return; }
  if (G.toAct === 0 && G.phase === "play" && premove !== null) { playPremove(); return; }
  if (G.toAct === 0 || G.toAct === null || MP.an) return;
  if (introBusy()) { botTimer = setTimeout(schedule, revealUntil - Date.now() + 40); return; }
  if (holdBusy()) { botTimer = setTimeout(schedule, bidHold.until - Date.now() + 40); return; }
  botTimer = setTimeout(() => {
    const p = G.toAct;
    const a = AI.decide(G, p, cfg.level);
    apply(a, a.type === "play" ? platzRect(p) : null);
    schedule();
  }, FAST ? 5 : G.phase === "bid" ? botDelay * 0.9 : botDelay);
}

/** Gegnerkarten fliegen in Kartengröße vom Platz los */
function platzRect(p) {
  const from = seatRect(p);
  return from ? { left: from.left + from.width / 2 - 18 * stageScale, top: from.top, width: 36 * stageScale, height: 54 * stageScale } : null;
}

function collectTrick(w) {
  const target = document.querySelector(`[data-tricks="${w}"]`);
  const r = target ? target.getBoundingClientRect() : null;
  const tcs = [...document.querySelectorAll("#trick .tc .wc")];
  let fired = false;
  const done = () => {
    if (fired || !G || G.phase !== "trickDone") return;
    fired = true;
    if (MP.an) {
      if (!MP.q.length) return Freunde.neuerStand();
      apply(null, null, MP.q.shift());
    } else apply({ type: "collect" });
    schedule();
  };
  if (!r || FAST || !tcs.length) return done();
  const anims = tcs.map((c, i) => flyOut(c, { left: r.left, top: r.top, width: 36 * stageScale, height: 54 * stageScale }, { dur: 480, delay: i * 30 }));
  FX.windTrail(tcs, 560, isMe(w) ? "gold" : "smoke");
  Promise.all(anims.map((a) => a.finished)).then(done, done);
  setTimeout(done, 900); // falls Animationen im Hintergrund-Tab pausieren
}

function roundEndEffects() {
  const h = G.roundResult;
  h.delta.forEach((d, p) => {
    const t = isMe(p) ? $("#me-plate .me-top") : document.querySelector(`.seat[data-p="${p}"] .nameplate`);
    if (t) {
      scorePop(t, `${d > 0 ? "+" : ""}${d}`, d < 0);
      if (d > 0) FX.coins(t, isMe(p) ? 34 : 14); else FX.smoke(t, isMe(p) ? 34 : 16);
    }
  });
  Snd.play(h.delta[0] > 0 ? "good" : "bad");
}

function scorePop(target, text, neg) {
  const r = target.getBoundingClientRect();
  const s = el("div", `scorepop ${neg ? "neg" : ""}`, text);
  s.style.left = `${r.left + r.width / 2}px`;
  s.style.top = `${r.top}px`;
  document.body.appendChild(s);
  setTimeout(() => s.remove(), 2300);
}

function toast(text) {
  const t = el("div", "toast", text);
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), 4300);
}

function banner(title, text, bad = false, secs = 2.1) {
  const b = $("#banner");
  b.className = bad ? "bad" : "";
  b.innerHTML = `<div class="t">${title}</div>${text ? `<div class="d">${text}</div>` : ""}`;
  b.style.setProperty("--dur", `${secs}s`);
  void b.offsetWidth;
  b.classList.add("show");
  clearTimeout(banner.t);
  banner.t = setTimeout(() => b.classList.remove("show"), secs * 1000);
}

// ------------------------------------------------------------------ Overlays
function overlay(html, cls = "") {
  const o = $("#overlay");
  o.innerHTML = `<div class="panel ${cls}">${html}</div>`;
  o.classList.add("show");
  if (cls.startsWith("start")) StartBG.show(); else StartBG.hide();
  return o;
}
const closeOverlay = () => { $("#overlay").classList.remove("show"); $("#overlay").innerHTML = ""; StartBG.hide(); };

/** Platzierung zu gegebenen Punkten: gleiche Punkte = gleicher Platz; Reihenfolge stabil nach Platz, dann Sitz */
function standings(totals) {
  const order = [...totals.keys()].sort((x, y) => totals[y] - totals[x] || x - y);
  const place = totals.map((v) => 1 + totals.filter((o) => o > v).length);
  return { order, place };
}

const RR_H = 52; // Zeilenhöhe der Rangliste

function showRoundResult() {
  if (!G || G.phase !== "roundDone") return;
  clearTimeout(botTimer);
  const h = G.roundResult;
  const last = G.round >= G.rounds;
  const before = standings(h.total.map((t, p) => t - h.delta[p]));
  const after = standings(h.total);
  const animate = !FAST && countUp.done !== h;
  const start = animate ? before : after;
  const rows = [...Array(G.n).keys()].map((p) => {
    const hit = h.bids[p] === h.won[p];
    const idx = start.order.indexOf(p);
    return `<div class="rr ${isMe(p) ? "me" : ""}" data-p="${p}" style="top:${idx * RR_H}px">
      <span class="pl">${start.place[p]}.</span>
      <span class="nmc">${avatarHTML(p)}${pName(p)}<i class="mv"></i></span>
      <span>${h.bids[p]}</span>
      <span class="${hit ? "ok" : "miss"}">${h.won[p]} ${hit ? "✓" : "✗"}</span>
      <span class="d ${h.delta[p] >= 0 ? "pos" : "neg"}">${h.delta[p] > 0 ? "+" : ""}${h.delta[p]}</span>
      <span class="t">${animate ? h.total[p] - h.delta[p] : h.total[p]}</span></div>`;
  }).join("");
  const mine = h.bids[0] === h.won[0];
  overlay(i18`
    <h2>Runde ${G.round} von ${G.rounds}</h2>
    <p class="sub">${mine ? i18("🎯 Du hast deine Vorhersage genau getroffen!") : i18`Knapp daneben: ${h.bids[0]} angesagt, ${h.won[0]} gemacht.`}</p>
    <div class="rres">
      <div class="rr h"><span class="pl">#</span><span class="nmc">Spieler</span><span>Ansage</span><span>Stiche</span><span>Punkte</span><span>Gesamt</span></div>
      <div class="rlist" style="height:${G.n * RR_H}px">${rows}</div>
    </div>
    <button class="bigbtn" id="next-round">${last ? i18("Zum Endergebnis") : i18`Weiter zu Runde ${G.round + 1}`}</button>
    <button class="bigbtn alt" id="open-block">📜 Block der Wahrheit</button>`, "rres");
  $("#next-round").onclick = () => { if (MP.an) return Freunde.weiter(); closeOverlay(); apply({ type: "next" }); schedule(); };
  $("#open-block").onclick = () => showBlock(showRoundResult);
  if (animate) countUp(h, before, after);
  if (MP.an) Freunde.bereit();
}

/** Erst zählen die Punkte in der alten Reihenfolge hoch, dann rutschen die Spieler auf ihre neuen Plätze */
function countUp(h, before, after) {
  countUp.done = h;
  const rows = [...document.querySelectorAll(".rres .rlist .rr")];
  let t0 = 250;
  before.order.forEach((p, k) => {
    const row = rows.find((r) => +r.dataset.p === p);
    const tEl = row.querySelector(".t"), dEl = row.querySelector(".d");
    const from = h.total[p] - h.delta[p], to = h.total[p];
    dEl.style.visibility = "hidden";
    setTimeout(() => {
      dEl.style.visibility = "";
      row.classList.add("pop");
      Snd.play(h.delta[p] > 0 ? "tick" : "err");
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        setTimeout(() => {
          tEl.textContent = Math.round(from + ((to - from) * i) / steps);
          tEl.classList.remove("tick"); void tEl.offsetWidth; tEl.classList.add("tick");
        }, i * 45);
      }
    }, t0 + k * 240);
  });
  // danach neu sortieren
  const moveAt = t0 + G.n * 240 + 600;
  setTimeout(() => {
    let moved = false;
    rows.forEach((row) => {
      const p = +row.dataset.p;
      const from = before.order.indexOf(p), to = after.order.indexOf(p);
      row.style.top = `${to * RR_H}px`;
      row.querySelector(".pl").textContent = `${after.place[p]}.`;
      const d = before.place[p] - after.place[p];
      const mv = row.querySelector(".mv");
      if (d > 0) { mv.textContent = `▲${d}`; mv.className = "mv up"; }
      else if (d < 0) { mv.textContent = `▼${-d}`; mv.className = "mv down"; }
      if (from !== to) { moved = true; row.classList.add(to < from ? "rise" : "fall"); }
    });
    if (moved) Snd.play("deal");
  }, moveAt);
}

function showBlock(back = null) {
  if (!G) return;
  const ps = [...Array(G.n).keys()];
  const head = i18`<tr><th class="rn">Runde</th>${ps.map((p) => `<th colspan="2" class="pc" style="color:${SEAT_COLORS[p]}">${pName(p)}</th>`).join("")}</tr>`;
  let body = "";
  for (let r = 1; r <= G.rounds; r++) {
    const h = G.history[r - 1];
    const cur = !h && r === G.round;
    body += `<tr class="${cur ? "cur" : !h ? "future" : ""}"><td class="rn">${r}</td>`;
    for (const p of ps) {
      if (h) {
        const d = h.delta[p];
        body += `<td class="pc"><span class="bt">${h.bids[p]} → ${h.won[p]}</span></td><td><span class="tot">${h.total[p]}</span> <span class="d ${d >= 0 ? "pos" : "neg"}">${d > 0 ? "+" : ""}${d}</span></td>`;
      } else if (cur) {
        const b = G.bids[p] !== null && hiddenBid(p) ? "?" : G.bids[p];
        body += `<td class="pc"><span class="bt">${b === null ? "–" : i18`Ansage ${b}`}</span></td><td><span class="bt">${b === null ? "" : i18`${G.won[p]} Stiche`}</span></td>`;
      } else body += `<td class="pc"></td><td></td>`;
    }
    body += "</tr>";
  }
  const hits = ps.map((p) => G.history.filter((h) => h.bids[p] === h.won[p]).length);
  const graph = blockView === "grafik";
  const chart = G.history.length ? chartSVG() : i18`<p class="sub" style="padding:30px 0">Die Grafik erscheint nach der ersten Runde.</p>`;
  overlay(i18`
    <button class="round small close" id="blk-close">✕</button>
    <div class="seg blk-view"><button data-v="tabelle" class="${graph ? "" : "on"}">▦ Tabelle</button><button data-v="grafik" class="${graph ? "on" : ""}">📈 Verlauf</button></div>
    <h2>📜 Block der Wahrheit</h2>
    ${graph ? `<div class="block-graph">${chart}</div>` : `<div class="block-wrap"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`}
    <div class="block-sum">${ps.map((p) => i18`<span class="pill"><i style="background:${SEAT_COLORS[p]}"></i>${pName(p)}: <b>${G.scores[p]}</b> · ${hits[p]}/${G.history.length} getroffen</span>`).join(" ")}</div>`, "block");
  $("#blk-close").onclick = () => (back ? back() : closeOverlay());
  document.querySelectorAll(".blk-view button").forEach((b) => (b.onclick = () => {
    blockView = b.dataset.v;
    store.set("wz-block", blockView);
    showBlock(back);
  }));
  if (!graph) {
    const cur = document.querySelector(".block tr.cur") || document.querySelectorAll(".block tbody tr")[Math.max(0, G.history.length - 1)];
    if (cur) cur.scrollIntoView({ block: "center" });
  }
}
let blockView = store.get("wz-block", "tabelle");

function showLastTrick() {
  if (!G || !G.lastTrick) return;
  const lt = G.lastTrick;
  overlay(i18`<h2>Letzter Stich</h2>
    <div class="lt-row">${lt.cards.map((t) => `<div class="it ${t.p === lt.winner ? "win" : ""}">${cardHTML(t.c)}<span>${nameOf(t.p)}</span></div>`).join("")}</div>
    <p class="sub">${isMe(lt.winner) ? i18("Du hast") : i18`${pName(lt.winner)} hat`} ihn gewonnen.</p>
    <button class="bigbtn alt" id="lt-close">Schließen</button>`);
  $("#lt-close").onclick = closeOverlay;
}

function chartSVG() {
  const Wd = 640, Ht = 220, PL = 40, PR = 12, PT = 12, PB = 24;
  const R = G.history.length;
  const all = [0, ...G.history.flatMap((h) => h.total)];
  const lo = Math.min(...all), hi = Math.max(...all, 10);
  const RX = G.rounds;  // Achse immer bis zur letzten Runde
  const X = (r) => PL + (r / RX) * (Wd - PL - PR);
  const Y = (v) => PT + (1 - (v - lo) / (hi - lo || 1)) * (Ht - PT - PB);
  let g = "";
  const step = hi - lo > 400 ? 100 : 50;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    g += `<line x1="${PL}" x2="${Wd - PR}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 0 ? "#6b5f99" : "#2e2850"}" stroke-width="${v === 0 ? 1.5 : 1}"/><text x="${PL - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  for (let r = 1; r <= RX; r++) {
    if (RX <= 12 || r % 2 === 0 || r === 1) g += `<text x="${X(r)}" y="${Ht - 6}" text-anchor="middle" ${r > R ? 'opacity=".45"' : ""}>${r}</text>`;
    g += `<line x1="${X(r)}" x2="${X(r)}" y1="${Ht - PB}" y2="${Ht - PB + 3}" stroke="#3e3473"/>`;
  }
  for (let p = G.n - 1; p >= 0; p--) {
    const pts = [[X(0), Y(0)], ...G.history.map((h, i) => [X(i + 1), Y(h.total[p])])];
    g += `<polyline fill="none" stroke="${SEAT_COLORS[p]}" stroke-width="${isMe(p) ? 4 : 2.5}" stroke-linejoin="round" points="${pts.map((q) => q.join(",")).join(" ")}"/>`;
    const [lx, ly] = pts[pts.length - 1];
    g += `<circle cx="${lx}" cy="${ly}" r="4" fill="${SEAT_COLORS[p]}"/>`;
  }
  return `<svg class="chart" viewBox="0 0 ${Wd} ${Ht}">${g}</svg>
    <div class="legend">${G.names.map((nm, p) => `<span><i style="background:${SEAT_COLORS[p]}"></i>${shownName(nm)}</span>`).join("")}</div>`;
}

/** Kasten im Endergebnis: gegen welche KI-Stufe und mit welchen Regeln gespielt wurde */
function gameInfoHTML() {
  const o = G.opts || {};
  const rules = [o.pm1 && i18("Plus/minus Eins"), o.hellsehen && i18("Hellsehen"), o.verdeckt && i18("Verdeckter Tipp"), o.geheim && i18("Geheime Vorhersage"), o.zfrei && i18("Nach Zauberer frei")].filter(Boolean);
  return i18`<div class="res-info">
    <div><span>KI-Stufe</span><b>${MP.an && !cfg.ki ? "–" : LEVEL_NAME[cfg.level] || cfg.level}</b></div>
    <div><span>Spieler</span><b>${G.n}</b></div>
    <div class="wide"><span>Regeln</span><b>${rules.length ? rules.join(" · ") : i18("Standard (offizielle Regeln)")}</b></div></div>`;
}
function showResults() {
  if (!G) return;
  clearTimeout(botTimer);
  const rk = W.ranking(G);
  const iWin = rk[0].score === G.scores[0];
  const hits = (p) => G.history.filter((h) => h.bids[p] === h.won[p]).length;
  const rows = rk.map((r) => i18`<div class="r ${r.place === 1 ? "win" : ""}">
      <span>${r.place === 1 ? "👑" : `${r.place}.`} ${pName(r.p)} <span class="st">· ${hits(r.p)} von ${G.history.length} Vorhersagen getroffen</span></span>
      <span class="num">${r.score}</span></div>`).join("");
  const tie = rk.filter((r) => r.place === 1).length > 1;
  overlay(i18`<h2>${iWin ? (tie ? i18("Geteilter Sieg!") : i18("Du gewinnst!")) : i18`${pName(rk[0].p)} gewinnt`}</h2>
    ${gameInfoHTML()}
    ${trainResultHTML()}
    <div class="results">${rows}</div>
    ${chartSVG()}
    ${coach && coach.points.length > 3 ? i18`<button class="bigbtn" id="res-review">🔮 Deine Partie im Rückblick</button>` : ""}
    <button class="bigbtn ${coach && coach.points.length > 3 ? "alt" : ""}" id="res-new">${MP.an ? i18("Nochmal mit Freunden") : i18("Neues Spiel")}</button>
    <button class="bigbtn alt" id="res-block">📜 Block der Wahrheit</button>`, "results");
  $("#res-new").onclick = MP.an ? Freunde.zumRaum : showStart;
  if ($("#res-review")) $("#res-review").onclick = () => showReview(showResults);
  $("#res-block").onclick = () => showBlock(showResults);
  if (!showResults.done) {
    const me = rk.find((r) => r.p === 0);
    track("Wizard", "Ende", `${G.n} Spieler`, MP.an ? "Freunde" : LV_TRACK[cfg.level] || cfg.level, `Platz ${me.place}`);
    track("Wizard", "Punkte", `${G.n} Spieler`, scoreBucket(G.scores[0]));
  }
  if (iWin && !showResults.done) { confetti(); Snd.play("fanfare"); FX.fireworks(7); }
  else if (!showResults.done && Snd.on) Music.sting("end");
  showResults.done = true;
}

// ------------------------------------------------------------------ Rückblick nach der Partie (Vorbild: Kuhhandel KI)
// Übersicht: schlanke Zeilen mit ▶ – Einzelheiten zeigt ein kleines Replay-Fenster (Stich oder Ansage nachgespielt).
const RV = { W: 640, H: 220, L: 40, R: 12, T: 14, B: 24 };
const rvCard = (c, w = 46, cls = "") => `<div class="rv-c ${cls}" style="--w:${w}px">${Cards.cardHTML(c)}</div>`;
const rvPct = (v) => (v > 0 && v < 0.01 ? "<1" : Math.round(v * 100));
const rvRing = (frac, center) => `<svg class="rv-ring" viewBox="0 0 42 42" aria-hidden="true">
  <circle class="rbg" cx="21" cy="21" r="15.915"/><circle class="rfg" cx="21" cy="21" r="15.915" data-v="${Math.round(frac * 100)}" style="stroke-dasharray:0 100"/>
  <text x="21" y="24.5" text-anchor="middle">${center}</text></svg>`;
const rvMeter = (label, a) => (a ? `<div class="rv-meter"><span>${label}</span><span class="mbar"><i data-w="${Math.round((100 * a.agree) / a.n)}"></i></span><b>${Math.round((100 * a.agree) / a.n)} %</b></div>` : "");
const rvTile = (num, label, cls = "") => `<div class="rv-tile ${cls}"><b>${num}</b><span>${label}</span></div>`;
const rvDelta = (d) => (Math.abs(d) < 1 ? `<span class="dl eq">±0</span>` : `<span class="dl ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : "−"}${Math.abs(d)}</span>`);
const rvTrumpChip = (t) => (t === null || t === undefined ? i18`<span class="schip none">kein Trumpf</span>` : Cards.suitChip(t));
const rvName = (p) => (p === 0 ? i18("Du") : pName(p));

function rvChance(name, color, b, a, me) {
  return `<div class="rv-cr${me ? " me" : ""}" style="--c:${color}"><span class="cn">${name}${rvDelta(Math.round((a - b) * 100))}</span>
    <span class="cbar"><i class="old" style="width:${(b * 100).toFixed(1)}%"></i><i class="new" data-w="${(a * 100).toFixed(1)}" style="width:${(b * 100).toFixed(1)}%"></i></span>
    <b>${rvPct(a)}%</b></div>`;
}

function rvChart(S) {
  const { W: Wd, H, L: PL, R, T, B } = RV;
  const n = S.points.length;
  const x = (i) => PL + (n > 1 ? (i / (n - 1)) * (Wd - PL - R) : 0);
  const y = (v) => T + (1 - v) * (H - T - B);
  const path = (vals) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  let g = "";
  for (const v of [0, 0.25, 0.5, 0.75, 1]) g += `<line class="grid" x1="${PL}" x2="${Wd - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${PL - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`;
  g += `<line class="fair" x1="${PL}" x2="${Wd - R}" y1="${y(1 / S.n)}" y2="${y(1 / S.n)}"/>`;
  let last = null;
  S.rounds.forEach((r, i) => {
    if (r !== last && i > 0 && S.kinds[i] !== "end") {
      const xr = x(i - 0.5);
      g += `<line class="rl" x1="${xr}" x2="${xr}" y1="${T}" y2="${y(0)}"/>`;
      if (S.totalRounds <= 12 || r % 2 === 1) g += `<text class="ax" x="${xr + 3}" y="${H - 6}">${r}</text>`;
    }
    last = r;
  });
  g += `<text class="ax" x="${PL}" y="${H - 6}">1</text>`;
  const others = S.others.map((vals, q) => (q === 0 ? "" : `<path class="opp" style="stroke:${SEAT_COLORS[q]}" d="${path(vals)}"/>`)).join("");
  const marks = S.moments.map((m, k) => {
    const mx = (x(m.i - 1) + x(m.i)) / 2, my = (y(S.points[m.i - 1]) + y(S.points[m.i])) / 2;
    const by = Math.max(T + 10, Math.min(y(S.points[m.i - 1]), y(S.points[m.i])) - 20);
    return `<g class="tm${m.kind === "ai" ? " ai" : ""}" data-m="${k}"><line x1="${mx}" x2="${mx}" y1="${by + 9}" y2="${my}"/><rect x="${mx - 9}" y="${by - 9}" width="18" height="18"/><text x="${mx}" y="${by + 4}" text-anchor="middle">${k + 1}</text></g>`;
  }).join("");
  return i18`<svg class="rv-chart" viewBox="0 0 ${Wd} ${H}" role="img" aria-label="Siegchance im Spielverlauf">${g}${others}
    <path class="me" style="stroke:${SEAT_COLORS[0]}" d="${path(S.points)}"/>
    <line class="cross" x1="0" x2="0" y1="${T}" y2="${y(0)}" style="display:none"/><rect class="dot" width="8" height="8" style="display:none"/>${marks}</svg>`;
}

// ---- Replays: Daten für das kleine Fenster
let RV_LIST = [];
const rvPlayBtn = (spec) => { RV_LIST.push(spec); return i18`<button class="rv-play" data-rp="${RV_LIST.length - 1}" title="Nachspielen" aria-label="Nachspielen">▶</button>`; };
/** Stich nachspielen. ai = { you, ai } markiert deine Karte und zeigt, was die KI gespielt hätte. */
function rvTrickSpec(t, extra = {}) {
  const won = (t.wonAll || []).slice();
  if (won.length) won[t.winner] -= 1;   // vor dem Stich
  return { type: "trick", title: i18`Runde ${t.round} · Stich ${t.no}`, cards: t.cards, winner: t.winner, trump: t.trump, bids: t.bids, won, ...extra };
}
/** Ansage nachspielen: deine Hand, dann die Ansagen der Reihe nach (null = noch nicht angesagt). */
function rvBidSpec(round, hand, bids, dealer, trump, extra = {}) {
  return { type: "bid", title: i18`Runde ${round} · Ansage`, round, hand, bids, dealer, trump, ...extra };
}
const rvHist = (round) => G.history.find((h) => h.round === round);
function rvResultOf(round) {
  const h = rvHist(round);
  return h ? { bid: h.bids[0], won: h.won[0], delta: h.delta[0] } : null;
}

/** Eine Zeile der Übersicht */
function rvRow({ num = null, tag = null, cls = "", title, sub = "", mid = "", right = "", spec = null }) {
  return `<div class="rv-row ${cls}">${num !== null ? `<span class="rnum">${num}</span>` : ""}
    <div class="rtxt">${tag ? `<span class="tag">${tag}</span>` : ""}<b>${title}</b>${sub ? `<small>${sub}</small>` : ""}</div>
    ${mid}${right}${spec ? rvPlayBtn(spec) : `<span class="rv-play off"></span>`}</div>`;
}
const rvVs = (you, ai, isCard) => i18`<div class="rv-vs"><span>Du</span>${isCard ? rvCard(you, 30) : `<b>${you}</b>`}<span class="ki">🤖 KI</span>${isCard ? rvCard(ai, 30) : `<b>${ai}</b>`}</div>`;

/** Replay für eine KI-Abweichung (Ansage oder Karte) */
function rvSpecFromDecision(x) {
  if (x.cat === "play") {
    const pt = coach.points[x.pt];
    if (pt && pt.kind === "trick" && pt.round === x.round) return rvTrickSpec(pt, { ai: { you: x.you, ai: x.ai }, title: i18(x.ctx) });
    return rvTrickSpec({ round: x.round, no: 0, cards: [...x.trick, { p: 0, c: x.you }], winner: null, trump: x.trump, bids: x.bids, wonAll: x.wonAll }, { ai: { you: x.you, ai: x.ai }, title: i18(x.ctx) });
  }
  if (x.trumpPick) return null;
  return rvBidSpec(x.round, x.hand, x.bids, x.dealer, x.trump, { you: x.you, ai: x.ai, result: rvResultOf(x.round), title: i18(x.ctx) });
}

function showReview(back = null) {
  if (!G || !coach) return;
  const S = i18.deep(Coach.summary(coach, G));
  const B = S.bids, P = S.plays;
  RV_LIST = [];
  const pctS = (a) => (a ? `${Math.round((100 * a.agree) / a.n)} %` : "–");

  // Schlüsselmomente
  const momentSpec = (m) => {
    const pt = m.pt, ai = m.ai;
    const extra = { before: m.before, after: m.after, title: m.title };
    if (pt.kind === "trick") return rvTrickSpec(pt, { ...extra, ai: ai && ai.cat === "play" ? { you: ai.you, ai: ai.ai } : null, result: pt.result ? rvResultOf(pt.round) : null });
    if (pt.kind === "bids" && coach.hands[pt.round]) {
      return rvBidSpec(pt.round, sortedHand(coach.hands[pt.round].hand), pt.bids, pt.dealer, pt.trump,
        { ...extra, you: pt.bids[0], ai: ai && ai.cat === "bid" && !ai.trumpPick ? ai.ai : null, result: rvResultOf(pt.round) });
    }
    return null;
  };
  const mSpecs = S.moments.map(momentSpec);
  const momentsHTML = S.moments.length ? `<div class="rv-list">${S.moments.map((m, k) => rvRow({
      num: k + 1, cls: `${m.d > 0 ? "up" : "down"}${m.kind === "ai" ? " ai" : ""}`, title: m.title, sub: m.detail,
      right: i18`<div class="rv-ch"><small>deine Chance</small><span>${rvPct(m.before[0])}% → <b>${rvPct(m.after[0])}%</b></span></div>`, spec: mSpecs[k],
    })).join("")}</div>` : i18`<p class="muted">Keine großen Ausschläge – deine Chancen haben sich eher gleichmäßig entwickelt.</p>`;

  // Ansagen
  const tpos = Math.max(0, Math.min(100, 50 + B.tendency * 25));
  const tword = B.tendency > 0.25 ? [i18("eher zu vorsichtig"), "warn"] : B.tendency < -0.25 ? [i18("eher zu gierig"), "warn"] : [i18("genau richtig"), "ok"];
  const roundRows = B.highlights.map((r) => rvRow({
    tag: r.kind === "best" ? i18("Volltreffer") : i18("Daneben"), cls: r.kind === "best" ? "up" : "down", title: i18`Runde ${r.round}`,
    sub: i18`${r.bid} angesagt, ${r.won} gemacht`, right: `<span class="rv-pts ${r.delta >= 0 ? "up" : "down"}">${r.delta > 0 ? "+" : ""}${r.delta}</span>`,
    spec: r.hand ? rvBidSpec(r.round, r.hand, r.bids, rvHist(r.round).dealer, r.trump, { result: { bid: r.bid, won: r.won, delta: r.delta }, you: r.bid }) : null,
  })).join("");
  const aiRows = (xs) => (xs.length ? `<div class="rv-list">${xs.map((x) => rvRow({
      title: i18(x.ctx), mid: rvVs(x.trumpPick ? sColor(x.you) : x.you, x.trumpPick ? sColor(x.ai) : x.ai, x.cat === "play"), spec: rvSpecFromDecision(x),
    })).join("")}</div>` : i18`<p class="muted">Hier hätte die KI nirgends deutlich anders entschieden.</p>`);
  // Jede Runde ein Balken: Mitte = Ansage der KI, Balken = deine Ansage (links weniger, rechts mehr), ◆ = gemacht
  const bidRecs = coach.decisions.filter((x) => x.cat === "bid" && !x.trumpPick);
  const madeOf = (r) => { const h = rvHist(r); return h ? h.won[0] : null; };
  const span = Math.max(2, ...bidRecs.map((x) => Math.abs(x.you - x.ai)), ...bidRecs.map((x) => (madeOf(x.round) === null ? 0 : Math.abs(madeOf(x.round) - x.ai))));
  const bpos = (v, ai) => 50 + ((v - ai) / span) * 44;
  const ticks = Array.from({ length: 2 * span + 1 }, (_, i) => `<i class="tk" style="left:${50 + ((i - span) / span) * 44}%"></i>`).join("");
  const bidBars = bidRecs.length ? i18`<div class="rv-blg"><span><i class="c"></i>Ansage der KI</span><span><i class="f"></i>deine Ansage</span><span><i class="w"></i>gemacht</span><span class="dim">antippen = deine Karten</span></div>
    <div class="rv-bars">${bidRecs.map((x) => {
      const made = madeOf(x.round), res = rvResultOf(x.round), d = x.you - x.ai;
      const a = bpos(Math.min(x.you, x.ai), x.ai), b = bpos(Math.max(x.you, x.ai), x.ai);
      return i18`<div class="rv-br${d ? " diff" : ""}">
        <button class="brh" type="button"><span class="rn">R${x.round}</span>
          <span class="btrack">${ticks}${d ? `<i class="bfill ${d > 0 ? "more" : "less"}" style="left:${a}%;width:${b - a}%"></i>` : ""}<i class="bc"></i>
            <i class="bme${d ? "" : " same"}" style="left:${bpos(x.you, x.ai)}%"></i>${made !== null ? `<i class="bwon" style="left:${bpos(made, x.ai)}%"></i>` : ""}</span>
          <span class="bt">Du <b>${x.you}</b> · KI <b>${x.ai}</b></span>${res ? `<span class="rv-pts ${res.delta >= 0 ? "up" : "down"}">${res.delta > 0 ? "+" : ""}${res.delta}</span>` : `<span class="rv-pts"></span>`}</button>
        <div class="bdet" hidden><div class="bhand">${x.hand.map((c) => rvCard(c, 38)).join("")}</div>
          <div class="binfo">Trumpf ${rvTrumpChip(x.trump)} · ${made !== null ? i18`gemacht: <b>${made}</b>` : ""}${rvPlayBtn(rvSpecFromDecision(x))}</div></div></div>`;
    }).join("")}</div>` : i18`<p class="muted">Keine Ansagen aufgezeichnet.</p>`;
  const tabB = i18`
    <div class="rv-tiles">${rvTile(`${B.hit}/${B.rounds}`, i18("getroffen"), B.hit * 2 >= B.rounds ? "good" : "")}${rvTile(B.high, i18("zu viel angesagt"), B.high ? "bad" : "")}
      ${rvTile(B.low, i18("zu wenig angesagt"), B.low ? "bad" : "")}${rvTile((B.points > 0 ? "+" : "") + B.points, i18("Punkte"), B.points >= 0 ? "good" : "bad")}</div>
    <div class="rv-scale"><div class="st"><b>Deine Ansagen</b><span class="${tword[1]}">${tword[0]}</span></div>
      <div class="sbar"><i class="mid"></i><span class="mk" data-l="${tpos.toFixed(1)}"></span></div>
      <div class="sl"><span>zu gierig</span><span>passend</span><span>zu vorsichtig</span></div>
      <div class="snote">Im Schnitt ${Math.abs(B.tendency).toFixed(1)} Stiche ${B.tendency >= 0 ? i18("mehr") : i18("weniger")} gemacht als angesagt</div></div>
    <h4>Beste und schlechteste Runden</h4>${roundRows ? `<div class="rv-list">${roundRows}</div>` : i18`<p class="muted">Keine besonders auffälligen Runden.</p>`}
    <h4>Deine Ansagen neben der KI</h4>${rvMeter(i18("Wie die KI"), B.agree)}${bidBars}`;
  const tabP = i18`
    <div class="rv-tiles">${rvTile(`${P.won}/${P.total}`, i18("Stiche geholt"))}${rvTile(P.z, i18("Zauberer gespielt"))}${rvTile(P.n, i18("Narren gespielt"))}
      ${rvTile(P.trumpWins, i18("mit Trumpf gestochen"))}${rvTile(P.over, i18("Stiche zu viel"), P.over ? "bad" : "good")}</div>
    <h4>Hier hätte die KI anders gespielt</h4>${rvMeter(i18("Wie die KI"), P.agree)}${aiRows(P.notable)}`;

  overlay(i18`<h2>${S.won ? "🏆 " : ""}Deine Partie im Rückblick</h2>
    ${S.agree ? i18`<div class="rv-head">${rvRing(S.agree.agree / S.agree.n, pctS(S.agree))}
      <div><b>Du hast in ${pctS(S.agree)} der Fälle so entschieden wie die KI.</b>${rvMeter(i18("Ansagen"), B.agree)}${rvMeter(i18("Ausspielen"), P.agree)}</div></div>` : ""}
    <h3>Siegchance</h3>
    <div class="rv-legend">${S.names.map((nm, q) => `<span class="${q === 0 ? "me" : ""}"><i style="background:${SEAT_COLORS[q]}"></i>${q === 0 ? i18("Du") : nm}</span>`).join("")}<span class="hint">Fahr über die Kurve · Nummer = Replay</span></div>
    ${rvChart(S)}<div class="rv-cap" id="rv-cap">&nbsp;</div>
    <h4>Deine Schlüsselmomente</h4>${momentsHTML}
    <div class="rv-tabs"><button data-tab="b" class="on">🎯 Ansagen</button><button data-tab="p">🃏 Stiche</button></div>
    <section class="rv-tab" data-tab="b">${tabB}</section><section class="rv-tab" data-tab="p" hidden>${tabP}</section>
    <p class="rv-foot">Einschätzungen der trainierten KI: stark, aber nicht perfekt – eine Zweitmeinung, kein Urteil.</p>
    <button class="bigbtn alt" id="rv-close">Zurück</button>`, "review");
  $("#rv-close").onclick = () => (back ? back() : closeOverlay());
  const ov = $("#overlay");
  ov.querySelectorAll(".rv-play[data-rp]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); showReplay(RV_LIST[+b.dataset.rp]); }));
  ov.querySelectorAll(".rv-br .brh").forEach((h) => (h.onclick = () => {
    const det = h.nextElementSibling; det.hidden = !det.hidden; h.parentElement.classList.toggle("open", !det.hidden);
  }));
  ov.querySelectorAll(".rv-chart .tm").forEach((g) => g.addEventListener("click", () => { const s = mSpecs[+g.dataset.m]; if (s) showReplay(s); }));
  const animate = (root) => setTimeout(() => {
    root.querySelectorAll(".rfg").forEach((c) => { c.style.strokeDasharray = `${c.dataset.v} ${100 - c.dataset.v}`; });
    root.querySelectorAll(".mbar i").forEach((b) => { b.style.width = `${b.dataset.w}%`; });
    root.querySelectorAll(".mk").forEach((m) => { m.style.left = `${m.dataset.l}%`; });
  }, 80);
  animate(ov);
  ov.querySelectorAll(".rv-tabs button").forEach((b) => (b.onclick = () => {
    ov.querySelectorAll(".rv-tabs button").forEach((x) => x.classList.toggle("on", x === b));
    ov.querySelectorAll("section.rv-tab").forEach((sec) => {
      sec.hidden = sec.dataset.tab !== b.dataset.tab;
      if (!sec.hidden) { sec.querySelectorAll(".mbar i").forEach((x) => { x.style.width = "0"; }); sec.querySelectorAll(".mk").forEach((x) => { x.style.left = "50%"; }); animate(sec); }
    });
  }));
  const svg = ov.querySelector(".rv-chart"), cap = $("#rv-cap"), n = S.points.length;
  const pick = (e) => {
    const r = svg.getBoundingClientRect(), span = RV.W - RV.L - RV.R;
    const i = Math.max(0, Math.min(n - 1, Math.round(((((e.clientX - r.left) / r.width) * RV.W - RV.L) / span) * (n - 1))));
    const px = RV.L + (n > 1 ? (i / (n - 1)) * span : 0), py = RV.T + (1 - S.points[i]) * (RV.H - RV.T - RV.B);
    const cr = svg.querySelector(".cross"), dot = svg.querySelector(".dot");
    cr.setAttribute("x1", px); cr.setAttribute("x2", px); cr.style.display = "";
    dot.setAttribute("x", px - 4); dot.setAttribute("y", py - 4); dot.style.display = "";
    const all = S.names.map((nm, q) => [q === 0 ? i18("Du") : nm, S.others[q][i], q]).sort((a, b) => b[1] - a[1])
      .map(([nm, v, q]) => `<span class="${q === 0 ? "me" : ""}" style="color:${SEAT_COLORS[q]}">${nm} ${rvPct(v)}%</span>`).join(" · ");
    cap.innerHTML = `<div>${all}</div><div class="muted">${S.labels[i]}</div>`;
  };
  svg.addEventListener("pointermove", pick);
  svg.addEventListener("pointerdown", pick);
}

// ---- Replay-Fenster: kleiner Tisch, alle Spieler im Kreis, Ablauf Schritt für Schritt mit Klartext darunter
function showReplay(spec) {
  if (!spec || !G) return;
  const n = G.n, SW = 460, SH = 320, CX = SW / 2, CY = 150;
  const ang = (p) => Math.PI / 2 + (p * 2 * Math.PI) / n;
  const seatXY = (p) => [CX + 182 * Math.cos(ang(p)), CY + 128 * Math.sin(ang(p))];
  const slotXY = (p) => [CX + 74 * Math.cos(ang(p)), CY + 50 * Math.sin(ang(p))];
  const bidTxt = (p) => (spec.bids && spec.bids[p] !== null && spec.bids[p] !== undefined ? spec.bids[p] : "…");
  const seats = [...Array(n).keys()].map((p) => {
    const [x, y] = seatXY(p);
    const info = spec.type === "trick" ? i18`Ansage ${bidTxt(p)} · <b class="w">${spec.won ? spec.won[p] : 0}</b> Stiche` : i18`<span class="bb">Ansage <b>?</b></span>`;
    return `<div class="rp-seat${p === 0 ? " me" : ""}" data-p="${p}" style="left:${x}px;top:${y}px;--c:${SEAT_COLORS[p]}">${avatarHTML(p)}<span class="nm">${rvName(p)}</span><span class="info">${info}</span></div>`;
  }).join("");
  let center = "";
  if (spec.type === "trick") {
    center = spec.cards.map((t, i) => { const [x, y] = seatXY(t.p); return `<div class="rp-card" data-i="${i}" data-p="${t.p}" style="left:${x}px;top:${y}px">${rvCard(t.c, 54)}</div>`; }).join("");
    if (spec.ai) { const [x, y] = slotXY(0); center += i18`<div class="rp-card ghost" style="left:${x + 112}px;top:${y + 38}px">${rvCard(spec.ai.ai, 54)}<span class="lbl">🤖 KI</span></div>`; }
  } else {
    center = `<div class="rp-hand">${spec.hand.map((c) => rvCard(c, 44)).join("")}</div>`;
  }
  const bars = spec.before && spec.after ? i18`<div class="rp-bars"><div class="rp-h">Siegchancen</div>${G.names.map((_, q) => rvChance(rvName(q), SEAT_COLORS[q], spec.before[q], spec.after[q], q === 0)).join("")}</div>` : "";
  const o = el("div", "rp-ov", i18`<div class="panel rp">
    <h2>${spec.title}</h2>
    <div class="rp-stage" style="width:${SW}px;height:${SH}px"><div class="rp-trump">Trumpf ${rvTrumpChip(spec.trump)}</div>${seats}${center}</div>
    <div class="rp-cap">&nbsp;</div><div class="rp-res"></div>${bars}
    <div class="rp-btns"><button class="bigbtn alt" id="rp-again">⟲ Nochmal</button><button class="bigbtn" id="rp-close">Schließen</button></div></div>`);
  document.body.appendChild(o);
  // Bühne passt sich schmalen Bildschirmen an
  const st = o.querySelector(".rp-stage");
  const pn = o.querySelector(".panel"), pcs = getComputedStyle(pn);
  const avail = pn.clientWidth - parseFloat(pcs.paddingLeft) - parseFloat(pcs.paddingRight);
  const k = Math.min(1, avail / SW), ml = Math.max(0, (avail - SW * k) / 2);
  st.style.transform = `scale(${k})`; st.style.marginBottom = `${(k - 1) * SH}px`;
  st.style.marginLeft = `${ml}px`; st.style.marginRight = `${avail - SW - ml}px`;   // mittig, auch wenn verkleinert
  const close = () => o.remove();
  o.onclick = (e) => { if (e.target === o) close(); };
  o.querySelector("#rp-close").onclick = close;
  o.querySelector("#rp-again").onclick = () => { close(); showReplay(spec); };
  const cap = o.querySelector(".rp-cap"), res = o.querySelector(".rp-res");
  const at = (ms, fn) => setTimeout(() => { if (o.isConnected) fn(); }, ms);
  const say = (html) => { cap.innerHTML = html; cap.classList.remove("in"); void cap.offsetWidth; cap.classList.add("in"); };
  let t = 400;
  if (spec.type === "trick") {
    const cards = [...o.querySelectorAll(".rp-card[data-i]")];
    spec.cards.forEach((c, i) => {
      at(t, () => {
        const [x, y] = slotXY(c.p);
        Object.assign(cards[i].style, { left: `${x}px`, top: `${y}px` });
        cards[i].classList.add("in");
        say(`<b>${rvName(c.p)}</b> ${c.p === 0 ? i18("spielst") : i18("spielt")} ${cName(c.c)}`);
      });
      t += 900;
      if (spec.ai && c.p === 0) {
        at(t, () => { o.querySelector(".rp-card.ghost").classList.add("in"); say(i18`Du spielst <b>${cName(spec.ai.you)}</b> – die KI hätte <b>${cName(spec.ai.ai)}</b> gespielt`); });
        t += 1800;
      }
    });
    if (spec.winner !== null && spec.winner !== undefined) {
      const wi = spec.cards.findIndex((c) => c.p === spec.winner);
      at(t, () => { cards[wi].classList.add("win"); say(i18`<b>${rvName(spec.winner)}</b> ${spec.winner === 0 ? i18("holst") : i18("holt")} den Stich mit ${cName(spec.cards[wi].c)}`); });
      t += 1100;
      at(t, () => {
        const [x, y] = seatXY(spec.winner);
        cards.forEach((c) => { Object.assign(c.style, { left: `${x}px`, top: `${y}px` }); c.classList.add("out"); });
        const g = o.querySelector(".rp-card.ghost"); if (g) g.classList.remove("in");
        const w = o.querySelector(`.rp-seat[data-p="${spec.winner}"] .w`);
        if (w) { w.textContent = +w.textContent + 1; w.classList.add("pop"); }
      });
      t += 700;
    }
  } else {
    const order = [...Array(n).keys()].map((i) => (spec.dealer + 1 + i) % n);
    at(t, () => say(i18`Deine Karten in Runde ${spec.round}`));
    t += 1300;
    order.forEach((p) => {
      const b = spec.bids ? spec.bids[p] : null;
      if (b === null || b === undefined) return;
      at(t, () => {
        const bb = o.querySelector(`.rp-seat[data-p="${p}"] .bb`);
        bb.innerHTML = i18`Ansage <b>${b}</b>`; bb.classList.add("pop");
        say(p === 0 && spec.ai !== undefined && spec.ai !== null ? i18`Du sagst <b>${b}</b> an – die KI hätte <b>${spec.ai}</b> angesagt` : i18`<b>${rvName(p)}</b> ${p === 0 ? i18("sagst") : i18("sagt")} ${b} an`);
      });
      t += p === 0 && spec.ai !== undefined && spec.ai !== null ? 1900 : 800;
    });
    if (spec.bids && spec.bids[0] === null && spec.you !== undefined) {   // KI-Hinweis: deine Ansage kam als nächstes
      at(t, () => {
        const bb = o.querySelector(`.rp-seat[data-p="0"] .bb`);
        bb.innerHTML = i18`Ansage <b>${spec.you}</b>`; bb.classList.add("pop");
        say(spec.ai !== undefined && spec.ai !== null ? i18`Du sagst <b>${spec.you}</b> an – die KI hätte <b>${spec.ai}</b> angesagt` : i18`Du sagst ${spec.you} an`);
      });
      t += 1900;
    }
  }
  if (spec.result) {
    const r = spec.result;
    at(t, () => { res.innerHTML = i18`Am Ende der Runde: <b>${r.bid}</b> angesagt, <b>${r.won}</b> gemacht <span class="rv-pts ${r.delta >= 0 ? "up" : "down"}">${r.delta > 0 ? "+" : ""}${r.delta}</span>`; res.classList.add("on"); });
    t += 500;
  }
  at(t + 200, () => { const bb = o.querySelector(".rp-bars"); if (bb) { bb.classList.add("on"); bb.querySelectorAll(".cbar i.new").forEach((x) => { x.style.width = `${x.dataset.w}%`; }); } });
}

function confetti() {
  if (FAST) return;
  const c = el("canvas", "confetti");
  document.body.appendChild(c);
  c.width = innerWidth; c.height = innerHeight;
  const ctx = c.getContext("2d");
  const cols = ["#f5c542", "#2b63b5", "#2a9150", "#c0392b", "#7c5ce0", "#fff"];
  const ps = Array.from({ length: 160 }, () => ({
    x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4,
    r: 4 + Math.random() * 6, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, col: cols[Math.floor(Math.random() * cols.length)],
  }));
  let t = 0;
  (function frame() {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.col; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore();
    }
    if (++t < 260) requestAnimationFrame(frame); else c.remove();
  })();
}

const RULES_HTML = i18.pick(`
  <button class="round small close" id="rules-close" style="float:right">✕</button>
  <h2>📖 Regeln</h2>
  <p>Ziel: In jeder Runde <b>genau</b> vorhersagen, wie viele Stiche man macht. Wer am Ende die meisten Punkte hat, gewinnt.</p>
  <h3>Karten</h3>
  <ul><li>60 Karten: vier Farben – Menschen (blau), Elfen (grün), Zwerge (rot), Riesen (gelb) – mit den Werten 1 bis 13.</li>
  <li>4 <b>Zauberer</b>: immer höher als jede 13, gewinnen jeden Stich (der erste gespielte Zauberer gewinnt).</li>
  <li>4 <b>Narren</b>: niedriger als jede 1, verlieren jeden Stich – außer es liegen nur Narren im Stich, dann gewinnt der erste.</li></ul>
  <h3>Ablauf einer Runde</h3>
  <ul><li>In Runde 1 bekommt jeder 1 Karte, in Runde 2 zwei usw. Gespielt wird, bis alle 60 Karten verteilt sind:
    3 Spieler 20 Runden, 4 Spieler 15, 5 Spieler 12, 6 Spieler 10. Der Geber wechselt im Uhrzeigersinn.</li>
  <li><b>Trumpf:</b> Die oberste Karte des Reststapels wird aufgedeckt, ihre Farbe ist Trumpf. Ein Narr bedeutet: kein Trumpf.
    Ein Zauberer bedeutet: Der Geber sieht sich seine Karten an und bestimmt die Trumpffarbe. In der letzten Runde gibt es keinen Trumpf.</li>
  <li><b>Vorhersage:</b> Beginnend links vom Geber sagt jeder reihum an, wie viele Stiche er machen wird (0 bis Kartenzahl).</li>
  <li><b>Stiche:</b> Der linke Nachbar des Gebers spielt aus. Die ausgespielte Farbe muss bedient werden; wer nicht bedienen kann,
    spielt Trumpf oder wirft ab. Zauberer und Narren dürfen <b>immer</b> gespielt werden, auch wenn man bedienen könnte.
    Wer den Stich gewinnt, spielt den nächsten aus.</li>
  <li>Den Stich gewinnt: der erste Zauberer, sonst der höchste Trumpf, sonst die höchste Karte der ausgespielten Farbe.</li>
  <li>Wird mit einem <b>Zauberer</b> eröffnet, dürfen alle beliebige Karten spielen. Wird mit einem <b>Narren</b> eröffnet,
    bestimmt erst die nächste Farbkarte die Farbe, die bedient werden muss (folgt ein Zauberer, ist alles frei).</li></ul>
  <h3>Punkte</h3>
  <ul><li>Richtig vorhergesagt: <b>20 Punkte + 10 je Stich</b> (0 angesagt und 0 gemacht = 20).</li>
  <li>Daneben: <b>−10 Punkte je Stich</b> Abweichung, egal ob zu viel oder zu wenig.</li>
  <li>Gleichstand am Ende: Der Sieg wird geteilt.</li></ul>
  <h3>Varianten (aus der offiziellen Anleitung)</h3>
  <ul><li><b>Plus/minus Eins:</b> Die Summe aller Ansagen darf nicht der Zahl der Stiche entsprechen – der Letzte darf die passende Zahl nicht sagen.</li>
  <li><b>Hellsehen:</b> In der ersten Runde sieht jeder nur die Karten der anderen, nicht die eigene.</li>
  <li><b>Verdeckter Tipp:</b> Alle schreiben ihre Vorhersage zuerst geheim auf, dann wird gleichzeitig aufgedeckt – niemand wird von den anderen beeinflusst.</li>
  <li><b>Geheime Vorhersage:</b> Die Vorhersagen werden erst nach dem letzten Stich der Runde aufgedeckt.</li></ul>
  <h3>Hausregel (nicht offiziell)</h3>
  <ul><li><b>Nach Zauberer frei:</b> Sobald ein Zauberer im Stich liegt – auch wenn er nicht als erste Karte kam –, muss niemand mehr bedienen.
  Offiziell gilt das nur, wenn der Stich mit einem Zauberer eröffnet wird; sonst bleibt die ausgespielte Farbe bestehen.</li></ul>
  <p class="src">Nach der offiziellen Spielanleitung von AMIGO (Wizard von Ken Fisher). Inoffizielles Fan-Projekt, nicht verbunden mit AMIGO.</p>`, `
  <button class="round small close" id="rules-close" style="float:right">✕</button>
  <h2>📖 Rules</h2>
  <p>Goal: in every round, predict <b>exactly</b> how many tricks you will take. Whoever has the most points at the end wins.</p>
  <h3>Cards</h3>
  <ul><li>60 cards: four suits – Humans (blue), Elves (green), Dwarves (red), Giants (yellow) – with values 1 to 13.</li>
  <li>4 <b>Wizards</b>: always higher than any 13, they win every trick (the first Wizard played wins).</li>
  <li>4 <b>Jesters</b>: lower than any 1, they lose every trick – unless the trick contains only Jesters, then the first one wins.</li></ul>
  <h3>How a round works</h3>
  <ul><li>In round 1 everyone gets 1 card, in round 2 two cards, and so on, until all 60 cards are dealt: 3 players 20 rounds, 4 players 15, 5 players 12, 6 players 10. The dealer changes clockwise.</li>
  <li><b>Trump:</b> The top card of the remaining deck is revealed; its suit is trump. A Jester means no trump. A Wizard means the dealer looks at their cards and chooses the trump suit. There is no trump in the last round.</li>
  <li><b>Prediction:</b> Starting to the left of the dealer, everyone says in turn how many tricks they will take (0 up to the number of cards).</li>
  <li><b>Tricks:</b> The player to the dealer's left leads. You must follow the suit that was led; if you can't, play trump or discard. Wizards and Jesters may <b>always</b> be played, even if you could follow suit. Whoever wins the trick leads the next one.</li>
  <li>The trick is won by the first Wizard, otherwise the highest trump, otherwise the highest card of the suit led.</li>
  <li>If a <b>Wizard</b> is led, everyone may play any card. If a <b>Jester</b> is led, the next suit card decides which suit must be followed (if a Wizard comes next, anything goes).</li></ul>
  <h3>Points</h3>
  <ul><li>Correct prediction: <b>20 points + 10 per trick</b> (bid 0 and took 0 = 20).</li>
  <li>Wrong: <b>−10 points per trick</b> of difference, no matter whether too many or too few.</li>
  <li>Tie at the end: the victory is shared.</li></ul>
  <h3>Variants (from the official rules)</h3>
  <ul><li><b>Plus/minus one:</b> The sum of all bids must not equal the number of tricks – the last player may not bid the number that would fit.</li>
  <li><b>Clairvoyance:</b> In the first round everyone sees only the others' cards, not their own.</li>
  <li><b>Hidden bid:</b> Everyone first writes down their prediction in secret, then all are revealed at once – nobody is influenced by the others.</li>
  <li><b>Secret prediction:</b> The predictions are only revealed after the last trick of the round.</li></ul>
  <h3>House rule (not official)</h3>
  <ul><li><b>Free after Wizard:</b> As soon as there is a Wizard in the trick – even if it wasn't the first card – nobody has to follow suit any more. Officially this only applies when the trick is opened with a Wizard; otherwise the suit led stays in force.</li></ul>
  <p class="src">Based on the official AMIGO rules (Wizard by Ken Fisher). Unofficial fan project, not affiliated with AMIGO.</p>`, `
  <button class="round small close" id="rules-close" style="float:right">✕</button>
  <h2>📖 Reglas</h2>
  <p>Objetivo: predecir en cada ronda <b>exactamente</b> cuántas bazas harás. Gana quien tenga más puntos al final.</p>
  <h3>Cartas</h3>
  <ul><li>60 cartas: cuatro colores – Humanos (azul), Elfos (verde), Enanos (rojo), Gigantes (amarillo) – con valores del 1 al 13.</li>
  <li>4 <b>Magos</b>: siempre por encima de cualquier 13, ganan todas las bazas (gana el primer Mago jugado).</li>
  <li>4 <b>Bufones</b>: por debajo de cualquier 1, pierden todas las bazas, salvo que en la baza solo haya Bufones: entonces gana el primero.</li></ul>
  <h3>Cómo va una ronda</h3>
  <ul><li>En la ronda 1 cada jugador recibe 1 carta, en la ronda 2 dos, etc., hasta repartir las 60 cartas: 3 jugadores 20 rondas, 4 jugadores 15, 5 jugadores 12, 6 jugadores 10. El turno de repartir pasa en el sentido del reloj.</li>
  <li><b>Triunfo:</b> Se destapa la primera carta del mazo restante; su color es triunfo. Un Bufón significa: sin triunfo. Un Mago significa: quien reparte mira sus cartas y elige el color de triunfo. En la última ronda no hay triunfo.</li>
  <li><b>Predicción:</b> Empezando por la izquierda de quien reparte, cada uno dice por turno cuántas bazas hará (de 0 al número de cartas).</li>
  <li><b>Bazas:</b> Sale quien está a la izquierda de quien reparte. Hay que seguir el color de salida; si no puedes, juegas triunfo o te descartas. Magos y Bufones se pueden jugar <b>siempre</b>, aunque pudieras seguir el color. Quien gana la baza sale en la siguiente.</li>
  <li>Gana la baza el primer Mago; si no hay, el triunfo más alto; si no, la carta más alta del color de salida.</li>
  <li>Si se sale con un <b>Mago</b>, todos pueden jugar cualquier carta. Si se sale con un <b>Bufón</b>, la siguiente carta de color decide el color que hay que seguir (si sigue un Mago, todo vale).</li></ul>
  <h3>Puntos</h3>
  <ul><li>Predicción acertada: <b>20 puntos + 10 por baza</b> (apostar 0 y hacer 0 = 20).</li>
  <li>Fallo: <b>−10 puntos por baza</b> de diferencia, tanto de más como de menos.</li>
  <li>Empate al final: se comparte la victoria.</li></ul>
  <h3>Variantes (de las reglas oficiales)</h3>
  <ul><li><b>Más/menos uno:</b> La suma de las apuestas no puede coincidir con el número de bazas: el último no puede decir el número que cuadraría.</li>
  <li><b>Clarividencia:</b> En la primera ronda cada uno ve solo las cartas de los demás, no la suya.</li>
  <li><b>Apuesta oculta:</b> Todos anotan primero su predicción en secreto y luego se destapan a la vez, para que nadie influya en los demás.</li>
  <li><b>Predicción secreta:</b> Las predicciones se revelan después de la última baza de la ronda.</li></ul>
  <h3>Regla de la casa (no oficial)</h3>
  <ul><li><b>Libre tras un Mago:</b> En cuanto hay un Mago en la baza, aunque no fuera la primera carta, nadie tiene que seguir el color. Oficialmente solo vale si se sale con un Mago; si no, sigue mandando el color de salida.</li></ul>
  <p class="src">Según las reglas oficiales de AMIGO (Wizard, de Ken Fisher). Proyecto de fans no oficial, sin relación con AMIGO.</p>`);

function showRules() {
  const o = overlay(RULES_HTML, "rules");
  o.querySelector("#rules-close").onclick = closeOverlay;
}

// ------------------------------------------------------------------ Start
if (store.get("wz-defaults2", "0") !== "1") {
  ["wz-pm1", "wz-hell", "wz-zfrei"].forEach((k) => store.set(k, "1"));
  store.set("wz-defaults2", "1");
}
let LANG_SWITCH = false;
try { LANG_SWITCH = sessionStorage.getItem("sprachwechsel") === "1" && sessionStorage.getItem("wz-imspiel") === "1"; sessionStorage.removeItem("sprachwechsel"); } catch (e) { /* egal */ }
let startOpts = {
  n: +store.get("wz-n", 4),
  level: ({ profi: "schwer" })[store.get("wz-level", "mittel")] || store.get("wz-level", "mittel"),
  pm1: store.get("wz-pm1", "0") === "1",
  hellsehen: store.get("wz-hell", "0") === "1",
  verdeckt: store.get("wz-verd", "0") === "1",
  geheim: store.get("wz-geh", "0") === "1",
  zfrei: store.get("wz-zfrei", "0") === "1",
  name: store.get("wz-name", "Du"),
};

const inGame = (on) => { try { sessionStorage.setItem("wz-imspiel", on ? "1" : "0"); } catch (e) { /* egal */ } };
function showStart() {
  if (Freunde.an) return;   // im Raum gibt es ein eigenes Menü
  clearTimeout(botTimer);
  let saved = null;
  inGame(false);
  try { saved = JSON.parse(store.get("wz-save", "null")); } catch (e) { saved = null; }
  const canResume = saved && saved.G && saved.G.phase !== "gameOver";
  const preview = `<div class="logo-cards">${cardHTML(5)}${cardHTML(55)}${cardHTML(59)}</div>`;
  overlay(i18`${preview}
    <canvas class="logo" id="logo" aria-label="Wizard"></canvas>
    <p class="sub">Das Stich-Vorhersage-Spiel · offizielle Regeln</p>
    <div class="st-lang">${i18.seg()}</div>
    <button class="st-more" id="st-more">⚙ Einstellungen <span>▾</span></button>
    <div class="st-setup">
    <label>Dein Name <input type="text" id="in-name" value="${shownName(startOpts.name).replace(/"/g, "")}" maxlength="14"></label>
    <label>Spieler
      <div class="seg" id="in-n">${[3, 4, 5, 6].map((n) => `<button data-n="${n}" class="${startOpts.n === n ? "on" : ""}">${n}</button>`).join("")}</div>
    </label>
    <label>Gegner
      <div class="seg" id="in-level">${["leicht", "mittel", "schwer", "unmoeglich"].map((l) => `<button data-l="${l}" class="${startOpts.level === l ? "on" : ""}">${LEVEL_NAME[l]}</button>`).join("")}</div>
    </label>
    <details class="st-vars" id="st-vars"><summary>Varianten <span id="v-count"></span></summary>
    <div class="chk-wrap">
      <fieldset class="chk-group">
        <legend>Nur eine davon</legend>
        <label class="chk one"><input type="checkbox" id="in-pm1" ${startOpts.pm1 ? "checked" : ""}><span>Plus/minus Eins<small>Die Ansagen dürfen zusammen nicht die Stichzahl ergeben.</small></span></label>
        <label class="chk one"><input type="checkbox" id="in-verd" ${startOpts.verdeckt ? "checked" : ""}><span>Verdeckter Tipp<small>Alle sagen geheim an, dann wird gleichzeitig aufgedeckt.</small></span></label>
        <label class="chk one"><input type="checkbox" id="in-geh" ${startOpts.geheim ? "checked" : ""}><span>Geheime Vorhersage<small>Die Ansagen bleiben bis zum Rundenende geheim.</small></span></label>
      </fieldset>
      <div class="chk-free">
        <label class="chk"><input type="checkbox" id="in-hell" ${startOpts.hellsehen ? "checked" : ""}><span>Hellsehen<small>Erste Runde: Du siehst nur die Karten der anderen.</small></span></label>
        <label class="chk"><input type="checkbox" id="in-zfrei" ${startOpts.zfrei ? "checked" : ""}><span>Hausregel: Nach Zauberer frei<small>Liegt ein Zauberer im Stich, muss niemand mehr bedienen.</small></span></label>
      </div>
    </div>
    </details>
    </div>
    <div class="st-los">${canResume ? `<button class="bigbtn alt" id="resume">${i18("Weiterspielen")}<small>${saved.G.round}/${saved.G.rounds}</small></button>` : ""}<button class="bigbtn" id="btn-start">Spiel starten</button></div>
    <button class="bigbtn alt fr-auf" id="btn-freunde">${PIX_ZEICHEN["👥"]} ${i18("Mit Freunden")}</button>
    <p class="fan">Inoffizielles Fan-Projekt nach den offiziellen Regeln – nicht verbunden mit AMIGO.</p>`, "start");
  Logo.draw($("#logo"), 6);
  bindTrainLogo($("#logo"));
  Music.setState({ menu: true, training: TRAIN, tension: "ok" });
  // Startmenü ohne Box: die Bedienelemente schweben direkt über dem Hintergrundbild
  document.querySelector(".panel.start").classList.add("sv-b");
  const vCount = () => {
    const n = ["#in-pm1", "#in-verd", "#in-geh", "#in-hell", "#in-zfrei"].filter((id) => $(id).checked).length;
    $("#v-count").textContent = n ? i18`· ${n} aktiv` : "";
  };
  document.querySelectorAll(".chk input").forEach((i) => i.addEventListener("change", () => setTimeout(vCount)));
  vCount();
  // Plus/minus Eins braucht offene Ansagen; Verdeckter Tipp und Geheime Vorhersage schließen sich aus
  // -> von den dreien ist höchstens eine aktiv (wie Radiobuttons, aber auch „keine“ geht)
  const syncVariants = (changed) => {
    if (changed.checked) ["#in-pm1", "#in-verd", "#in-geh"].forEach((id) => { if ($(id) !== changed) $(id).checked = false; });
  };
  ["#in-pm1", "#in-verd", "#in-geh"].forEach((id) => ($(id).onchange = (e) => syncVariants(e.target)));
  fitPanel();
  const sv = $("#st-vars");
  if (sv) sv.addEventListener("toggle", () => setTimeout(fitPanel, 30));
  const upd = () => {};
  document.querySelectorAll("#in-n button").forEach((b) => (b.onclick = () => {
    startOpts.n = +b.dataset.n;
    document.querySelectorAll("#in-n button").forEach((x) => x.classList.toggle("on", x === b));
    upd();
  }));
  document.querySelectorAll("#in-level button").forEach((b) => (b.onclick = () => {
    startOpts.level = b.dataset.l;
    document.querySelectorAll("#in-level button").forEach((x) => x.classList.toggle("on", x === b));
    upd();
  }));
  /** Auswahl übernehmen und merken – für das Spiel allein und als Voreinstellung im Raum */
  const merke = () => {
    startOpts.name = $("#in-name").value.trim().slice(0, 14) || "Du";
    if (/^(du|you|tú|tu)$/i.test(startOpts.name)) startOpts.name = "Du";
    startOpts.pm1 = $("#in-pm1").checked;
    startOpts.hellsehen = $("#in-hell").checked;
    startOpts.verdeckt = $("#in-verd").checked;
    startOpts.geheim = $("#in-geh").checked;
    startOpts.zfrei = $("#in-zfrei").checked;
    store.set("wz-zfrei", startOpts.zfrei ? "1" : "0");
    store.set("wz-verd", startOpts.verdeckt ? "1" : "0"); store.set("wz-geh", startOpts.geheim ? "1" : "0");
    store.set("wz-n", startOpts.n); store.set("wz-level", startOpts.level); store.set("wz-name", startOpts.name);
    store.set("wz-pm1", startOpts.pm1 ? "1" : "0"); store.set("wz-hell", startOpts.hellsehen ? "1" : "0");
  };
  $("#btn-start").onclick = () => {
    merke();
    Portal.open(startGame, () => { closeOverlay(); BG.tint(null, true); });   // Portal öffnet sich, danach startet die Runde
  };
  $("#btn-freunde").onclick = () => {
    merke();
    Freunde.menu();
  };
  const rs = $("#resume");
  if (rs) rs.onclick = () => Portal.open(() => resume(saved), () => { closeOverlay(); BG.tint(null, true); });
  // Sprache mitten in der Partie gewechselt: nach dem Neuladen gleich weiterspielen
  if (rs && LANG_SWITCH) { LANG_SWITCH = false; resume(saved); }
}

/** Start-Panel ohne Scrollen: zur Not verkleinern, bis es ins Fenster passt */
function fitPanel() {
  const p = document.querySelector(".panel.start");
  if (!p) return;
  p.style.transform = "";
  if ((innerWidth < 600 && innerHeight > innerWidth) || innerHeight <= 520) return;   // Handy: volle Größe, notfalls scrollen
  const top = p.getBoundingClientRect().top + (document.querySelector("#overlay").scrollTop || 0);
  const avail = innerHeight - Math.max(0, top) - 10;   // Platz unterhalb des oberen Rands des Menüs
  const h = p.offsetHeight;
  const k = Math.min(1, avail / h);
  p.style.transform = k < 1 ? `scale(${k})` : "";
}
window.addEventListener("resize", fitPanel);

function startGame() {
  Snd.init();
  cfg = { name: startOpts.name, n: startOpts.n, level: startOpts.level, opts: { pm1: startOpts.pm1, hellsehen: startOpts.hellsehen, verdeckt: startOpts.verdeckt, geheim: startOpts.geheim, zfrei: startOpts.zfrei } };
  const names = [cfg.name, ...OPP_NAMES.slice(0, cfg.n - 1)];
  G = W.newGame({ names, opts: cfg.opts });
  inGame(true);
  coach = Coach.fresh(G);
  try { Coach.after(coach, G, { kind: "start" }); } catch (e) { /* ohne KI-Netz */ }
  bubbles = {}; tip = null; showResults.done = false;
  BG.tint(null, true);   // neue Partie: Hintergrund sofort neutral, Trumpffarbe erst nach dem Aufdecken
  closeOverlay();
  dealAnim = true;
  startReveal();
  save();
  render();
  dealSoon();
  dealAnim = false;
  banner(i18("Runde 1"), i18`${nameOf(G.dealer)} ${isMe(G.dealer) ? i18("gibst") : i18("gibt")} – ${G.rounds} Runden insgesamt`, false, 1.8);
  if (G.trumpCard !== null && W.isZ(G.trumpCard)) toast(i18`Zauberer aufgedeckt – ${isMe(G.dealer) ? i18("du bestimmst") : i18`${pName(G.dealer)} bestimmt`} den Trumpf.`);
  schedule();
  const o = cfg.opts, extra = [o.pm1 && i18("Plus/minus Eins"), o.hellsehen && i18("Hellsehen"), o.verdeckt && i18("Verdeckter Tipp"), o.geheim && i18("Geheime Vorhersage"), o.zfrei && i18("Nach Zauberer frei")].filter(Boolean);
  track("Wizard", "Start", `${cfg.n} Spieler`, LV_TRACK[cfg.level] || cfg.level);
  track("Wizard", "Regeln", extra.length ? extra.join(" + ") : "Standard");
}

function resume(saved) {
  G = saved.G;
  inGame(true);
  cfg = saved.cfg;
  try { coach = JSON.parse(store.get("wz-coach", "null")); } catch (e) { coach = null; }
  bubbles = {}; tip = null; showResults.done = G.phase === "gameOver";
  track("Wizard", "Weitergespielt", `Runde ${G.round} von ${G.rounds}`);
  closeOverlay();
  render();
  schedule();
}

// ------------------------------------------------------------------ Menü
function bindMenu() {
  $("#m-lang").innerHTML = i18.seg("m-langseg");
  const menu = $("#menu");
  $("#menu-toggle").onclick = (e) => { e.stopPropagation(); menu.classList.toggle("open"); };
  document.addEventListener("click", (e) => { if (!menu.contains(e.target)) menu.classList.remove("open"); });
  const segs = document.querySelectorAll("#m-speed button");
  const updSpeed = () => segs.forEach((b) => b.classList.toggle("on", +b.dataset.s === speed));
  segs.forEach((b) => (b.onclick = () => { speed = +b.dataset.s; store.set("wz-speed", speed); updSpeed(); }));
  updSpeed();
  const updSound = () => {
    $("#m-sound").textContent = Snd.on ? i18("🔊 Effekte an") : i18("🔇 Effekte aus");
    $("#m-music").textContent = Music.on ? i18("🎵 Musik an") : i18("🎵 Musik aus");
    document.querySelectorAll("#m-mvol button").forEach((b) => b.classList.toggle("on", b.dataset.v === musicVol));
  };
  $("#m-sound").onclick = () => { Snd.on = !Snd.on; store.set("wz-sound", Snd.on ? "1" : "0"); updSound(); };
  $("#m-music").onclick = () => { Music.on = !Music.on; store.set("wz-music", Music.on ? "1" : "0"); if (Music.on) { Sound.init(); Music.start(); } updSound(); };
  document.querySelectorAll("#m-mvol button").forEach((b) => (b.onclick = () => {
    musicVol = b.dataset.v; store.set("wz-mvol", musicVol); Music.vol = MVOL[musicVol];
    if (!Music.on) { Music.on = true; store.set("wz-music", "1"); Sound.init(); Music.start(); }
    updSound();
  }));
  updSound();
  $("#m-block").onclick = () => { menu.classList.remove("open"); showBlock(); };
  $("#block-btn").onclick = () => showBlock();
  $("#m-rules").onclick = () => { menu.classList.remove("open"); showRules(); };
  $("#m-log").onclick = () => { menu.classList.remove("open"); $("#log").classList.add("open"); renderLog(); };
  $("#log-close").onclick = () => $("#log").classList.remove("open");
  $("#m-new").onclick = () => { menu.classList.remove("open");
    const mp = Freunde.an, tu = mp ? Freunde.verlasse : showStart;
    if (!G || G.phase === "gameOver") return tu();
    if (mp) frage(i18("Laufendes Spiel verlassen? Die KI spielt dann für dich weiter."), i18("Spiel verlassen"), i18("Weiterspielen"), tu);
    else frage(i18("Laufendes Spiel abbrechen und neu starten?"), i18("Neues Spiel"), i18("Weiterspielen"), tu); };
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "Escape") {
      if ($("#overlay").classList.contains("show") && !document.querySelector(".panel.start") && !document.querySelector(".panel.rres")) closeOverlay();
      $("#log").classList.remove("open");
      return;
    }
    if (!G || $("#overlay").classList.contains("show")) return;
    if (e.key === "b" || e.key === "B") showBlock();
    if (e.key === "d" || e.key === "D") showDeck();
    if (G.phase === "bid" && G.toAct === 0 && /^[0-9]$/.test(e.key)) {
      const n = +e.key;
      if (W.legalBids(G).includes(n)) humanAct({ type: "bid", n });
    }
  });
}

// Blitzfarbe je Zauberer: Menschen Sturmblau, Elfen Violett, Zwerge Gold, Riesen Sturmblau
const ZAP = ["storm", "magic", "gold", "storm"];

// Zauberer-Karten glimmen: ab und zu steigt ein Funke auf
setInterval(() => {
  if (FAST || document.hidden || !G) return;
  document.querySelectorAll("#hand .wc.z, #trick .wc.z, #trump-card .wc.z").forEach((c) => {
    if (Math.random() < 0.3) FX.ember(c, Math.random() < 0.6 ? "storm" : "magic");
  });
  // Hellsehen: Visionen und die eigene, unbekannte Karte dampfen violett
  document.querySelectorAll(".seen .wc.vision, #hand .hc.mystery .wc").forEach((c) => {
    if (Math.random() < 0.22) FX.ember(c, "magic");
  });
}, 160);

// Effekte für die 13 jedes Volks: Menschen Lichtsäule, Elfen Blätter, Zwerge Schmiedefunken, Riesen Steine
const SUIT_FX = [(e) => FX.beam(e), (e) => FX.leaves(e), (e) => FX.forge(e), (e) => FX.rocks(e)];

/** Effekt-Galerie: jeden Effekt einzeln am Tisch auslösen */
const FX_LIST = [
  ["⚡ Zauberer wird gespielt", 52, (e) => { FX.wizardStrike(e, "storm"); Snd.play("wizard"); }],
  ["👑 Zauberer holt den Stich", 53, (e) => { FX.wizardWin(e); Snd.play("wizard"); }],
  ["🃏 Narr wird gespielt", 56, (e) => { FX.jester(e); Snd.play("jester"); }],
  ["🪙 Ansage getroffen", 6, (e) => { FX.coins(e, 34); Snd.play("good"); }],
  ["💨 Ansage daneben", 6, (e) => { FX.smoke(e, 34); Snd.play("bad"); }],
  ["🌀 Neue Runde (Portal)", -1, (e) => { FX.portal(e); Snd.play("deal"); }],
  ["✨ Menschen-13 (Licht)", 12, (e) => FX.beam(e)],
  ["🍃 Elfen-13 (Blätter)", 25, (e) => FX.leaves(e)],
  ["🔥 Zwergen-13 (Funken)", 38, (e) => FX.forge(e)],
  ["🪨 Riesen-13 (Steine)", 51, (e) => FX.rocks(e)],
  ["🎆 Sieg (Feuerwerk)", null, () => { FX.fireworks(7); Snd.play("fanfare"); }],
  ["⭐ Stich gewonnen", 9, (e) => FX.puff(e, "gold", 34)],
  ["💨 Stich fliegt weg (Windspur)", 30, (e) => {
    const r = $("#plaque").getBoundingClientRect();
    flyOut(e, { left: r.left, top: r.top, width: 36 * stageScale, height: 54 * stageScale }, { dur: 520 });
    FX.windTrail([e], 600, "gold");
  }],
];
/** Testszenen: starten ein neues Spiel genau in einer bestimmten Lage */
function startScene(find) {
  clearTimeout(botTimer);
  const n = cfg ? cfg.n : startOpts.n;
  cfg = cfg || { name: startOpts.name, n, level: startOpts.level, opts: { pm1: startOpts.pm1, hellsehen: startOpts.hellsehen, verdeckt: startOpts.verdeckt, geheim: startOpts.geheim, zfrei: startOpts.zfrei } };
  const names = [cfg.name, ...OPP_NAMES.slice(0, n - 1)];
  let g = null;
  for (let i = 0; i < 20000 && !g; i++) g = find(names, cfg.opts);
  if (!g) { toast(i18("Szene ließ sich nicht erzeugen – nochmal versuchen.")); return; }
  G = g;
  coach = null;   // Test-Szene: kein Rückblick
  bubbles = {}; showResults.done = false;
  closeOverlay();
  startReveal();
  save();
  render();
  dealSoon();
  schedule();
}
/** Spiel bis Runde r vorspulen (ohne zu spielen) */
function atRound(names, opts, r, firstDealer) {
  const g = W.newGame({ names, opts, firstDealer });
  while (g.round < r) { g.phase = "roundDone"; W.act(g, { type: "next" }); }
  return g;
}
const SCENES = [
  ["🧙 Du bist Geber, Zauberer aufgedeckt", () => startScene((names, opts) => {
    const n = names.length, r = 3;
    const g = atRound(names, opts, r, (n - (r - 1) % n) % n);   // so gewählt, dass du in Runde 3 gibst
    return g.phase === "trump" && g.dealer === 0 ? g : null;
  })],
  ["🃏 Narr aufgedeckt (kein Trumpf)", () => startScene((names, opts) => {
    const g = atRound(names, opts, 4, Math.floor(Math.random() * names.length));
    return g.trumpCard !== null && W.isN(g.trumpCard) ? g : null;
  })],
  ["🔮 Hellsehen (Runde 1)", () => startScene((names, opts) => W.newGame({ names, opts: { ...opts, hellsehen: true } }))],
  ["🏁 Letzte Runde", () => startScene((names, opts) => atRound(names, opts, 60 / names.length, Math.floor(Math.random() * names.length)))],
];

function fxGallery() {
  const g = $("#fxgal");
  if (g.classList.contains("show")) { g.classList.remove("show"); return; }
  g.innerHTML = `<div class="fxh"><b>✨ Effekte</b><button class="round small" id="fxg-close">✕</button></div>
    <div class="fxl">${FX_LIST.map((f, i) => `<button class="btn small" data-fx="${i}">${f[0]}</button>`).join("")}</div>
    <div class="fxh sub"><b>🛠 Szenen zum Testen</b></div>
    <div class="fxl">${SCENES.map((sc, i) => `<button class="btn small dev" data-scene="${i}">${sc[0]}</button>`).join("")}</div>`;
  g.classList.add("show");
  $("#fxg-close").onclick = () => { g.classList.remove("show"); if (G) renderTrick(); else $("#trick").innerHTML = ""; };
  g.querySelectorAll("[data-scene]").forEach((b) => (b.onclick = () => { g.classList.remove("show"); SCENES[+b.dataset.scene][1](); }));
  g.querySelectorAll("[data-fx]").forEach((b) => (b.onclick = () => {
    const [, c, run] = FX_LIST[+b.dataset.fx];
    $("#trick").querySelectorAll(".fxdemo").forEach((x) => x.remove());
    if (c === null) return run();
    const t = L.trick;
    const d = el("div", "tc fxdemo", cardHTML(c));
    d.style.cssText = `left:${t.x}px;top:${t.y}px;--rot:-3deg;z-index:30`;
    $("#trick").appendChild(d);
    d.querySelector(".wc").animate([{ transform: "translateY(-200px) scale(1.3)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 280, easing: "cubic-bezier(.3,.7,.2,1)" });
    setTimeout(() => run(d.querySelector(".wc")), 260);
  }));
}

bindMenu();
// trainierte KI laden (falls exportiert), dann Startmenü neu zeichnen (Stufe „Schwer“)
NN.load().then(() => { if (NN.ready && !G && document.querySelector(".panel.start")) showStart(); });
NN.loadTeam().then(() => { if (NN.teamReady && !G && document.querySelector(".panel.start")) showStart(); });
FX.init($("#stage"));
StartBG.init();
BG.init($("#stage"));

// Pixel-Art und Röhren-Effekt
let pixSize = store.get("wz-pix3", "fein");
const updPix = () => document.querySelectorAll("#m-pix button").forEach((b) => b.classList.toggle("on", b.dataset.p === pixSize));
document.querySelectorAll("#m-pix button").forEach((b) => (b.onclick = () => {
  pixSize = b.dataset.p; store.set("wz-pix3", pixSize); updPix();
  PixelArt.build(pixSize).then(() => (G ? render() : showStart()));
}));
updPix();
PixelArt.build(pixSize).then(() => { if (G) render(); else if (document.querySelector(".panel.start")) showStart(); });
let crtOn = store.get("wz-crt", "1") === "1";
const updCrt = () => { document.body.classList.toggle("no-crt", !crtOn); $("#m-crt").textContent = crtOn ? i18("📺 Röhren-Effekt an") : i18("📺 Röhren-Effekt aus"); };
$("#m-crt").onclick = () => { crtOn = !crtOn; store.set("wz-crt", crtOn ? "1" : "0"); updCrt(); };
updCrt();


fit();
if (!Freunde.init(mpAdapter)) showStart();
// Sobald bekannt ist, welche Kartenbilder es gibt, neu zeichnen
Cards.ready.then(() => { if (G) render(); else if (document.querySelector(".panel.start")) showStart(); });

