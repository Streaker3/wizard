/* Wizard – Kartenbilder (eigene Zeichnungen als SVG, keine Original-Illustrationen). */
(function (root) {
  "use strict";
  const LZ = i18.pick("Z", "W", "M"), LN = i18.pick("N", "J", "B");   // Eckbuchstabe: Zauberer/Wizard/Mago, Narr/Jester/Bufón
  const { suitOf, valueOf, isZ, isN, SUITS } = root.W;

  const ICON = {
    // Menschen: Krone
    0: `<path d="M8 44 12 18 24 32 32 10 40 32 52 18 56 44Z"/><rect x="8" y="46" width="48" height="9" rx="2"/>
        <circle cx="12" cy="16" r="3.5"/><circle cx="32" cy="8" r="3.5"/><circle cx="52" cy="16" r="3.5"/>`,
    // Elfen: Blatt
    1: `<path d="M32 4C52 18 54 40 32 60 10 40 12 18 32 4Z"/>
        <path class="ln" d="M32 12V56M32 26 22 20M32 26 42 20M32 38 20 31M32 38 44 31M32 48 24 43M32 48 40 43"/>`,
    // Zwerge: Schmiedehammer
    2: `<g transform="rotate(-32 32 34)"><rect x="28.5" y="22" width="7" height="38" rx="3"/>
        <path d="M11 9h42a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3Z"/>
        <path class="ln" d="M14 14v8M50 14v8"/></g>`,
    // Riesen: Berge
    3: `<path d="M2 56 22 18 31 32 42 12 62 56Z"/>
        <path class="snow" d="M22 18 16.5 28.5 22 26 26 29ZM42 12 36 23 41 21 46 24 48.5 25Z"/>`,
  };
  const HAT = `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path class="z1" d="M10 50C22 44 27 28 29 6 35 16 41 34 54 50Z"/>
      <ellipse class="z2" cx="32" cy="52" rx="28" ry="6.5"/>
      <path class="z3" d="M19 42C27 45 38 45 47 42L49 47C39 50 26 50 16 47Z"/>
      <path class="st" d="M36 22l1.3 2.8 3 .4-2.2 2 .6 3-2.7-1.5-2.7 1.5.6-3-2.2-2 3-.4z"/>
      <circle class="st" cx="26" cy="33" r="1.6"/><circle class="st" cx="39" cy="38" r="1.3"/>
    </svg>`;
  const JESTER = `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path class="n1" d="M12 48C12 32 8 24 4 17 15 20 24 30 32 38 40 30 49 20 60 17 56 24 52 32 52 48Z"/>
      <path class="n2" d="M22 44C24 28 28 15 32 6 36 15 40 28 42 44Z"/>
      <rect class="n3" x="10" y="46" width="44" height="9" rx="3"/>
      <circle class="b" cx="4" cy="17" r="4"/><circle class="b" cx="60" cy="17" r="4"/><circle class="b" cx="32" cy="6" r="4"/>
      <circle class="n4" cx="18" cy="50.5" r="2"/><circle class="n4" cx="32" cy="50.5" r="2"/><circle class="n4" cx="46" cy="50.5" r="2"/>
    </svg>`;
  const MOON = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M40 8A26 26 0 1 0 56 50 22 22 0 1 1 40 8Z"/>
      <path d="M48 16l1.2 2.6 2.8.4-2 2 .5 2.8-2.5-1.4-2.5 1.4.5-2.8-2-2 2.8-.4z"/></svg>`;

  const icon = (s) => `<svg viewBox="0 0 64 64" aria-hidden="true">${ICON[s]}</svg>`;

  // Kartenbilder (Linoldrucke): welche vorhanden sind, steht in assets/cards/index.json (erzeugt von bilder_einbauen)
  const ART = {};
  const ART_V = {};
  /** Name des Bildes für eine Karte: volk_<volk>, zauberer_<volk>, narr_<volk> */
  function artName(c) {
    if (isZ(c)) return `zauberer_${SUITS[c - 52].key}`;
    if (isN(c)) return `narr_${SUITS[c - 56].key}`;
    const z = `zahl_${SUITS[suitOf(c)].key}_${valueOf(c)}`;   // eigenes Motiv je Zahl, sonst Volk-Bild
    return ART[z] ? z : `volk_${SUITS[suitOf(c)].key}`;
  }
  const artURL = (name) => `assets/cards/${name}.jpg?v=${ART_V[name] || 0}`;
  const ready = fetch("assets/cards/index.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((m) => { Object.assign(ART_V, m); Object.keys(m).forEach((k) => (ART[k] = true)); })
    .catch(() => {});

  /** Karte mit gedrucktem Bild: Rahmen, Zahl und Namensband kommen aus der Vorlage */
  function imgCard(c, extra) {
    const name = artName(c);
    const z = isZ(c), n = isN(c);
    const cls = z ? "z" : n ? "n" : `s${suitOf(c)}`;
    const corner = z ? LZ : n ? LN : `${valueOf(c)}<i>${icon(suitOf(c))}</i>`;
    const label = z ? i18("Zauberer") : n ? i18("Narr") : i18(SUITS[suitOf(c)].name);
    return `<div class="wc img ${cls} ${extra}" data-c="${c}"><div class="fr" style="background-image:url(${artURL(name)})">
      <span class="ix tl">${corner}</span><div class="nm">${label}</div></div></div>`;
  }

  /** Pixel-Art-Karte: Kopfleiste (Zahl + Symbol), Bildfenster, Fußleiste (Name) – nichts liegt auf dem Bild */
  /* Pixel-Symbole (selbst gezeichnet), Stil wie die Zahl: helle Pixel vorne, Farbschatten 1 Pixel versetzt.
     . = leer, k = dunkel, alles andere = hell */
  const PXI = {
    0: ["....g....","...ggg...","....g....","m..mmm..m","mm.mmm.mm","mmmmmmmmm","mwmmwmmwm","mmmmmmmmm"],        // Krone mit Kugel
    1: ["...mm.mm...","..mmmmmmm..","..mmmkmmm..","...mmkmm...","mm..mkm..mm","mmmmmkmmmmm","mmmmkkkmmmm","mm...k...mm",".....k.....","....k......"], // Kleeblatt
    2: ["..mmmmmmm..",".mm..b..mm.","m....b....m",".....b.....",".....b.....",".....b.....",".....b.....",".....g....."], // Spitzhacke
    3: ["..mmmm...","..mmmmm..",".mmmmmm..",".mmmwmm..",".mmmmmm..",".mmmmmmm.",".mmmmmmm.","mmmmmmmmm"],        // Hinkelstein
    z: [".....m.....",".....m.....","....mmm....","mmmmmmmmmmm",".mmmmmmmmm.","..mmmmmmm..","..mmmmmmm..",".mmmm.mmmm.",".mmm...mmm.","mm.......mm"], // Stern
    n: ["g...g...g","m...m...p","mm.mpp.pp","mmmmppppp","wwwwwwwww","wkwwwwwkw","wwwwwwwww","wwkkkkkww",".wwwwwww."],       // Narrenkappe mit Gesicht
  };
  const PX_SIZE = 0.16;   // Kantenlänge eines Pixels in em
  function pxIcon(key) {
    const g = PXI[key], H = g.length, W = Math.max(...g.map((r) => r.length));
    let sh = "", fg = "";
    g.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === ".") return;
      sh += `M${x + 1} ${y + 1}h1v1h-1z`;
      fg += `<rect class="${ch === "k" ? "k" : "f"}" x="${x}" y="${y}" width="1.02" height="1.02"/>`;
    }));
    return `<svg class="pxi" viewBox="0 0 ${W + 1} ${H + 1}" style="width:${((W + 1) * PX_SIZE).toFixed(2)}em;height:${((H + 1) * PX_SIZE).toFixed(2)}em" aria-hidden="true"><path class="s" d="${sh}"/>${fg}</svg>`;
  }

  function pxCard(c, extra) {
    if (c === null || c === undefined || c < 0) return `<div class="wc back px ${extra}"><div class="cf"><div class="ar art-rueckseite"></div></div></div>`;
    const z = isZ(c), n = isN(c);
    const cls = z ? "z" : n ? "n" : `s${suitOf(c)}`;
    const num = z ? LZ : n ? LN : valueOf(c);
    const ic = pxIcon(z ? "z" : n ? "n" : suitOf(c));
    const label = z ? i18("Zauberer") : n ? i18("Narr") : i18(SUITS[suitOf(c)].name);
    const hi = !z && !n && valueOf(c) >= 11;   // 11, 12, 13: Lichtstreif
    const zap = z ? `<span class="holo"></span><span class="zap b${c % 4}"></span>` : hi ? `<span class="sweep"></span>` : "";
    const zd = z || n || hi ? ` style="--zd:${-((c * 1.37) % 4.6).toFixed(2)}s"` : "";
    return `<div class="wc px ${cls}${hi ? " hi" : ""} ${extra}" data-c="${c}" data-n="${num}"${zd}><div class="cf" data-n="${num}">
      <div class="hd"><b>${num}</b><i>${ic}</i></div>
      <div class="ar art-${artName(c)}">${zap}</div>
      <div class="ft">${label}</div></div></div>`;
  }

  /** HTML einer Karte. extra: zusätzliche Klassen. */
  function cardHTML(c, extra = "") {
    if (root.PixelArt && root.PixelArt.ok) return pxCard(c, extra);
    if (c === null || c === undefined || c < 0) {
      if (ART.rueckseite) return `<div class="wc back img ${extra}"><div class="bk" style="background-image:url(${artURL("rueckseite")})"></div></div>`;
      return `<div class="wc back ${extra}"><div class="bk">${MOON}</div></div>`;
    }
    if (ART[artName(c)]) return imgCard(c, extra);
    if (isZ(c)) {
      return i18`<div class="wc z ${extra}" data-c="${c}"><div class="fr">
        <span class="ix tl">${LZ}</span>
        <div class="art">${HAT}</div><div class="nm">Zauberer</div></div></div>`;
    }
    if (isN(c)) {
      return i18`<div class="wc n ${extra}" data-c="${c}"><div class="fr">
        <span class="ix tl">${LN}</span>
        <div class="art">${JESTER}</div><div class="nm">Narr</div></div></div>`;
    }
    const s = suitOf(c), v = valueOf(c);
    return `<div class="wc s${s} ${extra}" data-c="${c}"><div class="fr">
      <span class="ix tl">${v}<i>${icon(s)}</i></span>
      <div class="art">${icon(s)}<b>${v}</b></div><div class="nm">${i18(SUITS[s].name)}</div></div></div>`;
  }

  /** Kleiner farbiger Punkt / Name einer Farbe */
  const suitChip = (s) =>
    s === null || s === undefined
      ? i18`<span class="schip none">kein Trumpf</span>`
      : `<span class="schip s${s}"><i>${pxIcon(s)}</i>${i18(SUITS[s].color)}</span>`;
  /** Chip für Zauberer ("z") oder Narren ("n") mit Pixel-Symbol */
  const specialChip = (k) => `<span class="schip ${k === "z" ? "zz" : "nn"}"><i>${pxIcon(k)}</i>${k === "z" ? i18("Zauberer") : i18("Narren")}</span>`;

  root.Cards = { cardHTML, suitChip, specialChip, pxIcon, icon, HAT, JESTER, MOON, ICON, ready, ART, ART_V, artName };
})(window);
