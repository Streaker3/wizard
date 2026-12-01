/* Wizard – macht aus Kartenbildern und Avataren echte Pixel-Art.
 *
 * Jedes Bild wird auf eine kleine Auflösung verkleinert und auf eine feste Palette gebracht
 * (mit 4×4-Muster statt weicher Übergänge). So sehen Linoldrucke, KI-Bilder und die
 * Ersatzgrafiken gleich aus. Ergebnis: CSS-Klassen .art-<name> und .av-<name>.
 */
(function (root) {
  "use strict";

  // Feste Palette: dunkle Fantasy-Töne, Farben der vier Völker, Gold, Haut
  const PALETTE = [
    "#0b0a12", "#16132a", "#221c3e", "#2f2757", "#3e3473", "#574a9a", "#7d6fc6", "#b3a6ea",
    "#101c33", "#1c3366", "#2b55a3", "#4a86d8", "#8cc0f2",
    "#262b44", "#3a4466", "#5a6988", "#8b9bb4", "#c0cbdc",
    "#0f2a1f", "#1d4d34", "#2f7a4c", "#5aae6b", "#a6dc8f",
    "#2a0f12", "#5c1a1f", "#9a2d2b", "#d2523e", "#f08a5d",
    "#3a2508", "#6e4a12", "#b07a1c", "#e8b33a", "#ffe08a",
    "#4a3a2e", "#8a6a52", "#d9b896",
    "#f4ead2", "#ffffff",
  ].map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.5);

  const SIZES = { fein: [96, 144], mittel: [72, 108], grob: [54, 81] };
  const VOELKER = ["menschen", "elfen", "zwerge", "riesen"];
  const AVATARS = ["du", "berta", "konrad", "hilde", "gustav", "merlin"];
  const DARK = ["#1c3366", "#1d4d34", "#5c1a1f", "#6e4a12"];
  const MID = ["#4a86d8", "#5aae6b", "#d2523e", "#e8b33a"];
  const TINT = [[74, 134, 216], [90, 174, 107], [210, 82, 62], [232, 179, 58]]; // Blau, Grün, Rot, Gelb

  let ok = false;

  function nearest(r, g, b) {
    let best = 0, bd = 1e9;
    for (let i = 0; i < PALETTE.length; i++) {
      const p = PALETTE[i];
      // „Redmean“-Abstand: behält Farbtöne besser als reine Helligkeit
      const rm = (r + p[0]) / 2, dr = r - p[0], dg = g - p[1], db = b - p[2];
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    return PALETTE[best];
  }

  /** Zeichnet src (Bild/Canvas) in w×h, Ausschnitt [sx,sy,sw,sh], und reduziert auf die Palette */
  function quantize(src, w, h, crop, spread = 34, contrast = 1.12, tint = null, amount = 0) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = "high";
    x.drawImage(src, crop[0], crop[1], crop[2], crop[3], 0, 0, w, h);
    const im = x.getImageData(0, 0, w, h), d = im.data;
    for (let y = 0; y < h; y++) {
      for (let i = 0; i < w; i++) {
        const k = (y * w + i) * 4;
        if (d[k + 3] < 40) { d[k + 3] = 0; continue; }
        const t = BAYER[(y & 3) * 4 + (i & 3)] * spread;
        let r = d[k], g = d[k + 1], b = d[k + 2];
        if (tint) {
          // Einfärben: Helligkeit behalten, Farbton Richtung Volksfarbe ziehen
          const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 160;
          r = r * (1 - amount) + tint[0] * lum * amount;
          g = g * (1 - amount) + tint[1] * lum * amount;
          b = b * (1 - amount) + tint[2] * lum * amount;
        }
        const f = (v) => (v - 128) * contrast + 128 + t;
        const p = nearest(f(r), f(g), f(b));
        d[k] = p[0]; d[k + 1] = p[1]; d[k + 2] = p[2]; d[k + 3] = 255;
      }
    }
    x.putImageData(im, 0, 0);
    return c.toDataURL("image/png");
  }

  const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

  // ------------------------------------------------------------------ Ersatzmotive (solange ein Bild fehlt)
  const SVG_STYLE = `<style>.ln{fill:none;stroke:#f4ead2;stroke-width:1.6;stroke-linecap:round}.snow{fill:#fff;stroke:none}
    .z1{fill:#7c5ce0}.z2{fill:#5b3fc0}.z3{fill:#f5c542}.st{fill:#ffe58a;stroke:none}
    .n1{fill:#a23b8f}.n2{fill:#3f7fbf}.n3{fill:#e7c14a}.n4{fill:#a23b8f;stroke:none}.b{fill:#f5c542}</style>`;
  function stars(seed, n, w, h) {
    let s = "", a = seed * 9301 + 49297;
    for (let i = 0; i < n; i++) {
      a = (a * 9301 + 49297) % 233280; const x = (a / 233280) * w;
      a = (a * 9301 + 49297) % 233280; const y = (a / 233280) * h * 0.6;
      s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="1.6" height="1.6" fill="#ffe08a"/>`;
    }
    return s;
  }
  const inner = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

  function fallbackSVG(name) {
    const C = root.Cards;
    const W = 120, H = 180;
    const [kind, volk] = name.split("_");
    const v = Math.max(0, VOELKER.indexOf(volk));
    let bg, art;
    if (kind === "volk") {
      bg = `<defs><radialGradient id="g" cx=".5" cy=".42" r=".7"><stop offset="0" stop-color="${MID[v]}"/><stop offset=".55" stop-color="${DARK[v]}"/><stop offset="1" stop-color="#0b0a12"/></radialGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#g)"/>${stars(v + 1, 14, W, H)}
        <path d="M0 150 Q30 138 60 146 T120 140 V180 H0Z" fill="#0b0a12" opacity=".8"/>`;
      art = `<g transform="translate(24 46) scale(1.15)" fill="${MID[v]}" stroke="#0b0a12" stroke-width="2.4" stroke-linejoin="round">${C.ICON[v]}</g>`;
    } else if (kind === "zauberer") {
      bg = `<defs><radialGradient id="g" cx=".5" cy=".45" r=".7"><stop offset="0" stop-color="#574a9a"/><stop offset=".6" stop-color="#221c3e"/><stop offset="1" stop-color="#0b0a12"/></radialGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#g)"/>${stars(v + 7, 22, W, H)}`;
      art = `<g transform="translate(16 36) scale(1.4)" stroke="#0b0a12" stroke-width="1.6" stroke-linejoin="round">${inner(C.HAT)}</g>
        <g transform="translate(46 132) scale(.45)" fill="${MID[v]}" stroke="#0b0a12" stroke-width="3">${C.ICON[v]}</g>`;
    } else if (kind === "narr") {
      bg = `<defs><pattern id="p" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="20" height="20" fill="#2f2757"/><rect width="10" height="10" fill="#3e3473"/><rect x="10" y="10" width="10" height="10" fill="#3e3473"/></pattern></defs>
        <rect width="${W}" height="${H}" fill="url(#p)"/>`;
      art = `<g transform="translate(16 40) scale(1.4)" stroke="#0b0a12" stroke-width="1.6" stroke-linejoin="round">${inner(C.JESTER)}</g>
        <g transform="translate(46 132) scale(.45)" fill="${MID[v]}" stroke="#0b0a12" stroke-width="3">${C.ICON[v]}</g>`;
    } else {
      bg = `<rect width="${W}" height="${H}" fill="#16132a"/><rect x="6" y="6" width="${W - 12}" height="${H - 12}" fill="none" stroke="#b07a1c" stroke-width="2"/>${stars(3, 30, W, H * 1.6)}`;
      art = `<g transform="translate(26 56) scale(1.05)" fill="#e8b33a">${inner(C.MOON)}</g>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${SVG_STYLE}${bg}${art}</svg>`;
  }

  // ------------------------------------------------------------------ Aufbau

  async function cardArt(name, w, h) {
    if (root.Cards.ART[name]) {
      try {
        const img = await load(`assets/cards/${name}.jpg?v=${root.Cards.ART_V[name] || 0}`);
        // Rand des Papiers abschneiden, Seitenverhältnis 2:3 halten
        const cw = img.width * 0.96, ch = Math.min(img.height * 0.96, cw * 1.5);
        // Die Bilder bringen ihre Farben selbst mit – kein Farbfilter mehr
        return quantize(img, w, h, [(img.width - cw) / 2, (img.height - ch) / 2, cw, ch], 34, 1.12);
      } catch (e) { /* Ersatz */ }
    }
    const img = await load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(fallbackSVG(name)));
    return quantize(img, w, h, [0, 0, img.width, img.height], 26, 1.0);
  }

  async function avatarArt(key) {
    const n = 40;
    // neues Pixel-Profilbild (bild_prompts/Bilder/avatar_<name>.png) hat Vorrang
    // neue Pixel-Profilbilder werden unverändert gezeigt (nicht nochmal verpixelt)
    if (root.Cards.ART[`avatar_${key}`]) return { raw: `assets/cards/avatar_${key}.jpg?v=${root.Cards.ART_V[`avatar_${key}`] || 0}` };
    if (key === "merlin") {
      const c = document.createElement("canvas");
      c.width = c.height = 120;
      const x = c.getContext("2d");
      x.fillStyle = "#2f2757"; x.fillRect(0, 0, 120, 120);
      x.font = "92px serif"; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText("🧙", 60, 66);
      return quantize(c, n, n, [0, 0, 120, 120], 20, 1.1);
    }
    const img = await load(`assets/avatar_${key}.webp`);
    const s = img.width / 1.28;
    return quantize(img, n, n, [(img.width - s) / 2, (img.height - s) * 0.28, s, s], 26, 1.15);
  }

  /** Vier verschiedene Pixel-Blitze (für das Aufzucken auf Zauberer-Karten) */
  function zapBolts() {
    const out = [];
    for (let k = 0; k < 4; k++) {
      const w = 40, h = 60, c = document.createElement("canvas");
      c.width = w; c.height = h;
      const x = c.getContext("2d");
      let seed = 17 + k * 101;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const bolt = (x0, y0, x1, y1, depth) => {
        const pts = [[x0, y0]];
        const n = 9 - depth * 3;
        for (let i = 1; i < n; i++) {
          const t = i / n;
          pts.push([x0 + (x1 - x0) * t + (rnd() - 0.5) * (12 - depth * 5), y0 + (y1 - y0) * t]);
        }
        pts.push([x1, y1]);
        return pts;
      };
      const plot = (pts, col, th) => {
        x.fillStyle = col;
        for (let i = 0; i < pts.length - 1; i++) {
          let [ax, ay] = pts[i]; const [bx, by] = pts[i + 1];
          const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
          for (let s2 = 0; s2 <= steps; s2++) {
            const px = Math.round(ax + ((bx - ax) * s2) / steps), py = Math.round(ay + ((by - ay) * s2) / steps);
            x.fillRect(px - (th >> 1), py, th, 1);
          }
        }
      };
      const sx = 8 + rnd() * 24, ex = 8 + rnd() * 24;
      const main = bolt(sx, 0, ex, h - 4, 0);
      const branches = [];
      for (let i = 2; i < main.length - 2; i++) if (rnd() < 0.45) {
        const [bx, by] = main[i];
        branches.push(bolt(bx, by, bx + (rnd() < 0.5 ? -1 : 1) * (6 + rnd() * 10), by + 6 + rnd() * 12, 1));
      }
      [main, ...branches].forEach((p2, j) => plot(p2, "#2b55a3", j ? 2 : 4));
      [main, ...branches].forEach((p2, j) => plot(p2, "#8cc0f2", j ? 1 : 2));
      plot(main, "#ffffff", 1);
      out.push(`.wc .zap.b${k}{background-image:url(${c.toDataURL()})}`);
    }
    return out;
  }

  async function build(size = "mittel") {
    const [w, h] = SIZES[size] || SIZES.mittel;
    await root.Cards.ready;
    const names = [...VOELKER.flatMap((v) => [`volk_${v}`, `zauberer_${v}`, `narr_${v}`]), "rueckseite",
      ...Object.keys(root.Cards.ART).filter((k) => k.startsWith("zahl_"))];
    const css = [];
    await Promise.all(names.map(async (n) => {
      try { css.push(`.wc .art-${n}{background:#0b0a12 url(${await cardArt(n, w, h)}) center / cover no-repeat !important}`); } catch (e) { /* bleibt SVG */ }
    }));
    await Promise.all(AVATARS.map(async (k) => {
      try {
        const a = await avatarArt(k);
        if (a && a.raw) css.push(`.avatar.av-${k}{background:#16132a url(${a.raw}) center / cover no-repeat !important;image-rendering:auto !important}`);
        else css.push(`.avatar.av-${k}{background:#16132a url(${a}) center / cover no-repeat !important}`);
      } catch (e) { /* bleibt Foto */ }
    }));
    css.push(...zapBolts());
    let st = document.getElementById("pixart");
    if (!st) { st = document.createElement("style"); st.id = "pixart"; document.head.appendChild(st); }
    st.textContent = css.join("\n");
    ok = true;
  }

  root.PixelArt = { build, get ok() { return ok; }, SIZES, PALETTE };
})(window);
