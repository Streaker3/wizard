/* Wizard – Hintergrund des Startbildschirms: Landschaftsbild, einheitlich verpixelt, mit kleinen Animationen.
 *
 * Das Bild (bild_prompts/Bilder/start_hintergrund_*.png → assets/bg/) wird einmal auf ein grobes Raster
 * heruntergerechnet (jedes Kunstpixel = Mittelwert seines Bereichs) – so sind alle Pixel gleich groß.
 * Alles Bewegte wird in genau diesem Raster gezeichnet: Blitz, Lagerfeuer, Rauch, Sternschnuppe,
 * wehende Umhänge und Banner, Flötentöne des Narren, „Zzz“ des Riesen.
 * Koordinaten unten sind Pixel im Originalbild.
 */
(function (root) {
  "use strict";
  const IMGS = {
    quer: {
      src: "assets/bg/start_hintergrund_quer.jpg", w: 1672, h: 941, pos: [0.7, 0],
      tip: [1185, 48],
      fire: [366, 800], forge: [1222, 702], smoke: [1252, 655],
      flute: [1457, 742], giant: [1418, 418], eye: [1489, 469],
      click: { elf: [60, 380, 240, 505], wizard: [1130, 20, 1300, 210], jester: [1428, 662, 1574, 806], giant: [1400, 390, 1660, 600] },
      bow: [232, 442], hit: [1546, 522], moon: [487, 100], eyeSlope: -0.3, batPath: [[-60, 250], [487, 100], [720, -60]],
      star: [40, 20, 700, 260],
      mist: [330, 520, 1420, 745],
      river: [800, 660, 1180, 860], windows: [580, 400, 662, 476],
      flies: [[20, 460, 330, 700], [1290, 600, 1660, 820], [600, 640, 1000, 760]],
      waves: [
        { r: [56, 418, 166, 505], mode: "cols", amp: 1, sp: 0.9, fr: 0.08 },    // Umhang der Elfe (langsam)
        { r: [126, 636, 176, 706], mode: "cols", amp: 1.6, sp: 4.2, fr: 0.32 },  // Banner
        { r: [176, 712, 262, 834], mode: "rows", amp: 0.9, sp: 0.7, fr: 0.07 },  // Umhang des Ritters (langsam)
        { r: [1428, 662, 1574, 806], mode: "sway", amp: 1.6, sp: 1.05 },        // Narr schaukelt
        { r: [194, 662, 332, 814], mode: "sway", amp: 0.7, sp: 0.5, ph: 2 },    // Ritter wiegt sich leicht
      ],
    },
    hoch: {
      src: "assets/bg/start_hintergrund_hoch.jpg", w: 941, h: 1672, pos: [0.56, 0],
      tip: [530, 75],
      fire: [326, 1474], forge: [832, 1192], smoke: [850, 1150],
      flute: [747, 1452], giant: [786, 925], eye: [825, 937],
      click: { elf: [20, 1015, 175, 1118], wizard: [470, 30, 650, 260], jester: [740, 1376, 884, 1506], giant: [765, 865, 941, 1065] },
      bow: [150, 1052], hit: [852, 1010], moon: [165, 130], eyeSlope: -0.3, batPath: [[-60, 300], [165, 130], [520, -60]],
      star: [10, 20, 420, 330],
      mist: [40, 940, 900, 1380],
      river: [400, 1030, 790, 1370], windows: [130, 550, 310, 645],
      flies: [[0, 1150, 300, 1450], [600, 1250, 940, 1420], [300, 1100, 620, 1250]],
      waves: [
        { r: [24, 1046, 104, 1112], mode: "cols", amp: 1, sp: 0.9, fr: 0.08 },
        { r: [84, 1262, 140, 1372], mode: "cols", amp: 1.6, sp: 4.2, fr: 0.32 },
        { r: [156, 1362, 252, 1484], mode: "rows", amp: 0.9, sp: 0.7, fr: 0.07 },
        { r: [740, 1376, 870, 1506], mode: "sway", amp: 1.6, sp: 1.05 },
        { r: [150, 1328, 302, 1496], mode: "sway", amp: 0.7, sp: 0.5, ph: 2 },
      ],
    },
  };
  const C = {
    core: [255, 255, 255], hot: [244, 234, 210], glow: [179, 166, 234], deep: [125, 111, 198],
    y1: [255, 224, 138], y2: [232, 179, 58], o1: [240, 138, 93], r1: [210, 82, 62],
    s1: [110, 98, 168], s2: [87, 74, 154], s3: [62, 52, 115], note: [244, 234, 210], z: [192, 203, 220],
  };
  const NOTE = ["..##", "..#.#", "..#..", "..#..", "###..", "##..."];               // Achtelnote mit Fähnchen
  const NOTE2 = ["..######", "..#....#", "..######", "..#....#", "###..###", "##...##."]; // zwei Achtel mit Balken
  const ZZZ = ["###", "..#", ".#.", "#..", "###"];
  const BANG = ["#", "#", "#", ".", "#"];
  const BAT = [["#.....#", "##.#.##", ".#####.", "..#.#.."], ["...#...", ".#####.", "#######", "#.#.#.#"]];

  // Pixelstufe: Breite des Rasters in Kunstpixeln (bezogen auf das Querbild); pal = auf Spielpalette reduzieren
  const cfg = { n: 600, pal: false };

  let el, cv, ctx, flash, timer = null, raf = null, on = false;
  const src = {};              // geladene Bilder + Pixeldaten in voller Größe
  let lo = null;               // aktuelles Raster
  let bolt = null, glowT = 0, last = 0, T = 0;
  let parts = [];
  let forgeFlick = 0;
  let lo_river = [], lo_win = [], jesterBoost = 0;
  let flies = [], bat = null, nextBat = 12, arrow = null, nextArrow = 18, awake = 0, stuck = null;
  let star = null, nextStar = 3, nextNote = 1, nextZ = 2, nextSmoke = 0;

  const key = () => (innerWidth / innerHeight >= 1 ? "quer" : "hoch");

  // ------------------------------------------------------------------ Laden + Verpixeln
  function load(k) {
    if (src[k]) return src[k].ready;
    const im = new Image();
    const s = { im, data: null };
    s.ready = new Promise((res, rej) => {
      im.onload = () => {
        const c = document.createElement("canvas");
        c.width = im.naturalWidth; c.height = im.naturalHeight;
        const x = c.getContext("2d");
        x.drawImage(im, 0, 0);
        s.data = x.getImageData(0, 0, c.width, c.height);
        res(s);
      };
      im.onerror = rej;
    });
    im.src = IMGS[k].src;
    src[k] = s;
    return s.ready;
  }

  function nearest(r, g, b) {
    const PAL = root.PixelArt && root.PixelArt.PALETTE;
    if (!PAL) return [r, g, b];
    let best = PAL[0], bd = 1e9;
    for (const p of PAL) {
      const rm = (r + p[0]) / 2, dr = r - p[0], dg = g - p[1], db = b - p[2];
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** Bild auf ein Raster mit cfg.n Kunstpixeln Breite (bezogen auf das Querbild) mitteln */
  function build(k) {
    const im = IMGS[k], d = src[k].data;
    const f = cfg.n / IMGS.quer.w;                 // gleiche Pixelgröße in beiden Bildern
    const W = Math.max(8, Math.round(im.w * f)), H = Math.max(8, Math.round(im.h * f));
    const sx = d.width / W, sy = d.height / H;
    const img = new ImageData(W, H);
    const o = img.data, a = d.data;
    for (let y = 0; y < H; y++) {
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < W; x++) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) {
          let i = (yy * d.width + x0) * 4;
          for (let xx = x0; xx < x1; xx++, i += 4) { r += a[i]; g += a[i + 1]; b += a[i + 2]; n++; }
        }
        r /= n; g /= n; b /= n;
        if (cfg.pal) [r, g, b] = nearest(r, g, b);
        const j = (y * W + x) * 4;
        o[j] = r; o[j + 1] = g; o[j + 2] = b; o[j + 3] = 255;
      }
    }
    const base = new Uint32Array(img.data.buffer.slice(0));
    lo = { key: k, n: cfg.n, pal: cfg.pal, im, f, W, H, base, img, buf: new Uint32Array(img.data.buffer) };
    cv.width = W; cv.height = H;
    parts = []; bolt = null; star = null; arrow = null; stuck = null; bat = null;
    // Fluss: die hellen Wasserpixel; Fenster: die warm leuchtenden Pixel der Burg
    const region = (r) => [Math.round(r[0] * f), Math.round(r[1] * f), Math.round(r[2] * f), Math.round(r[3] * f)];
    const px8 = img.data;
    {
      const [x0, y0, x1, y1] = region(im.river);
      let sum = 0, sq = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4, l = px8[i] * 0.3 + px8[i + 1] * 0.5 + px8[i + 2] * 0.2;
        sum += l; sq += l * l; n++;
      }
      const mean = sum / n, sd = Math.sqrt(Math.max(1, sq / n - mean * mean));
      lo_river = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4, l = px8[i] * 0.3 + px8[i + 1] * 0.5 + px8[i + 2] * 0.2;
        if (l > mean + sd * 0.9 && px8[i + 2] >= px8[i]) lo_river.push(y * W + x);
      }
    }
    {
      const [x0, y0, x1, y1] = region(im.windows);
      lo_win = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4;
        if (px8[i] > 150 && px8[i] > px8[i + 2] + 35) lo_win.push(y * W + x);
      }
    }
    // wenige Glühwürmchen in Wald und Tal
    flies = [];
    im.flies.forEach((z, zi) => {
      for (let i = 0; i < (zi === 2 ? 2 : 3); i++) flies.push({ z, x: z[0] + Math.random() * (z[2] - z[0]), y: z[1] + Math.random() * (z[3] - z[1]),
        a: Math.random() * 6.3, ph: Math.random() * 20, sp: 4 + Math.random() * 5 });
    });
  }

  /** Canvas wie „background-size: cover“ mit festem Ausrichtungspunkt platzieren */
  function place() {
    if (!lo) return;
    const im = lo.im, sw = innerWidth, sh = innerHeight;
    const s = Math.max(sw / im.w, sh / im.h);
    const w = im.w * s, h = im.h * s;
    Object.assign(cv.style, { width: `${w}px`, height: `${h}px`, left: `${(sw - w) * im.pos[0]}px`, top: `${(sh - h) * im.pos[1]}px` });
  }

  async function refresh() {
    const k = key();
    try { await load(k); } catch (e) { return; }
    if (!on) return;
    document.body.classList.add("startbg-on");
    if (!lo || lo.key !== k || lo.n !== cfg.n || lo.pal !== cfg.pal) build(k);
    place();
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    if (!timer) timer = setTimeout(strike, 900);
  }

  function init() {
    el = document.createElement("div");
    el.id = "startbg";
    el.innerHTML = `<canvas></canvas><div class="flash"></div>`;
    document.body.appendChild(el);
    cv = el.querySelector("canvas");
    ctx = cv.getContext("2d");
    flash = el.querySelector(".flash");
    load("quer").catch(() => {});
    // Klicks gehen ans Overlay (das Startmenü liegt darüber) – Bedienelemente haben Vorrang
    const ov = document.getElementById("overlay");
    const free = (e) => !e.target.closest("button, input, label, summary, details, a, .logo-cards, canvas.logo, fieldset");
    ov.addEventListener("click", (e) => { if (!free(e)) return; const k = figureAt(e.clientX, e.clientY); if (k) poke(k); });
    ov.addEventListener("mousemove", (e) => { ov.style.cursor = free(e) && figureAt(e.clientX, e.clientY) ? "pointer" : ""; });
    addEventListener("resize", () => { if (on) refresh(); });
  }

  function show() { on = true; if (el) refresh(); }
  /** Pfeil sofort abschießen (Test-Knopf) */
  function shoot() { nextArrow = 0; arrow = null; }
  function wake() {
    if (!lo || awake > 0) return;
    awake = 3.2; nextZ = 5.5;
  }
  /** Anklickbare Figuren im Startbild: Elfe schießt, Zauberer ruft den Blitz, Narr spielt schneller, Riese öffnet ein Auge */
  function figureAt(cx, cy) {
    if (!on || !lo) return null;
    const r = cv.getBoundingClientRect();
    const x = (cx - r.left) / r.width * lo.im.w, y = (cy - r.top) / r.height * lo.im.h;
    for (const [k, b] of Object.entries(lo.im.click)) if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return k;
    return null;
  }
  function poke(k) {
    if (k === "elf") { if (!arrow) shoot(); }
    else if (k === "wizard") { clearTimeout(timer); strike(); }
    else if (k === "jester") jesterBoost = 3;
    else if (k === "giant") wake();
  }
  function hide() {
    on = false;
    document.body.classList.remove("startbg-on");
    clearTimeout(timer); timer = null;
    if (raf) cancelAnimationFrame(raf); raf = null;
    bolt = null; parts = []; star = null;
  }

  // ------------------------------------------------------------------ Hilfen im Raster
  const P = (x, y) => [x * lo.f, y * lo.f];         // Bildpixel → Rasterpixel
  function put(x, y, c, a = 1) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= lo.W || y >= lo.H || a <= 0) return;
    const i = (y * lo.W + x) * 4, d = lo.img.data;
    if (a >= 1) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; return; }
    d[i] += (c[0] - d[i]) * a; d[i + 1] += (c[1] - d[i + 1]) * a; d[i + 2] += (c[2] - d[i + 2]) * a;
  }
  function add(x, y, c, a) {                         // aufhellen (Licht)
    if (x < 0 || y < 0 || x >= lo.W || y >= lo.H) return;
    const i = (y * lo.W + x) * 4, d = lo.img.data;
    d[i] = Math.min(255, d[i] + c[0] * a); d[i + 1] = Math.min(255, d[i + 1] + c[1] * a); d[i + 2] = Math.min(255, d[i + 2] + c[2] * a);
  }
  const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  /** weiches Licht als geditherte Scheibe (r in Rasterpixeln) */
  function light(cx, cy, r, c, a) {
    if (a <= 0 || r < 0.5) return;
    const R = Math.ceil(r);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y) / r;
      if (d > 1) continue;
      const k = (1 - d) * (1 - d);
      const px = Math.round(cx) + x, py = Math.round(cy) + y;
      if (k * 16 < BAY[(py & 3) * 4 + (px & 3)] * 0.5) continue;
      add(px, py, c, a * k);
    }
  }
  /** Sprite aus Zeichen; S = Größe eines Sprite-Pixels im Raster (damit Noten bei feinem Raster nicht winzig werden) */
  function sprite(rows, x, y, c, a, S = 1) {
    x = Math.round(x); y = Math.round(y);
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === "#")
      for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) put(x + i * S + u, y + j * S + v, c, a); });
  }

  // ------------------------------------------------------------------ Wehende Stoffe (Wind von rechts)
  function waves() {
    const { W, base, buf } = lo;
    const g = 320 / cfg.n;                           // Wellenlänge unabhängig von der Pixelstufe
    let b8 = null;
    const ordered = lo.im.waves.filter((w) => w.mode !== "sway").concat(lo.im.waves.filter((w) => w.mode === "sway"));
    for (const w of ordered) {
      const X0 = Math.round(w.r[0] * lo.f), Y0 = Math.round(w.r[1] * lo.f), X1 = Math.round(w.r[2] * lo.f), Y1 = Math.round(w.r[3] * lo.f);
      if (X1 - X0 < 2 || Y1 - Y0 < 2) continue;
      const amp = w.amp * Math.max(1, cfg.n / 320);
      if (w.mode === "sway") {                       // Figur neigt sich weich hin und her (unten fest, oben am meisten)
        if (!b8) b8 = lo.img.data.slice();           // auf dem schon bewegten Bild (Umhang + Schaukeln zusammen)
        const a = w.amp * lo.f * 5.2, d8 = lo.img.data;
        for (let y = Y0; y < Y1; y++) {
          const k = (Y1 - y) / (Y1 - Y0);
          const s = a * k * k * Math.sin((w._p || 0) + (w.ph || 0));   // quadratisch: Kopf neigt sich, Gesäß bleibt
          if (Math.abs(s) < 0.02) continue;
          const i0 = Math.floor(s), fr = s - i0;
          for (let x = X0; x < X1; x++) {
            const xa = Math.min(X1 - 1, Math.max(X0, x - i0)), xb = Math.min(X1 - 1, Math.max(X0, x - i0 - 1));
            const ia = (y * W + xa) * 4, ib = (y * W + xb) * 4, o = (y * W + x) * 4;
            for (let c = 0; c < 3; c++) d8[o + c] = b8[ia + c] * (1 - fr) + b8[ib + c] * fr;
          }
        }
      } else if (w.mode === "rows") {                       // Zeilen seitlich verschieben, unten am stärksten
        for (let y = Y0; y < Y1; y++) {
          const k = (y - Y0) / (Y1 - Y0);
          const s = Math.round(amp * k * Math.sin(T * w.sp + (y - Y0) * w.fr * g * 2));
          if (!s) continue;
          for (let x = X0; x < X1; x++) buf[y * W + x] = base[y * W + Math.min(X1 - 1, Math.max(X0, x - s))];
        }
      } else {                                       // Spalten auf und ab, am freien linken Ende am stärksten
        for (let x = X0; x < X1; x++) {
          const k = (X1 - x) / (X1 - X0);
          const s = Math.round(amp * k * Math.sin(T * w.sp + (X1 - x) * w.fr * g * 2));
          if (!s) continue;
          for (let y = Y0; y < Y1; y++) buf[y * W + x] = base[Math.min(Y1 - 1, Math.max(Y0, y - s)) * W + x];
        }
      }
    }
  }

  function swayAt(y) {
    const w = lo.im.waves.find((v) => v.mode === "sway" && !v.ph);
    if (!w) return 0;
    const Y0 = w.r[1] * lo.f, Y1 = w.r[3] * lo.f;
    const k = Math.max(0, Math.min(1, (Y1 - y) / (Y1 - Y0)));
    return Math.round(w.amp * lo.f * 5.2 * k * k * Math.sin((w._p || 0) + (w.ph || 0)));
  }

  // ------------------------------------------------------------------ Blitz
  function zigzag(x0, y0, x1, y1, rough) {
    const pts = [[x0, y0]];
    const n = Math.max(6, Math.round(Math.hypot(x1 - x0, y1 - y0) / 4));
    for (let i = 1; i < n; i++) {
      const t = i / n, j = (1 - t) * rough;
      pts.push([x0 + (x1 - x0) * t + (Math.random() - 0.5) * j, y0 + (y1 - y0) * t + (Math.random() - 0.5) * j * 0.4]);
    }
    pts.push([x1, y1]);
    return pts;
  }
  function line(pts, w, c, a = 1) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let s = 0; s <= n; s++) {
        const x = Math.round(x0 + (x1 - x0) * s / n), y = Math.round(y0 + (y1 - y0) * s / n);
        for (let k = -Math.floor(w / 2); k <= Math.floor(w / 2); k++) put(x + k, y, c, a);
      }
    }
  }
  function strike() {
    timer = null;
    if (!on) return;
    if (!lo) { timer = setTimeout(strike, 1000); return; }
    const sc = lo.f * 5.2;
    const [tx, ty] = P(...lo.im.tip);
    const side = Math.random() < 0.5 ? -1 : 1;
    const sx = tx + side * (0.05 + Math.random() * 0.1) * lo.W;
    const main = zigzag(sx, -2, tx, ty, 10 * sc);
    const branches = [];
    for (let k = 0; k < 3; k++) {
      const i = 1 + Math.floor(Math.random() * (main.length - 3));
      const [bx, by] = main[i];
      const len = (5 + Math.random() * 8) * sc, ang = Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      branches.push(zigzag(bx, by, bx + Math.cos(ang) * len * 1.4, by + Math.sin(ang) * len, 3));
    }
    bolt = { main, branches, t: 0 };
    flash.classList.remove("go"); void flash.offsetWidth; flash.classList.add("go");
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2, v = (1.2 + Math.random() * 3.5) * sc;
      parts.push({ x: tx, y: ty, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2 * sc, g: 8 * sc, life: 0.5 + Math.random() * 0.6, t: 0,
        c: Math.random() < 0.35 ? C.y1 : Math.random() < 0.5 ? C.core : C.glow });
    }
    glowT = 1;
    timer = setTimeout(strike, 4200 + Math.random() * 4800);
  }

  // ------------------------------------------------------------------ Hauptschleife
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 31) return;                     // ~30 Bilder/s reichen für Pixel-Art
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    T += dt;
    if (!lo) return;
    const im = lo.im, sc = lo.f * 5.2;               // sc: ein „Original-Kunstpixel“ des Bildes im Raster
    lo.buf.set(lo.base);
    jesterBoost = Math.max(0, jesterBoost - dt);
    for (const w of im.waves) if (w.mode === "sway") w._p = (w._p || 0) + dt * w.sp * (!w.ph && jesterBoost > 0 ? 2.6 : 1);
    waves();

    // Lagerfeuer: flackerndes Licht, Flammen, Funken
    const [fx, fy] = P(...im.fire);
    light(fx, fy - 2 * sc, 12 * sc, [255, 140, 60], 0.2 + 0.07 * Math.sin(T * 9) + 0.05 * Math.sin(T * 23));
    for (let i = 0; i < Math.round(2 * cfg.n / 320); i++) parts.push({ x: fx + (Math.random() - 0.5) * 5 * sc, y: fy, vx: (Math.random() - 0.5) * sc, vy: -(5 + Math.random() * 6) * sc, g: 0,
      life: 0.25 + Math.random() * 0.3, t: 0, fire: true });
    if (Math.random() < 0.12) parts.push({ x: fx + (Math.random() - 0.5) * 2 * sc, y: fy - 3 * sc, vx: (1.5 + Math.random() * 2.5) * sc, vy: -(12 + Math.random() * 8) * sc, g: 0,
      life: 1.4 + Math.random() * 1.2, t: 0, c: Math.random() < 0.5 ? C.y1 : C.o1, spark: true });

    // Schmiede: pulsierendes Glühen + Rauch, der mit dem Wind nach links zieht
    const [gx, gy] = P(...im.forge);
    forgeFlick += (Math.random() - 0.5) * 0.5;
    forgeFlick *= 0.8;
    const fl = 0.16 + 0.05 * Math.sin(T * 3.3) + forgeFlick * 0.12 + (Math.sin(T * 1.7) > 0.96 ? 0.14 : 0);
    light(gx, gy, 9 * sc, [255, 150, 70], fl);                       // Glut in der Höhle
    light(gx + 2 * sc, gy + 3 * sc, (15 + forgeFlick * 3) * sc, [255, 120, 50], Math.max(0, fl * 0.45)); // Schein, der herausflackert
    nextSmoke -= dt;
    if (nextSmoke <= 0) {
      nextSmoke = 0.18 + Math.random() * 0.2;
      const [sx, sy] = P(...im.smoke);
      parts.push({ x: sx + (Math.random() - 0.5) * 3 * sc, y: sy, vx: (1.6 + Math.random() * 1.4) * sc, vy: -(4.2 + Math.random() * 2) * sc, g: 0,
        life: 3.4 + Math.random() * 1.4, t: 0, smoke: true, r: 0.8 + Math.random() * 0.6 });
    }

    // Narr: Flötentöne, Glöckchen glitzern
    nextNote -= dt * (jesterBoost > 0 ? 4 : 1);
    if (nextNote <= 0) {
      nextNote = 1.2 + Math.random() * 1.3;
      const [nx, ny] = P(...im.flute);
      const spr = Math.random() < 0.45 ? NOTE2 : NOTE, S = Math.max(1, Math.round(sc * 0.7));
      // Notenkopf sitzt genau an der Flötenöffnung (schaukelt mit dem Narren mit)
      parts.push({ x: nx + swayAt(ny) - S, y: ny - spr.length * S, vx: -1.4 * sc, vy: -2.6 * sc, g: 0, life: 2.6, t: 0, spr, S, c: C.note, wob: Math.random() * 6 });
    }

    // Riese: Zzz
    nextZ -= dt;
    if (nextZ <= 0 && awake <= 0) {
      nextZ = 2.8 + Math.random() * 1.5;
      const [zx, zy] = P(...im.giant);
      parts.push({ x: zx, y: zy, vx: -1.2 * sc, vy: -2 * sc, g: 0, life: 2.6, t: 0, spr: ZZZ, S: Math.max(1, Math.round(sc * 0.6)), c: C.z, wob: 0 });
    }

    // Sternschnuppe
    nextStar -= dt;
    if (!star && nextStar <= 0) {
      nextStar = 7 + Math.random() * 9;
      const [ax, ay, bx2, by2] = im.star;
      const [x, y] = P(ax + Math.random() * (bx2 - ax) * 0.6, ay + Math.random() * (by2 - ay) * 0.4);
      const dir = Math.random() < 0.6 ? 1 : -1;
      star = { x, y, vx: dir * (55 + Math.random() * 30) * sc, vy: (22 + Math.random() * 14) * sc, t: 0, life: 0.8 + Math.random() * 0.4, trail: [] };
    }
    if (star) {
      star.t += dt;
      star.x += star.vx * dt; star.y += star.vy * dt;
      star.trail.unshift([Math.round(star.x), Math.round(star.y)]);
      star.trail = star.trail.slice(0, 10);
      const fade = Math.min(1, (star.life - star.t) / 0.25, star.t / 0.1);
      star.trail.forEach(([x, y], i) => put(x, y, i < 2 ? C.core : i < 5 ? C.glow : C.deep, fade * (1 - i / 10)));
      if (star.t > star.life) star = null;
    }

    // Fluss: helle Wellen ziehen flussabwärts, dazwischen einzelne Glanzpunkte
    {
      const d = lo.img.data, W = lo.W, g = 600 / cfg.n;
      for (const j of lo_river) {
        const x = j % W, y = (j / W) | 0;
        const w = Math.sin((x * 0.35 + y * 0.9) * g * 0.5 - T * 2.2) + Math.sin((x * 0.6 - y * 0.2) * g * 0.5 - T * 1.3) * 0.6;
        const k = w > 1.1 ? 0.24 : w > 0.6 ? 0.12 : 0;   // ruhige Wellen, gut sichtbar
        const i = j * 4;
        if (k > 0) { d[i] += (226 - d[i]) * k; d[i + 1] += (220 - d[i + 1]) * k; d[i + 2] += (250 - d[i + 2]) * k; }
      }
    }

    // Burgfenster: Kerzenlicht flackert, ab und zu geht ein Fenster kurz aus
    {
      const d = lo.img.data, W = lo.W;
      for (const j of lo_win) {
        const x = j % W, y = (j / W) | 0;
        const id = Math.floor(x / 3) * 7 + Math.floor(y / 3) * 13;          // Fenster grob unterscheiden
        const fl = 0.85 + 0.15 * Math.sin(T * 9 + id) * Math.sin(T * 5.3 + id * 2);
        const off = Math.sin(T * 0.21 + id * 1.7) > 0.93 ? 0.35 : 1;          // selten: Fenster dunkel
        const i = j * 4;
        d[i] *= fl * off; d[i + 1] *= fl * off * (off < 1 ? 0.8 : 1); d[i + 2] *= Math.min(1, fl * off + 0.15);
      }
      // warmer Schein um die Fenster
      const [wx, wy] = P((im.windows[0] + im.windows[2]) / 2, (im.windows[1] + im.windows[3]) / 2);
      light(wx, wy, 7 * sc, [255, 150, 60], 0.05 + 0.02 * Math.sin(T * 7));
    }

    // Nebel im Tal: langsam ziehende Schwaden, in wenigen Stufen (wirkt gepixelt)
    {
      const [mx0, my0] = P(im.mist[0], im.mist[1]), [mx1, my1] = P(im.mist[2], im.mist[3]);
      const X0 = Math.round(mx0), X1 = Math.round(mx1), Y0 = Math.round(my0), Y1 = Math.round(my1);
      const g = 600 / cfg.n, mc = [126, 116, 180];
      for (let y = Y0; y < Y1; y++) {
        const fy = Math.sin(Math.PI * (y - Y0) / (Y1 - Y0));
        for (let x = X0; x < X1; x++) {
          const fx = Math.min(1, (x - X0) / 60, (X1 - x) / 60);
          const n = Math.sin(x * 0.045 * g + T * 0.16) * Math.sin(y * 0.11 * g - T * 0.05) + 0.7 * Math.sin(x * 0.019 * g - T * 0.09 + y * 0.06 * g);
          let a = Math.max(0, n - 0.35) * fy * fx;
          if (a <= 0.05) continue;
          a = Math.min(3, Math.floor(a * 6)) * 0.08;   // 3 Stufen
          if (a > 0) put(x, y, mc, a);
        }
      }
    }

    // Glühwürmchen: schweben umher, glimmen auf und verlöschen
    for (const f of flies) {
      f.a += (Math.random() - 0.5) * dt * 3;
      f.x += Math.cos(f.a) * f.sp * dt; f.y += Math.sin(f.a) * f.sp * dt * 0.6;
      if (f.x < f.z[0] || f.x > f.z[2]) f.a = Math.PI - f.a;
      if (f.y < f.z[1] || f.y > f.z[3]) f.a = -f.a;
      const b = Math.max(0, Math.sin((T + f.ph) * 0.9)) ** 3;
      if (b < 0.05) continue;
      const [x, y] = P(f.x, f.y);
      light(x, y, 2.2 * sc, [170, 230, 110], 0.35 * b);
      put(x, y, [214, 255, 150], b);
    }

    // Fledermaus über den Mond
    nextBat -= dt;
    if (!bat && nextBat <= 0) { nextBat = 26 + Math.random() * 18; bat = { t: 0, dur: 5 + Math.random() * 2, rev: Math.random() < 0.5 }; }
    if (bat) {
      bat.t += dt;
      const k = Math.min(1, bat.t / bat.dur), u = bat.rev ? 1 - k : k;
      const [p0, m, p2] = im.batPath, c1 = [2 * m[0] - (p0[0] + p2[0]) / 2, 2 * m[1] - (p0[1] + p2[1]) / 2];
      const x = (1 - u) * (1 - u) * p0[0] + 2 * u * (1 - u) * c1[0] + u * u * p2[0];
      const y = (1 - u) * (1 - u) * p0[1] + 2 * u * (1 - u) * c1[1] + u * u * p2[1] + Math.sin(bat.t * 7) * 6;
      const [bx, by] = P(x, y), S = Math.max(1, Math.round(sc * 0.55));
      sprite(BAT[Math.floor(bat.t * 9) % 2], bx - 3 * S, by - 2 * S, [22, 19, 42], 1, S);
      if (k >= 1) bat = null;
    }

    // Elfe schießt einen Pfeil, er bleibt beim Riesen stecken, der kurz aufwacht
    nextArrow -= dt;
    if (!arrow && nextArrow <= 0) { nextArrow = 55 + Math.random() * 15; arrow = { t: 0, dur: 1.5 }; }
    if (arrow) {
      arrow.t += dt;
      const k = Math.min(1, arrow.t / arrow.dur);
      const pos = (kk) => {
        const [ax, ay] = im.bow, [hx, hy] = im.hit, dist = Math.hypot(hx - ax, hy - ay);
        return P(ax + (hx - ax) * kk, ay + (hy - ay) * kk - Math.sin(Math.PI * kk) * dist * 0.14);
      };
      const [x, y] = pos(k), [x2, y2] = pos(Math.max(0, k - 0.012));
      const L = Math.max(3, Math.round(3 * sc)), ang = Math.atan2(y - y2, x - x2);
      for (let i = 0; i <= L; i++) put(x - Math.cos(ang) * i, y - Math.sin(ang) * i, i === 0 ? C.hot : i > L - 2 ? [200, 120, 90] : [176, 140, 104]);
      if (k >= 1) {
        stuck = { x, y, ang, L, t: 0 };
        arrow = null;
        awake = 3.2; nextZ = 5.5;
        const [ex, ey] = P(...im.eye);
        parts.push({ x: ex - 4 * sc, y: ey - 9 * sc, vx: 0, vy: -1.5 * sc, g: 0, life: 1.4, t: 0, spr: BANG, S: Math.max(1, Math.round(sc * 0.7)), c: C.y1, wob: 0 });
      }
    }
    if (stuck) {
      stuck.t += dt;
      const a = Math.min(1, (6 - stuck.t) / 1.5);
      for (let i = 1; i <= stuck.L; i++) put(stuck.x - Math.cos(stuck.ang) * i, stuck.y - Math.sin(stuck.ang) * i, i > stuck.L - 2 ? [200, 120, 90] : [176, 140, 104], a);
      if (stuck.t > 6) stuck = null;
    }
    if (awake > 0) {
      awake -= dt;
      const [ex, ey] = P(...im.eye);
      const el = 3.2 - awake;                              // seit dem Aufwachen
      const open = Math.min(1, el / 0.5) * Math.min(1, awake / 0.5);   // langsam auf, langsam zu
      const blink = awake > 1.4 && awake < 1.55;
      if (open > 0.15 && !blink) {
        // Das gemalte (geschlossene) Lid bleibt unten liegen, das Oberlid hebt sich nach oben
        const sl = im.eyeSlope, wdt = 5, X = Math.round(ex) + 1, Y = Math.round(ey);
        const at = (i, dy, c, a) => put(X + i, Y + Math.round(i * sl) + dy, c, a);
        for (let i = -wdt; i <= wdt; i++) {
          // U-Form bleibt: oben das lange Oberlid, unten die kürzere Rundung – das Oberlid hebt sich
          at(i, open > 0.8 ? -2 : -1, [34, 28, 60], 0.85);                    // Oberlid (lang), wandert nach oben
          if (open > 0.8 && Math.abs(i) < wdt) at(i, -1, [104, 94, 134], 0.8); // Augapfel, nachtgedämpft
          if (open > 0.5 && Math.abs(i) < wdt) at(i, 0, open > 0.8 ? [92, 82, 122] : [104, 94, 134], 0.75);
          if (Math.abs(i) < wdt - 1) at(i, 1, [34, 28, 60], 0.55 * open);     // Unterlid (kurz) = Boden des U
        }
        if (open > 0.5) {                                                     // Pupille 2×2, schaut sich um
          const pi = Math.round(Math.sin(el * 1.6) * 2);
          for (const [dx, dy] of [[0, 0], [1, 0], [0, -1], [1, -1]]) if (dy === 0 || open > 0.8) at(pi + dx, dy, [16, 12, 30], 1);
        }
      }
    }

    // Partikel
    parts = parts.filter((p) => (p.t += dt) < p.life);
    for (const p of parts) {
      p.vy += (p.g || 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = p.t / p.life;
      if (p.fire) {
        put(p.x, p.y, k < 0.3 ? C.y1 : k < 0.55 ? C.y2 : k < 0.8 ? C.o1 : C.r1, 1 - k * 0.5);
      } else if (p.smoke) {
        const c = k < 0.3 ? C.s1 : k < 0.65 ? C.s2 : C.s3;
        const r = Math.max(0.5, p.r * (1 + k * 2.2) * sc);
        const a = 0.65 * (1 - k) * Math.min(1, p.t * 3);
        const R = Math.ceil(r);
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r) put(p.x + x, p.y + y, c, a);
      } else if (p.spr) {
        sprite(p.spr, p.x + Math.sin(p.t * 3 + p.wob) * 1.5 * (p.S || 1), p.y, p.c, Math.min(1, p.t * 4) * (1 - k), p.S || 1);
      } else if (p.spark) {                          // Funken glimmen und flackern beim Aufsteigen
        p.vx += (Math.random() - 0.4) * sc * dt * 6;
        if (Math.random() < 0.85) put(p.x, p.y, k < 0.5 ? p.c : C.r1, 1 - k * k);
      } else {
        put(p.x, p.y, p.c, 1 - k);
      }
    }

    // Stabspitze glimmt, nach dem Einschlag hell; Blitz flackert zweimal
    glowT = Math.max(0, glowT - dt * 0.9);
    const [tx, ty] = P(...im.tip);
    light(tx, ty, 6 * sc, C.glow, 0.25 + 0.1 * Math.sin(T * 2.4) + glowT * 0.9);
    if (bolt) {
      bolt.t += dt;
      const t = bolt.t;
      if (t < 0.09 || (t > 0.14 && t < 0.2) || (t > 0.27 && t < 0.33)) {
        line(bolt.main, 3, C.deep, 0.5);
        bolt.branches.forEach((b) => line(b, 1, C.glow, 0.85));
        line(bolt.main, 1, C.core);
        light(tx, ty, 14 * sc, C.glow, 0.5);
      }
      if (t > 0.4) bolt = null;
    }
    ctx.putImageData(lo.img, 0, 0);
  }

  root.StartBG = { init, show, hide, strike, shoot, wake };
})(window);
