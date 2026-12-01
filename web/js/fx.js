/* Wizard – Pixel-Effekte (eigener Code).
 *
 * Prinzip: Partikel werden in einer niedrigen Auflösung gezeichnet und rasten auf ganze Pixel ein,
 * ihre Farbe kommt aus einer kurzen Palette (hell = heiß/jung, dunkel = alt), und statt weich
 * auszublenden verschwinden sie in einem festen 4×4-Muster (geordnetes Dithering).
 * Darüber liegt ein weicher Leuchtschein, damit es auf dem dunklen Tisch glüht.
 */
(function (root) {
  "use strict";

  const PX = 6; // ein Effekt-Pixel = 6×6 Bühnenpixel
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const PAL = {
    magic: ["#1b1240", "#3b2a8a", "#6a4fd0", "#9b7cf0", "#c9b4ff", "#eef0ff", "#ffffff"],
    gold: ["#3a2508", "#7a5210", "#b8860b", "#f5c542", "#ffe9a0", "#fffbe8", "#ffffff"],
    storm: ["#14204a", "#2b4fa8", "#4f8ef0", "#8fd0ff", "#d8f4ff", "#ffffff", "#ffffff"],
    jester: ["#3a1a3a", "#a23b8f", "#3f7fbf", "#e7c14a", "#f3e6ff", "#ffffff", "#ffffff"],
    smoke: ["#0b0a12", "#16132a", "#2f2757", "#3a4466", "#5a6988", "#8b9bb4", "#c0cbdc"],
    leaf: ["#0f2a1f", "#1d4d34", "#2f7a4c", "#5aae6b", "#a6dc8f", "#e8f5c8", "#ffffff"],
    fire: ["#2a0f12", "#9a2d2b", "#d2523e", "#f08a5d", "#e8b33a", "#ffe08a", "#ffffff"],
    stone: ["#16132a", "#2f2757", "#4a3a2e", "#8a6a52", "#a89070", "#d9b896", "#f4ead2"],
    holy: ["#1c3366", "#4a86d8", "#8cc0f2", "#d8f4ff", "#ffffff", "#ffffff", "#ffffff"],
    blood: ["#2a0f12", "#5c1a1f", "#9a2d2b", "#d2523e", "#f08a5d", "#ffd0b8", "#ffffff"],
  };

  let stage, canvas, ctx, low, lctx, W = 0, H = 0;
  let parts = [], bolts = [], rings = [], running = false, last = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function init(stageEl) {
    stage = stageEl;
    canvas = document.createElement("canvas");
    canvas.id = "fx";
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:120";
    stage.appendChild(canvas);
    ctx = canvas.getContext("2d");
    low = document.createElement("canvas");
    lctx = low.getContext("2d");
    resize();
  }

  function resize() {
    if (!stage) return;
    const w = stage.offsetWidth, h = stage.offsetHeight;
    if (w === W && h === H) return;
    W = w; H = h;
    canvas.width = W; canvas.height = H;
    low.width = Math.ceil(W / PX); low.height = Math.ceil(H / PX);
  }

  /** Bildschirm-Rechteck eines Elements -> Effekt-Pixel-Koordinaten (Mitte, Breite, Höhe) */
  function toFx(el) {
    const s = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const k = W / s.width; // Bühnenpixel je Bildschirmpixel
    return {
      x: ((r.left + r.width / 2 - s.left) * k) / PX,
      y: ((r.top + r.height / 2 - s.top) * k) / PX,
      w: (r.width * k) / PX,
      h: (r.height * k) / PX,
    };
  }

  const rnd = (a, b) => a + Math.random() * (b - a);

  function spark(x, y, o = {}) {
    parts.push({
      x, y,
      vx: o.vx ?? 0, vy: o.vy ?? 0,
      g: o.g ?? 0, drag: o.drag ?? 0.985,
      life: o.life ?? 1, max: o.life ?? 1,
      pal: PAL[o.pal || "magic"], size: o.size ?? 1, trail: o.trail ?? false,
      px: x, py: y,
    });
  }

  function burst(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2);
      const sp = rnd(o.min ?? 0.4, o.max ?? 3.2);
      spark(x, y, {
        vx: Math.cos(a) * sp * (o.sx ?? 1), vy: Math.sin(a) * sp * (o.sy ?? 1) - (o.up ?? 0),
        g: o.g ?? 0.06, life: rnd(0.45, 1) * (o.life ?? 1), pal: o.pal, size: Math.random() < (o.big ?? 0.15) ? 2 : 1,
        trail: o.trail ?? true, drag: o.drag,
      });
    }
  }

  /** Blitz als Zickzack-Linie (Mittelpunkt-Verschiebung) mit Seitenästen */
  function makeBolt(x0, y0, x1, y1, rough, depth = 0) {
    let pts = [[x0, y0], [x1, y1]];
    let off = rough;
    for (let k = 0; k < 6; k++) {
      const next = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
        const mx = (ax + bx) / 2 + rnd(-off, off), my = (ay + by) / 2 + rnd(-off * 0.3, off * 0.3);
        next.push([mx, my], [bx, by]);
      }
      pts = next;
      off *= 0.55;
    }
    const segs = [pts];
    if (depth < 2) {
      for (let i = 4; i < pts.length - 6; i += 1) {
        if (Math.random() < 0.06) {
          const [bx, by] = pts[i];
          const len = rnd(8, 26) / (depth + 1);
          const a = Math.atan2(y1 - y0, x1 - x0) + rnd(-1.1, 1.1);
          segs.push(...makeBolt(bx, by, bx + Math.cos(a) * len, by + Math.sin(a) * len, rough * 0.35, depth + 1));
        }
      }
    }
    return segs;
  }

  // ------------------------------------------------------------------ öffentliche Effekte

  /** Zauberer wird ausgespielt: Blitz schlägt in die Karte ein, Funken spritzen. */
  function wizardStrike(el, pal = "storm") {
    if (!ctx || !el) return;
    resize();
    const t = toFx(el);
    const sx = t.x + rnd(-30, 30), sy = -4;
    const ty = t.y - t.h * 0.15;
    bolts.push({ segs: makeBolt(sx, sy, t.x, ty, 12), life: 0.85, max: 0.85, pal: PAL[pal], flick: 0 });
    // zweiter, dünnerer Nachblitz
    setTimeout(() => bolts.push({ segs: makeBolt(sx + rnd(-8, 8), sy, t.x + rnd(-2, 2), ty, 10), life: 0.5, max: 0.5, pal: PAL[pal], flick: 0 }), 120);
    burst(t.x, ty, 110, { pal, min: 0.5, max: 3.4, up: 1.4, g: 0.07, big: 0.3, life: 1.3 });
    rings.push({ x: t.x, y: t.y + t.h * 0.35, r: 2, vr: 1.6, life: 0.7, max: 0.7, pal: PAL[pal], flat: 0.35 });
    flash(0.22);
    shake(9, 420);
    start();
  }

  /** Zauberer gewinnt den Stich: goldene Explosion mit Schockwelle. */
  function wizardWin(el) {
    if (!ctx || !el) return;
    resize();
    const t = toFx(el);
    // dezent: ein Ring und ein Funkenkranz, kein Wackeln
    burst(t.x, t.y, 55, { pal: "magic", min: 0.6, max: 2.2, g: 0.02, big: 0.15, life: 0.9 });
    burst(t.x, t.y, 18, { pal: "gold", min: 0.3, max: 1.2, g: -0.01, life: 1 });
    rings.push({ x: t.x, y: t.y, r: 4, vr: 1.6, life: 0.55, max: 0.55, pal: PAL.magic, flat: 1 });
    start();
  }

  /** Narr: bunte Konfetti-Pixel, die kurz hochhüpfen und herunterfallen. */
  function jester(el) {
    if (!ctx || !el) return;
    resize();
    const t = toFx(el);
    burst(t.x, t.y - t.h * 0.3, 70, { pal: "jester", min: 0.5, max: 1.9, up: 1.8, g: 0.08, sx: 0.9, trail: false, life: 1.6, big: 0.5 });
    start();
  }

  const at = (el) => { resize(); return toFx(el); };

  /** Ansage getroffen: Goldmünzen-Fontäne (2×2-Münzen, die hochspringen und fallen) */
  function coins(el, n = 26) {
    if (!ctx || !el) return;
    const t = at(el);
    for (let i = 0; i < n; i++) spark(t.x + rnd(-4, 4), t.y, { vx: rnd(-1.4, 1.4), vy: rnd(-4.2, -2.4), g: 0.16, life: rnd(1, 1.6), pal: "gold", size: 2, drag: 0.995 });
    start();
  }

  /** Daneben: Rauchwolke, die langsam aufsteigt und zerfällt */
  function smoke(el, n = 30) {
    if (!ctx || !el) return;
    const t = at(el);
    for (let i = 0; i < n; i++) spark(t.x + rnd(-8, 8), t.y + rnd(-3, 3), { vx: rnd(-0.3, 0.3), vy: rnd(-0.9, -0.3), g: -0.004, life: rnd(1.2, 2.2), pal: "smoke", size: 2, drag: 0.97 });
    start();
  }

  /** Rundenstart: Partikel wirbeln spiralförmig in einen Punkt hinein (Portal) */
  function portal(el, pal = "magic") {
    if (!ctx || !el) return;
    const t = at(el);
    for (let i = 0; i < 90; i++) {
      const a = rnd(0, Math.PI * 2), r = rnd(18, 34);
      const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r * 0.75;
      // tangential + nach innen
      const vx = -Math.sin(a) * 1.1 - Math.cos(a) * 0.55, vy = (Math.cos(a) * 1.1 - Math.sin(a) * 0.55) * 0.75;
      spark(x, y, { vx, vy, g: 0, life: rnd(0.6, 1.1), pal, drag: 0.985, trail: true });
    }
    rings.push({ x: t.x, y: t.y, r: 30, vr: -0.9, life: 0.6, max: 0.6, pal: PAL[pal], flat: 0.75 });
    start();
  }

  /** Portal an einer Bühnen-Position (unabhängig davon, wo ein Element gerade hingleitet) */
  function portalAt(x, y, pal = "magic") {
    if (!ctx) return;
    resize();
    const fake = { getBoundingClientRect: () => {
      const s = stage.getBoundingClientRect(), k = s.width / W;
      return { left: s.left + (x - 40) * k, top: s.top + (y - 60) * k, width: 80 * k, height: 120 * k };
    } };
    portal(fake, pal);
  }

  /** Sieg: Feuerwerk – Raketen steigen auf und zerplatzen bunt */
  function fireworks(n = 5) {
    if (!ctx) return;
    resize();
    const pals = ["gold", "magic", "storm", "jester", "leaf", "fire"];
    for (let k = 0; k < n; k++) {
      setTimeout(() => {
        const x = rnd(low.width * 0.2, low.width * 0.8), y = rnd(low.height * 0.15, low.height * 0.4);
        const pal = pals[Math.floor(rnd(0, pals.length))];
        // Raketenspur
        spark(x, low.height * 0.7, { vx: 0, vy: -(low.height * 0.7 - y) / 30, g: 0, life: 0.5, pal: "gold", trail: true });
        setTimeout(() => { burst(x, y, 90, { pal, min: 0.5, max: 2.6, g: 0.03, big: 0.2, life: 1.4 }); start(); }, 480);
        start();
      }, k * 380);
    }
  }

  /** Elfen: Blätter, die sanft hin- und herschaukelnd fallen */
  function leaves(el, n = 22) {
    if (!ctx || !el) return;
    const t = at(el);
    for (let i = 0; i < n; i++) {
      const p = { vx: rnd(-1.6, 1.6), vy: rnd(-2.6, -1), g: 0.03, life: rnd(1.6, 2.4), pal: "leaf", size: 2, drag: 0.97 };
      spark(t.x + rnd(-6, 6), t.y, p);
      parts[parts.length - 1].wobble = rnd(0, 6);
    }
    start();
  }

  /** Zwerge: Schmiedefunken – schnelle Funken mit Schweif, die nach unten fallen */
  function forge(el, n = 60) {
    if (!ctx || !el) return;
    const t = at(el);
    burst(t.x, t.y, n, { pal: "fire", min: 1, max: 3.8, up: 1.6, g: 0.13, big: 0.1, life: 1, trail: true });
    start();
  }

  /** Riesen: Steinbrocken springen weg und prallen am Boden ab */
  function rocks(el, n = 18) {
    if (!ctx || !el) return;
    const t = at(el);
    for (let i = 0; i < n; i++) {
      spark(t.x + rnd(-6, 6), t.y + rnd(-6, 6), { vx: rnd(-2, 2), vy: rnd(-3, -1), g: 0.18, life: rnd(1.2, 1.8), pal: "stone", size: 2, drag: 0.99 });
      parts[parts.length - 1].floor = t.y + t.h * 0.5;
    }
    shake(4, 240);
    start();
  }

  /** Menschen: Lichtsäule von oben, Funkeln steigt auf */
  function beam(el) {
    if (!ctx || !el) return;
    const t = at(el);
    for (let y = 0; y < t.y; y += 1) {
      const w = 3 + (y / t.y) * 6;
      for (let i = 0; i < 2; i++) spark(t.x + rnd(-w, w), y, { vx: 0, vy: rnd(-0.2, 0.1), g: 0, life: rnd(0.3, 0.8), pal: "holy" });
    }
    burst(t.x, t.y, 30, { pal: "holy", min: 0.3, max: 1.4, up: 0.8, g: -0.01, life: 1.2 });
    start();
  }

  /** Pixel-Windspur: folgt fliegenden Karten und hinterlässt kurze Streifen */
  function windTrail(els, ms = 520, pal = "smoke") {
    if (!ctx || !els.length || reduced) return;
    resize();
    const t0 = performance.now();
    const last = els.map((e) => toFx(e));
    (function step() {
      const now = performance.now();
      els.forEach((e, i) => {
        if (!e.isConnected) return;
        const p = toFx(e);
        const dx = p.x - last[i].x, dy = p.y - last[i].y;
        if (Math.hypot(dx, dy) > 0.5) {
          for (let k = 0; k < 4; k++) {
            const f = Math.random();
            spark(last[i].x + dx * f + rnd(-p.w * 0.3, p.w * 0.3), last[i].y + dy * f + rnd(-p.h * 0.3, p.h * 0.3),
              { vx: -dx * 0.15 + rnd(-0.2, 0.2), vy: -dy * 0.15 + rnd(-0.2, 0.2), g: 0, life: rnd(0.25, 0.5), pal, trail: true, drag: 0.9 });
          }
        }
        last[i] = p;
      });
      start();
      if (now - t0 < ms) requestAnimationFrame(step);
    })();
  }

  /** Kleine Funkenwolke (Stich gewonnen, Punkte, Austeilen) */
  function puff(el, pal = "gold", n = 24) {
    if (!ctx || !el) return;
    resize();
    const t = toFx(el);
    burst(t.x, t.y, Math.round(n), { pal, min: 0.4, max: 2.2, up: 0.6, g: 0.05, big: 0.35, life: 0.9 });
    start();
  }

  /** Kleiner Funke (z. B. glimmende Zauberer-Karten auf der Hand) */
  function ember(el, pal = "magic") {
    if (!ctx || !el || reduced) return;
    resize();
    const t = toFx(el);
    spark(t.x + rnd(-t.w / 2, t.w / 2), t.y + rnd(-t.h / 2, t.h / 3), { vx: rnd(-0.15, 0.15), vy: rnd(-0.9, -0.4), g: -0.004, life: rnd(0.7, 1.4), pal, drag: 0.99 });
    start();
  }

  function flash(a) {
    if (reduced) return;
    const f = document.createElement("div");
    f.style.cssText = "position:absolute;inset:0;z-index:119;pointer-events:none;background:radial-gradient(ellipse at 50% 40%, rgba(220,235,255,.9), rgba(120,100,255,.35) 60%, transparent);";
    stage.appendChild(f);
    f.animate([{ opacity: a * 3 }, { opacity: 0 }], { duration: 260, easing: "ease-out" }).finished.then(() => f.remove(), () => f.remove());
  }

  function shake(px, ms) {
    if (reduced || !stage.animate) return;
    const k = [];
    for (let i = 0; i < 7; i++) { const f = 1 - i / 7; k.push({ translate: `${rnd(-px, px) * f}px ${rnd(-px, px) * f}px` }); }
    k.push({ translate: "0px 0px" });
    stage.animate(k, { duration: ms, easing: "linear" });
  }

  // ------------------------------------------------------------------ Zeichnen

  /** Pixel setzen, wenn er beim aktuellen Alter laut Muster noch sichtbar ist */
  function dot(x, y, fade, color) {
    const ix = Math.round(x), iy = Math.round(y);
    if (fade < BAYER[(iy & 3) * 4 + (ix & 3)]) return;
    lctx.fillStyle = color;
    lctx.fillRect(ix, iy, 1, 1);
  }
  const ramp = (pal, f) => pal[Math.max(0, Math.min(pal.length - 1, Math.floor(f * (pal.length - 0.01))))];

  function line(x0, y0, x1, y1, fade, color) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (let guard = 0; guard < 400; guard++) {
      dot(x0, y0, fade, color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
    last = now;
    const step = dt * 60;
    lctx.clearRect(0, 0, low.width, low.height);

    // Partikel
    parts = parts.filter((p) => (p.life -= dt) > 0);
    for (const p of parts) {
      p.px = p.x; p.py = p.y;
      p.vx *= Math.pow(p.drag, step); p.vy = p.vy * Math.pow(p.drag, step) + p.g * step;
      if (p.wobble !== undefined) { p.wobble += 0.12 * step; p.vx += Math.sin(p.wobble) * 0.06 * step; }
      p.x += p.vx * step; p.y += p.vy * step;
      if (p.floor !== undefined && p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.45; p.vx *= 0.7; }
      const f = p.life / p.max;               // 1 = neu, 0 = weg
      const col = ramp(p.pal, f * 0.85 + 0.15);
      if (p.trail && Math.hypot(p.vx, p.vy) > 0.6) line(p.px, p.py, p.x, p.y, f, ramp(p.pal, f * 0.6));
      dot(p.x, p.y, Math.min(1, f * 1.6), col);
      if (p.size > 1) { dot(p.x + 1, p.y, f, col); dot(p.x, p.y + 1, f, col); dot(p.x + 1, p.y + 1, f, col); }
    }

    // Blitze: dicker farbiger Rand, weißer Kern, flackert
    bolts = bolts.filter((b) => (b.life -= dt) > 0);
    for (const b of bolts) {
      const f = b.life / b.max;
      b.flick = (b.flick + 1) % 4;
      if (b.flick === 3 && f < 0.7) continue;
      for (const seg of b.segs) {
        for (let i = 0; i < seg.length - 1; i++) {
          const [ax, ay] = seg[i], [bx, by] = seg[i + 1];
          line(ax + 1, ay, bx + 1, by, f, b.pal[2]);
          line(ax - 1, ay, bx - 1, by, f, b.pal[3]);
          line(ax, ay, bx, by, Math.min(1, f * 1.5), b.pal[5]);
        }
      }
    }

    // Schockwellen-Ringe
    rings = rings.filter((r) => (r.life -= dt) > 0);
    for (const r of rings) {
      r.r += r.vr * step;
      const f = r.life / r.max;
      const col = ramp(r.pal, f);
      const n = Math.max(12, Math.round(r.r * 6));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        dot(r.x + Math.cos(a) * r.r, r.y + Math.sin(a) * r.r * r.flat, f, col);
      }
    }

    // auf die Bühne: scharf + weicher Leuchtschein
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.8;
    ctx.filter = "blur(14px)";
    ctx.drawImage(low, 0, 0, low.width * PX, low.height * PX);
    ctx.filter = "none";
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(low, 0, 0, low.width * PX, low.height * PX);

    if (parts.length || bolts.length || rings.length) requestAnimationFrame(frame);
    else { running = false; ctx.clearRect(0, 0, W, H); }
  }

  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  root.FX = { init, resize, windTrail, portalAt, wizardStrike, wizardWin, jester, ember, puff, coins, smoke, portal, fireworks, leaves, forge, rocks, beam, burst, PAL };
})(window);
