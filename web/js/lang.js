/* Sprachen (Deutsch, Englisch, Spanisch). Die Spieltexte stehen auf Deutsch im Code; übersetzt wird erst bei der Anzeige.
 * i18`Text ${x}` / i18("Text")  – schlägt in der Tabelle unten nach (Zeilen: deutsch ¦ englisch ¦ spanisch).
 *   {0} = eingesetzter Wert · {1|trick|tricks} = Einzahl/Mehrzahl nach deutscher Endung · {0#trick|tricks} = nach Zahl
 * Nach „@muster“ stehen Satzmuster für Texte, die das Spiel fertig auf Deutsch speichert (Verlauf, Rückblick). */
(function (root) {
  "use strict";
  const LANGS = ["de", "en", "es"], KEY = "sprache";
  const read = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const write = (v) => { try { localStorage.setItem(KEY, v); } catch (e) { /* egal */ } };
  function detect() {
    const saved = read();
    if (LANGS.includes(saved)) return saved;
    const wish = new URLSearchParams(root.location ? root.location.search : "").get("start");   // kommt vom Geschenk
    if (LANGS.includes(wish)) { write(wish); return wish; }
    const nav = root.navigator ? (root.navigator.languages || [root.navigator.language || "de"]) : ["de"];
    for (const l of nav) { const s = String(l).slice(0, 2).toLowerCase(); if (LANGS.includes(s)) return s; }
    return root.navigator ? "en" : "de";
  }
  let lang = root.I18_LANG || detect(), col = LANGS.indexOf(lang);
  const DICT = new Map(), PATTERNS = [], miss = new Set();
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const PH = /\{(\d+)(?:([|#])([^|}]*)\|([^}]*))?\}/g;
  const hasText = (s) => /[A-Za-zÄÖÜäöüß]{2}/.test(s.replace(PH, "").replace(/<[^>]*>/g, "").replace(/&\w+;/g, ""));

  function load(table) {
    let pat = false;
    for (const line of table.split("\n")) {
      if (!line.trim()) continue;
      if (line.startsWith("@")) { pat = line.startsWith("@muster"); continue; }
      const p = line.split("¦").map((x) => x.trim());
      if (p.length !== 3) throw new Error("Sprachtabelle: " + line);
      if (!pat) DICT.set(p[0], p);
      else {
        const re = p[0].split(/\{\d+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.*?)");
        PATTERNS.push([new RegExp("^" + re + "$"), p]);
      }
    }
  }
  const fill = (tpl, vals) => tpl.replace(PH, (_, i, op, a, b) => {
    const v = vals[+i];
    if (!op) return v;
    if (op === "#") return +String(v).replace(/<[^>]*>/g, "") === 1 ? a : b;
    return v === "" || String(v).startsWith(" ") ? a : b;
  });

  /** Ein Textstück übersetzen; Platzhalter werden je Stück ab 0 gezählt. */
  function piece(s) {
    const core = norm(s);
    if (!hasText(core)) return s;
    const ids = [];
    const key = core.replace(/\{(\d+)\}/g, (_, i) => { ids.push(i); return `{${ids.length - 1}}`; });
    const hit = DICT.get(key);
    if (hit) {
      const out = hit[col].replace(PH, (_, i, op, a, b) => (op ? `{${ids[+i]}${op}${a}|${b}}` : `{${ids[+i]}}`));
      return (/^\s/.test(s) ? " " : "") + out + (/\s$/.test(s) ? " " : "");
    }
    if (/<\/?b>|<br>/.test(s)) return s.split(/(<\/?b>|<br>)/).map((x) => (x[0] === "<" ? x : piece(x))).join("");
    miss.add(key);
    return s;
  }
  const splitTags = (s) => s.split(/(<(?!\/?b>|br>)[^>]*>)/);
  function html(s) {
    if (DICT.has(norm(s))) return piece(s);
    return splitTags(s).map((x) => (/^<(?!\/?b>|br>)[^>]*>$/.test(x)
      ? x.replace(/(title|aria-label|placeholder)=(["'])(.*?)\2/g, (_, a, q, v) => `${a}=${q}${piece(v)}${q}`) : piece(x))).join("");
  }
  const cache = new WeakMap(), strCache = new Map();
  function pattern(s) {
    for (const [re, p] of PATTERNS) {
      const m = re.exec(s);
      if (m) return fill(p[col], m.slice(1).map((x) => (DICT.has(x) ? DICT.get(x)[col] : x.includes(", ") ? x.split(", ").map(sub).join(", ") : sub(x))));
    }
    return null;
  }
  const sub = (x) => (DICT.has(x) ? DICT.get(x)[col] : pattern(x) ?? x);
  function i18(s, ...vals) {
    if (s && s.raw) {
      if (lang === "de") return s.reduce((a, x, i) => a + vals[i - 1] + x);
      let tpl = cache.get(s);
      if (tpl === undefined) { tpl = html(s.map((x, i) => (i ? `{${i - 1}}` : "") + x).join("")); cache.set(s, tpl); }
      return fill(tpl, vals);
    }
    if (typeof s !== "string" || lang === "de" || !s) return s;
    if (s.includes("\n") && !s.includes("<")) return s.split("\n").map((x) => i18(x)).join(" ");   // mehrere Meldungen in einer Zeile
    let out = strCache.get(s);
    if (out === undefined) {
      out = DICT.has(norm(s)) || s.includes("<") ? html(s) : pattern(s) ?? piece(s);
      if (strCache.size > 4000) strCache.clear();
      strCache.set(s, out);
    }
    return out;
  }
  /** Kopie von Spieldaten mit übersetzten Texten (technische Felder bleiben). */
  const SKIP = new Set(["key", "kind", "how", "type", "cat", "phase", "stage", "level", "last", "legal", "bot"]);
  i18.deep = (o) => {
    if (lang === "de") return o;
    if (typeof o === "string") return i18(o);
    if (!o || typeof o !== "object" || ArrayBuffer.isView(o)) return o;
    if (Array.isArray(o)) return o.map(i18.deep);
    const r = {};
    for (const k in o) r[k] = SKIP.has(k) ? o[k] : i18.deep(o[k]);
    return r;
  };
  i18.pick = (...x) => x[col];
  i18.load = load; i18.html = html; i18.miss = miss; i18.dict = DICT; i18.splitTags = splitTags; i18.norm = norm; i18.hasText = hasText;
  Object.defineProperty(i18, "lang", { get: () => lang });
  i18.use = (l) => { lang = l; col = LANGS.indexOf(l); strCache.clear(); };   // nur für Tests
  /** Sprache wechseln: Seite lädt neu, die laufende Partie geht danach weiter. */
  i18.set = (l) => {
    if (l === lang) return;
    write(l);
    try { sessionStorage.setItem("sprachwechsel", "1"); } catch (e) { /* egal */ }
    root.location.reload();
  };
  i18.names = [["en", "English"], ["de", "Deutsch"], ["es", "Español"]];
  i18.seg = (id = "") => `<div class="seg langseg" ${id ? `id="${id}"` : ""}>${i18.names.map(([k, n]) => `<button type="button" data-lang="${k}" lang="${k}" class="${k === lang ? "on" : ""}">${n}</button>`).join("")}</div>`;
  /** Festen HTML-Text der Seite übersetzen */
  i18.page = (node) => {
    if (lang === "de") return;
    const w = document.createTreeWalker(node, 4), todo = [];
    while (w.nextNode()) if (!/SCRIPT|STYLE/.test(w.currentNode.parentNode.nodeName) && !w.currentNode.parentNode.closest('[translate=no]') && hasText(w.currentNode.data)) todo.push(w.currentNode);
    todo.forEach((n) => { n.data = i18(n.data); });
    node.querySelectorAll("[title]").forEach((e) => { e.title = i18(e.title); });
  };
  if (root.document) {
    document.documentElement.lang = lang;
    document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-lang]"); if (b) { e.preventDefault(); i18.set(b.dataset.lang); } });
  }
  root.i18 = i18;
  if (typeof module !== "undefined" && module.exports) module.exports = i18;
})(typeof window !== "undefined" ? window : globalThis);

/* Tabelle: deutsch ¦ englisch ¦ spanisch */
i18.load(String.raw`
Du ¦ You ¦ Tú
Kartendeck ansehen (D) ¦ View the deck (D) ¦ Ver la baraja (D)
Block der Wahrheit (B) ¦ Book of Truth (B) ¦ Libro de la Verdad (B)
📜 Block ¦ 📜 Scores ¦ 📜 Puntos
Einstellungen ¦ Settings ¦ Ajustes
Tempo der Gegner ¦ Opponent speed ¦ Ritmo de los rivales
🐢 Langsam ¦ 🐢 Slow ¦ 🐢 Lento
🐇 Normal ¦ 🐇 Normal ¦ 🐇 Normal
⚡ Schnell ¦ ⚡ Fast ¦ ⚡ Rápido
Pixelgröße der Bilder ¦ Picture pixel size ¦ Tamaño de píxel
Fein ¦ Fine ¦ Fino
Mittel ¦ Medium ¦ Medio
Grob ¦ Coarse ¦ Grueso
📺 Röhren-Effekt an ¦ 📺 CRT effect on ¦ 📺 Efecto retro: sí
📺 Röhren-Effekt aus ¦ 📺 CRT effect off ¦ 📺 Efecto retro: no
📜 Block der Wahrheit ¦ 📜 Book of Truth ¦ 📜 Libro de la Verdad
🕮 Spielverlauf ¦ 🕮 Game log ¦ 🕮 Historial
📖 Regeln ¦ 📖 Rules ¦ 📖 Reglas
🔊 Effekte an ¦ 🔊 Sounds on ¦ 🔊 Efectos: sí
🔇 Effekte aus ¦ 🔇 Sounds off ¦ 🔇 Efectos: no
🎵 Musik an ¦ 🎵 Music on ¦ 🎵 Música: sí
🎵 Musik aus ¦ 🎵 Music off ¦ 🎵 Música: no
Leise ¦ Quiet ¦ Baja
Laut ¦ Loud ¦ Alta
🔄 Neues Spiel ¦ 🔄 New game ¦ 🔄 Nueva partida
Spielverlauf ¦ Game log ¦ Historial
Schließen (Esc) ¦ Close (Esc) ¦ Cerrar (Esc)
Leicht ¦ Easy ¦ Fácil
Schwer ¦ Hard ¦ Difícil
Unmöglich ¦ Impossible ¦ Imposible
überlegt ¦ thinking ¦ pensando
noch keine Ansage ¦ no bid yet ¦ sin apuesta
· {0} Stich{1} ¦ · {0} {1|trick|tricks} ¦ · {0} {1|baza|bazas}
Ansage <b>?</b>{0} ¦ Bid <b>?</b>{0} ¦ Apuesta <b>?</b>{0}
Ansage <b>{0}</b> ¦ Bid <b>{0}</b> ¦ Apuesta <b>{0}</b>
Ansage <b>?</b> ¦ Bid <b>?</b> ¦ Apuesta <b>?</b>
Ansage ¦ Bid ¦ Apuesta
{0} zu viel ¦ {0} too many ¦ {0} de más
keinen ¦ none ¦ ninguna
Geber: hat ausgeteilt ¦ Dealer: dealt the cards ¦ Ha repartido las cartas
GEBER ¦ DEALER ¦ REPARTE
spielt aus ¦ leads ¦ sale
beginnt ¦ starts ¦ empieza
Punkte ¦ Points ¦ Puntos
Trumpf wird aufgedeckt ¦ Revealing trump ¦ Se revela el triunfo
Letzte Runde: {0} ¦ Last round: {0} ¦ Última ronda: {0}
Narr: {0} ¦ Jester: {0} ¦ Bufón: {0}
Zauberer! {0} {1} ¦ Wizard! {0} {1} ¦ ¡Mago! {0} {1}
wählst ¦ choose ¦ eliges
wählt ¦ chooses ¦ elige
Gewählt: {0} ¦ Chosen: {0} ¦ Elegido: {0}
Trumpf: {0} ¦ Trump: {0} ¦ Triunfo: {0}
{0} Karten nicht verteilt ¦ {0} cards not dealt ¦ {0} cartas sin repartir
{0} übrig ¦ {0} left ¦ quedan {0}
genau ¦ even ¦ justo
Abrechnung ¦ Results ¦ Resultado
Ergebnis ¦ Result ¦ Resultado
↺ Letzter Stich ¦ ↺ Last trick ¦ ↺ Última baza
wird gewählt ¦ choosing… ¦ eligiendo…
Runde ¦ Round ¦ Ronda
Trumpf ¦ Trump ¦ Triunfo
Angesagt ¦ Bid ¦ Apostado
Stich ¦ Trick ¦ Baza
Deck ¦ Deck ¦ Baraja
<b>{0}</b> gespielt ¦ <b>{0}</b> played ¦ <b>{0}</b> jugadas
gespielt ¦ played ¦ jugada
Bei <b>Unmöglich</b> gibt es keine Kartenübersicht. Hier siehst du nur, welche Karten es im Spiel gibt – nicht, welche schon gespielt wurden. ¦ On <b>Impossible</b> there is no card tracking. You only see which cards exist in the game – not which ones have been played. ¦ En <b>Imposible</b> no hay recuento de cartas. Aquí solo ves qué cartas existen en el juego, no cuáles se han jugado ya.
Trumpfkarte ¦ Trump card ¦ Carta de triunfo
Runde {0}: <b>{1}</b> von 60 Karten gespielt · ausgegraut = schon gespielt ¦ Round {0}: <b>{1}</b> of 60 cards played · greyed out = already played ¦ Ronda {0}: <b>{1}</b> de 60 cartas jugadas · en gris = ya jugadas
deine Hand ¦ your hand ¦ tu mano
im Stich ¦ in the trick ¦ en la baza
Kartendeck ¦ Card deck ¦ Baraja
Schließen ¦ Close ¦ Cerrar
Mit dem Finger drehen · tippen zum Schließen ¦ Drag to tilt · tap to close ¦ Arrastra para girar · toca para cerrar
Maus bewegen zum Drehen · klicken zum Schließen ¦ Move the mouse to tilt · click to close ¦ Mueve el ratón para girar · clic para cerrar
{0} Stich{1} mehr angesagt als es gibt – es wird gekämpft! ¦ {0} {1|trick|tricks} more bid than there are – it's going to be a fight! ¦ {0} {1|baza|bazas} de más en las apuestas: ¡habrá pelea!
{0} Stich{1} weniger angesagt – jemand bekommt mehr als gewollt ¦ {0} {1|trick|tricks} not bid – someone will get more than they want ¦ {0} {1|baza|bazas} sin apostar: alguien se llevará más de lo que quiere
Genau aufgeteilt – jeder Stich ist verplant ¦ Exactly even – every trick is spoken for ¦ Reparto exacto: todas las bazas tienen dueño
🧙 Zauberer aufgedeckt – du bestimmst den Trumpf ¦ 🧙 Wizard revealed – you choose the trump suit ¦ 🧙 Ha salido un Mago: tú eliges el triunfo
Schau dir ruhig vorher deine Karten an. ¦ Take a look at your cards first. ¦ Mira antes tus cartas con calma.
noch <b>{0}</b> Stich{1} frei ¦ <b>{0}</b> {1|trick|tricks} still open ¦ {1|queda|quedan} <b>{0}</b> {1|baza|bazas}
genau aufgeteilt ¦ exactly even ¦ reparto exacto
<b>{0}</b> zu viel angesagt ¦ <b>{0}</b> over ¦ <b>{0}</b> de más
disabled title='Plus/minus Eins' ¦ disabled title='Plus/minus one' ¦ disabled title='Más/menos uno'
Wie viele Stiche machst du? ¦ How many tricks will you take? ¦ ¿Cuántas bazas harás?
Ansagen aufgedeckt! ¦ Bids revealed! ¦ ¡Apuestas a la vista!
Verdeckter Tipp · alle sagen geheim an ¦ Hidden bid · everyone bids in secret ¦ Apuesta oculta · todos apuestan en secreto
Geheime Vorhersage · aufgedeckt wird erst am Rundenende ¦ Secret prediction · revealed at the end of the round ¦ Predicción secreta · se revela al final de la ronda
Ansagen ¦ Bids ¦ Apuestas
erst am Rundenende ¦ at the end of the round ¦ al final de la ronda
erst, wenn alle angesagt haben ¦ once everyone has bid ¦ cuando todos hayan apostado
Die Ansagen der anderen siehst du {0}. ¦ You'll see the other bids {0}. ¦ Verás las apuestas de los demás {0}.
{0} ist gesperrt (Plus/minus Eins) ¦ {0} is blocked (Plus/minus one) ¦ {0} está bloqueado (Más/menos uno)
Angesagt <b>{0}</b> von {1} – {2}{3} ¦ Bid <b>{0}</b> of {1} – {2}{3} ¦ Apostado <b>{0}</b> de {1} – {2}{3}
{0} · {1} Stich{2} zu vergeben ¦ {0} · {1} {2|trick|tricks} to win ¦ {0} · {1} {2|baza|bazas} en juego
Du spielst aus ¦ You lead ¦ Sales tú
{0} spielt aus ¦ {0} leads ¦ Sale {0}
du bist dran ¦ your turn ¦ te toca
Letzter Stich ¦ Last trick ¦ Última baza
Alle Karten in einer Reihe ¦ All cards in one row ¦ Todas las cartas en una fila
Sortieren ¦ Sort ¦ Ordenar
Rang ¦ Rank ¦ Valor
Farbe ¦ Suit ¦ Color
Keine Karten mehr auf der Hand ¦ No cards left in your hand ¦ No te quedan cartas
Du musst {0} bedienen (oder Zauberer/Narr spielen). ¦ You must follow {0} (or play a Wizard/Jester). ¦ Debes seguir con {0} (o jugar Mago/Bufón).
SPIELEN ¦ PLAY ¦ JUGAR
BEDIENEN! ¦ FOLLOW SUIT! ¦ ¡SIGUE EL COLOR!
VORMERKEN ¦ QUEUE ¦ RESERVAR
Vorgemerkt: {0} – wird gespielt, sobald du dran bist. ¦ Queued: {0} – will be played on your turn. ¦ Reservada: {0}. Se jugará en tu turno.
Trumpf wählen ¦ Choose trump ¦ Elige el triunfo
Wähle in der Tischmitte die Trumpffarbe. ¦ Pick the trump suit in the middle of the table. ¦ Elige el color de triunfo en el centro de la mesa.
{0} wählt die Trumpffarbe ¦ {0} is choosing the trump suit ¦ {0} elige el color de triunfo
Hellsehen: Du siehst nur die Karten der anderen! ¦ Clairvoyance: you only see the others' cards! ¦ Clarividencia: ¡solo ves las cartas de los demás!
Deine Ansage ¦ Your bid ¦ Tu apuesta
Wähle in der Tischmitte, wie viele Stiche du machst.<br>Tasten 0–9 gehen auch. ¦ In the middle of the table, pick how many tricks you'll take.<br>Keys 0–9 work too. ¦ Elige en el centro de la mesa cuántas bazas harás.<br>También con las teclas 0–9.
{0} überlegt die Ansage ¦ {0} is thinking about a bid ¦ {0} piensa su apuesta
Du spielst aus – freie Wahl. ¦ You lead – play anything. ¦ Sales tú: elige libremente.
Ein Zauberer liegt vorn – du darfst jede Karte spielen. ¦ A Wizard was led – you may play any card. ¦ Ha salido un Mago: puedes jugar cualquier carta.
Ein Zauberer liegt im Stich – Hausregel: du darfst jede Karte spielen. ¦ There's a Wizard in the trick – house rule: you may play any card. ¦ Hay un Mago en la baza. Regla de la casa: puedes jugar cualquier carta.
Bisher nur Narren – die nächste Farbkarte bestimmt die Farbe. ¦ Only Jesters so far – the next suit card sets the suit. ¦ De momento solo Bufones: la próxima carta de color decide el color.
Bedienen: {0} – Zauberer und Narr gehen immer ¦ Follow suit: {0} – Wizards and Jesters are always allowed ¦ Sigue el color: {0} – Mago y Bufón siempre valen
Du brauchst noch <b>{0}</b> Stich{1}. ¦ You still need <b>{0}</b> {1|trick|tricks}. ¦ Te {1|falta|faltan} <b>{0}</b> {1|baza|bazas}.
Ziel erreicht – keinen Stich mehr! ¦ Target reached – no more tricks! ¦ Objetivo cumplido: ¡ni una baza más!
{0} Stich{1} zu viel. ¦ {0} {1|trick|tricks} too many. ¦ {0} {1|baza|bazas} de más.
Du bist dran – spiel eine Karte ¦ Your turn – play a card ¦ Te toca: juega una carta
{0} spielt ¦ {0} is playing ¦ Juega {0}
Du gewinnst ¦ You win ¦ Ganas
{0} gewinnt ¦ {0} wins ¦ Gana {0}
<b>{0}</b> den Stich. ¦ <b>{0}</b> the trick. ¦ <b>{0}</b> la baza.
Runde {0} ist vorbei ¦ Round {0} is over ¦ Fin de la ronda {0}
Abrechnung ansehen ¦ View results ¦ Ver resultado
Spiel vorbei ¦ Game over ¦ Fin de la partida
Neues Spiel ¦ New game ¦ Nueva partida
💡 Was würde die KI tun? ¦ 💡 What would the AI do? ¦ 💡 ¿Qué haría la IA?
💡 Die KI würde <b>{0}</b> ansagen (erwartet {1}). ¦ 💡 The AI would bid <b>{0}</b> (expected {1}). ¦ 💡 La IA apostaría <b>{0}</b> (previsto: {1}).
💡 Die KI würde <b>{0}</b> spielen (erwartet {1}). ¦ 💡 The AI would play <b>{0}</b> (expected {1}). ¦ 💡 La IA jugaría <b>{0}</b> (previsto: {1}).
{0}{1} Punkte ¦ {0}{1} points ¦ {0}{1} puntos
🎓 KI-Vergleich ¦ 🎓 AI comparison ¦ 🎓 Comparación con la IA
KI rechnet ¦ AI is calculating ¦ La IA calcula
Meine nehmen ({0}) ¦ Keep mine ({0}) ¦ La mía ({0})
Meine spielen ¦ Play mine ¦ Jugar la mía
KI-Ansage nehmen ({0}) ¦ Take the AI bid ({0}) ¦ La de la IA ({0})
KI-Karte spielen ¦ Play the AI card ¦ Jugar la de la IA
Weiter ¦ Continue ¦ Continuar
Karten-Rechnung ¦ Card math ¦ Cálculo por carta
Faustregel: so viel ist jede Karte wert ¦ Rule of thumb: how much each card is worth ¦ Regla general: cuánto vale cada carta
Summe ¦ Total ¦ Total
≈ {0} Stiche ¦ ≈ {0} tricks ¦ ≈ {0} bazas
Simulation ¦ Simulation ¦ Simulación
{0}× die Runde zu Ende gespielt, Ø Punkte je Ansage ¦ round played out {0}×, average points per bid ¦ ronda jugada {0}×, media de puntos por apuesta
Trainierte KI (Schwer) ¦ Trained AI (Hard) ¦ IA entrenada (Difícil)
wie sicher sie sich ist ¦ how sure it is ¦ su grado de seguridad
✓ gleich ¦ ✓ same ¦ ✓ igual
🎓 Ansage – KI-Vergleich ¦ 🎓 Bid – AI comparison ¦ 🎓 Apuesta: comparación
Andere Zahl wählen ¦ Pick another number ¦ Elegir otro número
Du <b>{0}</b> ¦ You <b>{0}</b> ¦ Tú <b>{0}</b>
KI <b>{0}</b> ¦ AI <b>{0}</b> ¦ IA <b>{0}</b>
KI ¦ AI ¦ IA
Laut Simulation kostet deine Wahl etwa <b>{0} Punkte</b> in dieser Runde. ¦ According to the simulation your choice costs about <b>{0} points</b> this round. ¦ Según la simulación, tu elección cuesta unos <b>{0} puntos</b> en esta ronda.
Laut Simulation fast gleich gut. ¦ Almost equally good according to the simulation. ¦ Según la simulación, casi igual de buena.
Du brauchst noch {0} ¦ You still need {0} ¦ Te faltan {0}
Du brauchst keinen mehr ¦ You need no more ¦ No necesitas más
Im Stich ¦ In the trick ¦ En la baza
✓ gleiche Karte ¦ ✓ same card ¦ ✓ misma carta
<b>Du:</b> {0} ¦ <b>You:</b> {0} ¦ <b>Tú:</b> {0}
<b>KI:</b> {0} ¦ <b>AI:</b> {0} ¦ <b>IA:</b> {0}
🎓 Karte – KI-Vergleich ¦ 🎓 Card – AI comparison ¦ 🎓 Carta: comparación
Andere Karte wählen ¦ Pick another card ¦ Elegir otra carta
Ø Punkte dieser Runde je Karte ¦ average points this round per card ¦ media de puntos por carta en esta ronda
Ansage {0} statt {1} ¦ Bid {0} instead of {1} ¦ Apuesta {0} en vez de {1}
{0} statt {1} ¦ {0} instead of {1} ¦ {0} en vez de {1}
Runde {0}: {1} <b>−{2}</b> ¦ Round {0}: {1} <b>−{2}</b> ¦ Ronda {0}: {1} <b>−{2}</b>
Teuerste Abweichungen ¦ Most costly differences ¦ Diferencias más caras
🎓 Training ¦ 🎓 Training ¦ 🎓 Entrenamiento
Ansagen wie die KI ¦ Bids like the AI ¦ Apuestas como la IA
Karten wie die KI ¦ Cards like the AI ¦ Cartas como la IA
zur KI gewechselt ¦ switched to the AI ¦ cambios a la IA
Punkte durch Abweichungen verloren ¦ points lost by differing ¦ puntos perdidos por diferencias
🎓 Trainingsmodus an – die KI erklärt dir jeden Zug ¦ 🎓 Training mode on – the AI explains every move ¦ 🎓 Modo entrenamiento: la IA te explica cada jugada
Trainingsmodus aus ¦ Training mode off ¦ Modo entrenamiento desactivado
⏭ Die KI spielt die Partie für dich zu Ende … ¦ ⏭ The AI is finishing the game for you … ¦ ⏭ La IA termina la partida por ti …
Du wählst ¦ You choose ¦ Eliges
{0} wählt ¦ {0} chooses ¦ {0} elige
{0} Trumpf: {1} ¦ {0} trump: {1} ¦ {0} triunfo: {1}
du bestimmst ¦ you choose ¦ tú eliges
{0} bestimmt ¦ {0} chooses ¦ {0} elige
Zauberer aufgedeckt – {0} den Trumpf. ¦ Wizard revealed – {0} the trump suit. ¦ Ha salido un Mago: {0} el triunfo.
Narr aufgedeckt – diese Runde gibt es keinen Trumpf. ¦ Jester revealed – no trump this round. ¦ Ha salido un Bufón: esta ronda no hay triunfo.
Vorgemerkte Karte geht nicht – du musst {0} bedienen. ¦ Queued card not allowed – you must follow {0}. ¦ La carta reservada no vale: debes seguir con {0}.
anders ¦ another suit ¦ otro color
🎯 Du hast deine Vorhersage genau getroffen! ¦ 🎯 You hit your prediction exactly! ¦ 🎯 ¡Has acertado tu predicción!
Knapp daneben: {0} angesagt, {1} gemacht. ¦ Not quite: bid {0}, took {1}. ¦ Casi: apostaste {0}, hiciste {1}.
Zum Endergebnis ¦ Final result ¦ Resultado final
Weiter zu Runde {0} ¦ On to round {0} ¦ A la ronda {0}
Runde {0} von {1} ¦ Round {0} of {1} ¦ Ronda {0} de {1}
Spieler ¦ Players ¦ Jugadores
Stiche ¦ Tricks ¦ Bazas
Gesamt ¦ Total ¦ Total
Ansage {0} ¦ Bid {0} ¦ Apuesta {0}
{0} Stiche ¦ {0} {0#trick|tricks} ¦ {0} bazas
Die Grafik erscheint nach der ersten Runde. ¦ The chart appears after the first round. ¦ El gráfico aparece tras la primera ronda.
{0}: <b>{1}</b> · {2}/{3} getroffen ¦ {0}: <b>{1}</b> · {2}/{3} hit ¦ {0}: <b>{1}</b> · {2}/{3} aciertos
▦ Tabelle ¦ ▦ Table ¦ ▦ Tabla
📈 Verlauf ¦ 📈 Chart ¦ 📈 Gráfico
Du hast ¦ You ¦ La has ganado tú
{0} hat ¦ {0} ¦ La ha ganado {0}
{0} ihn gewonnen. ¦ {0} won it. ¦ {0}.
Plus/minus Eins ¦ Plus/minus one ¦ Más/menos uno
Hellsehen ¦ Clairvoyance ¦ Clarividencia
Verdeckter Tipp ¦ Hidden bid ¦ Apuesta oculta
Geheime Vorhersage ¦ Secret prediction ¦ Predicción secreta
Nach Zauberer frei ¦ Free after Wizard ¦ Libre tras un Mago
Standard (offizielle Regeln) ¦ Standard (official rules) ¦ Estándar (reglas oficiales)
KI-Stufe ¦ AI level ¦ Nivel de la IA
Regeln ¦ Rules ¦ Reglas
· {0} von {1} Vorhersagen getroffen ¦ · {0} of {1} predictions hit ¦ · {0} de {1} predicciones acertadas
Geteilter Sieg! ¦ Shared victory! ¦ ¡Victoria compartida!
Du gewinnst! ¦ You win! ¦ ¡Has ganado!
🔮 Deine Partie im Rückblick ¦ 🔮 Review your game ¦ 🔮 Repasa tu partida
kein Trumpf ¦ no trump ¦ sin triunfo
Siegchance im Spielverlauf ¦ Win chance over the game ¦ Probabilidad de ganar durante la partida
Nachspielen ¦ Replay ¦ Repetir
Runde {0} · Stich {1} ¦ Round {0} · trick {1} ¦ Ronda {0} · baza {1}
Runde {0} · Ansage ¦ Round {0} · bid ¦ Ronda {0} · apuesta
🤖 KI ¦ 🤖 AI ¦ 🤖 IA
deine Chance ¦ your chance ¦ tu opción
Keine großen Ausschläge – deine Chancen haben sich eher gleichmäßig entwickelt. ¦ No big swings – your chances developed quite evenly. ¦ Sin grandes vaivenes: tus opciones evolucionaron de forma bastante regular.
eher zu vorsichtig ¦ a bit too cautious ¦ algo prudente
eher zu gierig ¦ a bit too greedy ¦ algo ambicioso
genau richtig ¦ just right ¦ en su punto
Volltreffer ¦ Bullseye ¦ Pleno
Daneben ¦ Missed ¦ Fallo
Runde {0} ¦ Round {0} ¦ Ronda {0}
{0} angesagt, {1} gemacht ¦ bid {0}, took {1} ¦ apostaste {0}, hiciste {1}
Hier hätte die KI nirgends deutlich anders entschieden. ¦ The AI would not have decided clearly differently anywhere. ¦ La IA no habría decidido de forma claramente distinta en ningún momento.
gemacht: <b>{0}</b> ¦ taken: <b>{0}</b> ¦ hechas: <b>{0}</b>
Du <b>{0}</b> · KI <b>{1}</b> ¦ You <b>{0}</b> · AI <b>{1}</b> ¦ Tú <b>{0}</b> · IA <b>{1}</b>
Trumpf {0} · {1}{2} ¦ Trump {0} · {1}{2} ¦ Triunfo {0} · {1}{2}
Ansage der KI ¦ AI bid ¦ apuesta de la IA
deine Ansage ¦ your bid ¦ tu apuesta
gemacht ¦ taken ¦ hechas
antippen = deine Karten ¦ tap = your cards ¦ toca = tus cartas
Keine Ansagen aufgezeichnet. ¦ No bids recorded. ¦ No hay apuestas registradas.
getroffen ¦ hit ¦ aciertos
zu viel angesagt ¦ bid too high ¦ apuestas altas
zu wenig angesagt ¦ bid too low ¦ apuestas bajas
Keine besonders auffälligen Runden. ¦ No particularly notable rounds. ¦ Ninguna ronda especialmente llamativa.
Wie die KI ¦ Like the AI ¦ Como la IA
Deine Ansagen ¦ Your bids ¦ Tus apuestas
zu gierig ¦ too greedy ¦ ambicioso
passend ¦ just right ¦ justo
zu vorsichtig ¦ too cautious ¦ prudente
mehr ¦ more ¦ más
weniger ¦ fewer ¦ menos
Im Schnitt {0} Stiche {1} gemacht als angesagt ¦ On average you took {0} {1} tricks than you bid ¦ De media hiciste {0} bazas {1} de las que apostaste
Beste und schlechteste Runden ¦ Best and worst rounds ¦ Mejores y peores rondas
Deine Ansagen neben der KI ¦ Your bids next to the AI's ¦ Tus apuestas junto a las de la IA
Stiche geholt ¦ tricks taken ¦ bazas ganadas
Zauberer gespielt ¦ Wizards played ¦ Magos jugados
Narren gespielt ¦ Jesters played ¦ Bufones jugados
mit Trumpf gestochen ¦ won with trump ¦ ganadas con triunfo
Stiche zu viel ¦ tricks too many ¦ bazas de más
Hier hätte die KI anders gespielt ¦ Where the AI would have played differently ¦ Donde la IA habría jugado distinto
Ausspielen ¦ Card play ¦ Juego
Du hast in {0} der Fälle so entschieden wie die KI. ¦ You decided like the AI in {0} of cases. ¦ Has decidido como la IA en el {0} de los casos.
{0}Deine Partie im Rückblick ¦ {0}Your game in review ¦ {0}Repaso de tu partida
Siegchance ¦ Win chance ¦ Probabilidad de ganar
Fahr über die Kurve · Nummer = Replay ¦ Slide along the curve · number = replay ¦ Recorre la curva · número = repetición
Deine Schlüsselmomente ¦ Your key moments ¦ Tus momentos clave
🎯 Ansagen ¦ 🎯 Bids ¦ 🎯 Apuestas
🃏 Stiche ¦ 🃏 Tricks ¦ 🃏 Bazas
Einschätzungen der trainierten KI: stark, aber nicht perfekt – eine Zweitmeinung, kein Urteil. ¦ Assessments by the trained AI: strong but not perfect – a second opinion, not a verdict. ¦ Valoraciones de la IA entrenada: fuerte, pero no perfecta. Una segunda opinión, no un veredicto.
Zurück ¦ Back ¦ Volver
Ansage {0} · <b class="w">{1}</b> Stiche ¦ Bid {0} · <b class="w">{1}</b> won ¦ Apuesta {0} · <b class="w">{1}</b> hechas
Siegchancen ¦ Win chances ¦ Opciones de ganar
Trumpf {0} ¦ Trump {0} ¦ Triunfo {0}
⟲ Nochmal ¦ ⟲ Again ¦ ⟲ Otra vez
Du spielst <b>{0}</b> – die KI hätte <b>{1}</b> gespielt ¦ You play <b>{0}</b> – the AI would have played <b>{1}</b> ¦ Juegas <b>{0}</b>: la IA habría jugado <b>{1}</b>
<b>{0}</b> {1} den Stich mit {2} ¦ <b>{0}</b> {1} the trick with {2} ¦ <b>{0}</b> {1} la baza con {2}
Deine Karten in Runde {0} ¦ Your cards in round {0} ¦ Tus cartas en la ronda {0}
Du sagst <b>{0}</b> an – die KI hätte <b>{1}</b> angesagt ¦ You bid <b>{0}</b> – the AI would have bid <b>{1}</b> ¦ Apuestas <b>{0}</b>: la IA habría apostado <b>{1}</b>
<b>{0}</b> {1} {2} an ¦ <b>{0}</b> {1} {2} ¦ <b>{0}</b> {1} {2}
Du sagst {0} an ¦ You bid {0} ¦ Apuestas {0}
Am Ende der Runde: <b>{0}</b> angesagt, <b>{1}</b> gemacht ¦ At the end of the round: bid <b>{0}</b>, took <b>{1}</b> ¦ Al final de la ronda: apostaste <b>{0}</b>, hiciste <b>{1}</b>
spielst ¦ play ¦ juegas
spielt ¦ plays ¦ juega
holst ¦ take ¦ ganas
holt ¦ takes ¦ gana
sagst ¦ bid ¦ apuestas
sagt ¦ bids ¦ apuesta
gibst ¦ deal ¦ repartes
gibt ¦ deals ¦ reparte
▶ Weiterspielen (Runde {0} von {1}) ¦ ▶ Continue (round {0} of {1}) ¦ ▶ Continuar (ronda {0} de {1})
Das Stich-Vorhersage-Spiel · offizielle Regeln ¦ The trick-prediction game · official rules ¦ El juego de predecir bazas · reglas oficiales
⚙ Einstellungen ¦ ⚙ Settings ¦ ⚙ Ajustes
Dein Name ¦ Your name ¦ Tu nombre
Gegner ¦ Opponents ¦ Rivales
Varianten ¦ Variants ¦ Variantes
Nur eine davon ¦ Only one of these ¦ Solo una de estas
Die Ansagen dürfen zusammen nicht die Stichzahl ergeben. ¦ The bids must not add up to the number of tricks. ¦ Las apuestas no pueden sumar el número de bazas.
Alle sagen geheim an, dann wird gleichzeitig aufgedeckt. ¦ Everyone bids in secret, then all bids are revealed at once. ¦ Todos apuestan en secreto y se revela a la vez.
Die Ansagen bleiben bis zum Rundenende geheim. ¦ Bids stay secret until the end of the round. ¦ Las apuestas son secretas hasta el final de la ronda.
Erste Runde: Du siehst nur die Karten der anderen. ¦ First round: you only see the others' cards. ¦ Primera ronda: solo ves las cartas de los demás.
Hausregel: Nach Zauberer frei ¦ House rule: free after Wizard ¦ Regla de la casa: libre tras un Mago
Liegt ein Zauberer im Stich, muss niemand mehr bedienen. ¦ Once a Wizard is in the trick, nobody has to follow suit. ¦ Si hay un Mago en la baza, nadie tiene que seguir el color.
Spiel starten ¦ Start game ¦ Empezar
Inoffizielles Fan-Projekt nach den offiziellen Regeln – nicht verbunden mit AMIGO. ¦ Unofficial fan project based on the official rules – not affiliated with AMIGO. ¦ Proyecto de fans no oficial según las reglas oficiales, sin relación con AMIGO.
· {0} aktiv ¦ · {0} on ¦ · {0} activas
Runde 1 ¦ Round 1 ¦ Ronda 1
{0} {1} – {2} Runden insgesamt ¦ {0} {1} – {2} rounds in total ¦ {0} {1} – {2} rondas en total
Laufendes Spiel abbrechen und neu starten? ¦ Quit the current game and start over? ¦ ¿Abandonar la partida y empezar otra?
Spiel verlassen ¦ Leave game ¦ Salir
Weiterspielen ¦ Keep playing ¦ Seguir jugando
Szene ließ sich nicht erzeugen – nochmal versuchen. ¦ Could not create the scene – try again. ¦ No se pudo crear la escena. Inténtalo de nuevo.
Menschen ¦ Humans ¦ Humanos
Elfen ¦ Elves ¦ Elfos
Zwerge ¦ Dwarves ¦ Enanos
Riesen ¦ Giants ¦ Gigantes
Blau ¦ Blue ¦ Azul
Grün ¦ Green ¦ Verde
Rot ¦ Red ¦ Rojo
Gelb ¦ Yellow ¦ Amarillo
Zauberer ¦ Wizard ¦ Mago
Narr ¦ Jester ¦ Bufón
Narren ¦ Jesters ¦ Bufones
gewinnt fast immer ¦ almost always wins ¦ gana casi siempre
gewinnt nie ¦ never wins ¦ nunca gana
hoher Trumpf ¦ high trump ¦ triunfo alto
mittlerer Trumpf ¦ medium trump ¦ triunfo medio
niedriger Trumpf ¦ low trump ¦ triunfo bajo
hohe Farbkarte, kann gestochen werden ¦ high suit card, can be trumped ¦ carta alta, pero puede caer ante un triunfo
zu niedrig ¦ too low ¦ demasiado baja
{0} Trümpfe: lange Trumpffarbe ¦ {0} trumps: long trump suit ¦ {0} triunfos: muchos triunfos
Runde 1 mit {0} Spielern: ×0,8 ¦ Round 1 with {0} players: ×0.8 ¦ Ronda 1 con {0} jugadores: ×0,8
{0} Spieler, {1} Karten: Farbkarten etwas schwächer ¦ {0} players, {1} cards: suit cards slightly weaker ¦ {0} jugadores, {1} cartas: las cartas de color valen algo menos
Plus/minus Eins: {0} ist für dich verboten (sonst gingen die Ansagen genau auf). ¦ Plus/minus one: you may not bid {0} (the bids would add up exactly). ¦ Más/menos uno: no puedes apostar {0} (las apuestas cuadrarían justo).
– es wird ein Kampf um Stiche ¦ – there will be a fight for tricks ¦ – habrá pelea por las bazas
– es bleiben Stiche übrig ¦ – there will be tricks left over ¦ – sobrarán bazas
Die anderen haben zusammen {0} von {1} Stichen angesagt{2}. ¦ The others have bid {0} of {1} tricks in total{2}. ¦ Los demás han apostado {0} de {1} bazas en total{2}.
Du bist Geber: Du sagst als Letzter an und kennst alle anderen Ansagen. ¦ You are the dealer: you bid last and know all the other bids. ¦ Repartes tú: apuestas en último lugar y conoces las demás apuestas.
Du sagst als Erster an und spielst auch als Erster aus. ¦ You bid first and also lead first. ¦ Apuestas en primer lugar y también sales primero.
Kein Trumpf in dieser Runde: Nur Zauberer und hohe Karten zählen. ¦ No trump this round: only Wizards and high cards count. ¦ Sin triunfo en esta ronda: solo cuentan los Magos y las cartas altas.
Hellsehen: Du kennst deine eigene Karte nicht – die KI rechnet mit den Karten der anderen. ¦ Clairvoyance: you don't know your own card – the AI works with the others' cards. ¦ Clarividencia: no conoces tu propia carta; la IA calcula con las cartas de los demás.
{0} höhere {1} ¦ {0} higher {1} ¦ {0} de {1} más altas
{0} Trümpfe ¦ {0} {0#trump|trumps} ¦ {0} {0#triunfo|triunfos}
{0} Zauberer ¦ {0} {0#Wizard|Wizards} ¦ {0} {0#Mago|Magos}
Du brauchst noch {0} Stich{1}: Mit dem Zauberer holst du einen sicher. ¦ You still need {0} {1|trick|tricks}: the Wizard gets you one for sure. ¦ Te {1|falta|faltan} {0} {1|baza|bazas}: con el Mago tienes una segura.
Der Narr macht keinen Stich – du gibst das Ausspielen ab, obwohl du noch {0} brauchst. ¦ The Jester takes no trick – you give up the lead although you still need {0}. ¦ El Bufón no gana ninguna baza: cedes la salida aunque aún te faltan {0}.
{0} kann niemand mehr schlagen – ein sicherer Stich. ¦ Nobody can beat {0} any more – a safe trick. ¦ Nadie puede superar {0}: baza segura.
{0} spielt auf Stich. Noch unbekannt und gefährlich: {1}. ¦ {0} goes for the trick. Still unseen and dangerous: {1}. ¦ {0} va a por la baza. Aún sin ver y peligrosas: {1}.
{0} gewinnt den Stich sicher – du bist als Letzter dran. ¦ {0} wins the trick for sure – you play last. ¦ {0} gana la baza seguro: juegas en último lugar.
Der Zauberer gewinnt den Stich sicher. ¦ The Wizard wins the trick for sure. ¦ El Mago gana la baza seguro.
{0} liegt vorn und ist nicht mehr zu schlagen. ¦ {0} is ahead and can't be beaten any more. ¦ {0} va por delante y ya nadie puede superarla.
{0} liegt vorn, aber nach dir könnte noch etwas drüber kommen (unbekannt: {1}). ¦ {0} is ahead, but someone after you could still beat it (unseen: {1}). ¦ {0} va por delante, pero aún podrían superarla (sin ver: {1}).
Diesen Stich kannst du nicht holen – der Narr wird abgeworfen. ¦ You can't win this trick – the Jester is discarded. ¦ No puedes ganar esta baza: te deshaces del Bufón.
{0} gewinnt diesen Stich nicht – sie wird abgeworfen, damit bessere Karten für später bleiben. ¦ {0} doesn't win this trick – it is discarded to keep better cards for later. ¦ {0} no gana esta baza: se descarta para guardar mejores cartas para después.
(du hast schon {0} zu viel) ¦ (you already have {0} too many) ¦ (ya tienes {0} de más)
Du willst keinen Stich mehr{0}: Der Narr kann nie gewinnen. ¦ You don't want any more tricks{0}: the Jester can never win. ¦ No quieres más bazas{0}: el Bufón nunca puede ganar.
Der Zauberer holt einen Stich, den du nicht willst{0}. ¦ The Wizard takes a trick you don't want{0}. ¦ El Mago gana una baza que no quieres{0}.
Du willst keinen Stich mehr{0}: {1} spielt niedrig aus. ¦ You don't want any more tricks{0}: {1} is a low lead. ¦ No quieres más bazas{0}: {1} es una salida baja.
Der Narr verliert sicher – gut, du willst keinen Stich mehr{0}. ¦ The Jester loses for sure – good, you don't want any more tricks{0}. ¦ El Bufón pierde seguro. Bien: no quieres más bazas{0}.
{0} verliert den Stich – gut, du willst keinen mehr{1}. So wirst du eine hohe Karte los. ¦ {0} loses the trick – good, you don't want any more{1}. That gets rid of a high card. ¦ {0} pierde la baza. Bien: no quieres más{1}. Así te libras de una carta alta.
{0} gewinnt den Stich – den willst du eigentlich nicht{1}. ¦ {0} wins the trick – which you don't actually want{1}. ¦ {0} gana la baza, y en realidad no la quieres{1}.
Jetzt wird keine Trumpffarbe gewählt ¦ You can't choose trump now ¦ Ahora no se elige triunfo
Jetzt wird nicht angesagt ¦ You can't bid now ¦ Ahora no se apuesta
Diese Ansage ist nicht erlaubt ¦ That bid is not allowed ¦ Esa apuesta no está permitida
Jetzt wird nicht gespielt ¦ You can't play a card now ¦ Ahora no se puede jugar
Diese Karte darf nicht gespielt werden – Farbe bedienen! ¦ You can't play that card – follow suit! ¦ No puedes jugar esa carta: ¡sigue el color!
Letzte Runde: kein Trumpf ¦ Last round: no trump ¦ Última ronda: sin triunfo
Narr aufgedeckt: kein Trumpf in dieser Runde ¦ Jester revealed: no trump this round ¦ Sale un Bufón: sin triunfo en esta ronda
Spielende ¦ End of the game ¦ Fin de la partida
Spielbeginn ¦ Start of the game ¦ Inicio de la partida
@muster
Du {0}/{1} → {2} ¦ You {0}/{1} → {2} ¦ Tú {0}/{1} → {2}
Du hat angesagt ¦ You have bid ¦ Has apostado
{0} hat angesagt ¦ {0} has bid ¦ {0} ha apostado
Du sagt {0} Stich{1} an ¦ You bid {0} {1|trick|tricks} ¦ Apuestas {0} {1|baza|bazas}
{0} sagt {1} Stich{2} an ¦ {0} bids {1} {2|trick|tricks} ¦ {0} apuesta {1} {2|baza|bazas}
Du wählt Trumpf: {0} ¦ You choose trump: {0} ¦ Eliges triunfo: {0}
{0} wählt Trumpf: {1} ¦ {0} chooses trump: {1} ¦ {0} elige triunfo: {1}
Runde {0} – Du gibt {1} Karte{2} ¦ Round {0} – you deal {1} {2|card|cards} ¦ Ronda {0} – repartes {1} {2|carta|cartas}
Runde {0} – {1} gibt {2} Karte{3} ¦ Round {0} – {1} deals {2} {3|card|cards} ¦ Ronda {0} – {1} reparte {2} {3|carta|cartas}
Zauberer aufgedeckt: Du bestimmt die Trumpffarbe ¦ Wizard revealed: you choose the trump suit ¦ Sale un Mago: tú eliges el triunfo
Zauberer aufgedeckt: {0} bestimmt die Trumpffarbe ¦ Wizard revealed: {0} chooses the trump suit ¦ Sale un Mago: {0} elige el triunfo
Trumpf: {0} ({1} aufgedeckt) ¦ Trump: {0} ({1} revealed) ¦ Triunfo: {0} (sale {1})
Ansagen aufgedeckt: {0} ¦ Bids revealed: {0} ¦ Apuestas a la vista: {0}
Angesagt: {0} von {1} Stich{2} ¦ Bid: {0} of {1} {2|trick|tricks} ¦ Apostado: {0} de {1} {2|baza|bazas}
Stich {0}: {1} → {2} ¦ Trick {0}: {1} → {2} ¦ Baza {0}: {1} → {2}
Runde {0}: alle haben angesagt ¦ Round {0}: everyone has bid ¦ Ronda {0}: todos han apostado
Runde {0} · Ansage: die KI hätte anders gespielt ¦ Round {0} · bid: the AI would have played differently ¦ Ronda {0} · apuesta: la IA habría jugado distinto
Runde {0} · Stich {1}: die KI hätte anders gespielt ¦ Round {0} · trick {1}: the AI would have played differently ¦ Ronda {0} · baza {1}: la IA habría jugado distinto
Runde {0} · Trumpfwahl: die KI hätte anders gespielt ¦ Round {0} · trump choice: the AI would have played differently ¦ Ronda {0} · elección de triunfo: la IA habría jugado distinto
Runde {0} · Ansage ¦ Round {0} · bid ¦ Ronda {0} · apuesta
Runde {0} · Stich {1} ¦ Round {0} · trick {1} ¦ Ronda {0} · baza {1}
Runde {0} · Trumpfwahl ¦ Round {0} · trump choice ¦ Ronda {0} · elección de triunfo
Runde {0}, Stich {1}: Du holst den Stich mit dem Zauberer ¦ Round {0}, trick {1}: you take the trick with a Wizard ¦ Ronda {0}, baza {1}: ganas la baza con un Mago
Runde {0}, Stich {1}: Du holst den Stich ¦ Round {0}, trick {1}: you take the trick ¦ Ronda {0}, baza {1}: ganas la baza
Runde {0}, Stich {1}: {2} holt den Stich mit dem Zauberer ¦ Round {0}, trick {1}: {2} takes the trick with a Wizard ¦ Ronda {0}, baza {1}: {2} gana la baza con un Mago
Runde {0}, Stich {1}: {2} holt den Stich ¦ Round {0}, trick {1}: {2} takes the trick ¦ Ronda {0}, baza {1}: {2} gana la baza
Du {0} · zusammen {1} von {2} Stichen ¦ You {0} · {1} of {2} tricks in total ¦ Tú {0} · en total {1} de {2} bazas
Rundenende: du {0} angesagt, {1} gemacht → {2} ¦ End of round: you bid {0}, took {1} → {2} ¦ Fin de ronda: apostaste {0}, hiciste {1} → {2}
Du stehst bei {0} von {1} angesagten Stichen – einer zu viel ¦ You have {0} of {1} tricks bid – one too many ¦ Llevas {0} de {1} bazas apostadas: una de más
Du stehst bei {0} von {1} angesagten Stichen ¦ You have {0} of {1} tricks bid ¦ Llevas {0} de {1} bazas apostadas
Blau {0} ¦ Blue {0} ¦ Azul {0}
Grün {0} ¦ Green {0} ¦ Verde {0}
Rot {0} ¦ Red {0} ¦ Rojo {0}
Gelb {0} ¦ Yellow {0} ¦ Amarillo {0}
{0} Blau {1} ¦ {0} Blue {1} ¦ {0} Azul {1}
{0} Grün {1} ¦ {0} Green {1} ¦ {0} Verde {1}
{0} Rot {1} ¦ {0} Red {1} ¦ {0} Rojo {1}
{0} Gelb {1} ¦ {0} Yellow {1} ¦ {0} Amarillo {1}
{0} Zauberer ¦ {0} Wizard ¦ {0} Mago
{0} Narr ¦ {0} Jester ¦ {0} Bufón
`);
if (typeof document !== "undefined") { i18.page(document.body); }
