/* Wizard – Portal-Übergang vom Startbildschirm in die Runde, als wirbelnde Galaxie.
 *
 * 1. In der Bildschirmmitte dreht sich eine Galaxie auf (heller Kern, zwei Spiralarme, Sterne, ausfransender Rand),
 *    das Startmenü wird hineingesogen.
 * 2. Sie wächst, bis sie den ganzen Bildschirm füllt – darunter wird der Startbildschirm geschlossen.
 * 3. In der Mitte öffnet sich ein ausfransendes Loch, das den Spieltisch freigibt.
 * 4. Erst wenn alles vorbei ist (plus kurze Pause), startet die Runde (Austeilen, Trumpf).
 * Weiche Übergänge entstehen durch Bayer-Dithering der Deckkraft – bleibt also Pixel-Art.
 */
(function (root) {
  "use strict";
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const RAMP = ["#0b0a12", "#16132a", "#221c3e", "#2f2757", "#3e3473", "#574a9a", "#7d6fc6", "#b3a6ea", "#f4ead2", "#ffffff"].map(hex);
  const GOLD = hex("#ffe08a");
  const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const T1 = 750, T2 = 1250, T3 = 2050, PAUSE = 450;   // Aufdrehen · Füllen · Freigeben · Pause (ms)

  let busy = false;
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeIn = (t) => t * t * t;
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

  /** onCovered: Bildschirm ist voll (Startmenü schließen); onDone: Übergang ganz fertig (Runde starten) */
  function open(onDone, onCovered) {
    if (busy) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { if (onCovered) onCovered(); onDone(); return; }
    busy = true;
    const W = innerWidth, H = innerHeight;
    const px = Math.max(3, Math.round(Math.min(W, H) / 200));
    const w = Math.ceil(W / px), h = Math.ceil(H / px);
    const cv = document.createElement("canvas");
    cv.id = "portalfx";
    cv.width = w; cv.height = h;
    document.body.appendChild(cv);
    const ctx = cv.getContext("2d");
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const cx = w / 2, cy = h / 2;
    const diag = Math.hypot(cx, cy);
    const rOpen = Math.min(w, h) * 0.4;
    const panel = document.querySelector("#overlay .panel");
    if (panel) panel.classList.add("into-portal");
    const ui = document.querySelector("#overlay");
    if (ui) ui.style.pointerEvents = "none";
    if (root.Snd) { try { root.Snd.init(); root.Snd.play("wizard"); } catch (e) { /* ohne Ton */ } }
    let covered = false, done = false;
    const t0 = performance.now();
    const cover = () => {
      if (covered) return;
      covered = true;
      if (ui) ui.style.pointerEvents = "";
      document.body.classList.add("pregame");
      try { if (onCovered) onCovered(); } catch (e) { console.error(e); }
    };
    const finish = () => {
      if (done) return;
      done = true;
      cover();
      cv.remove();
      if (panel) panel.classList.remove("into-portal");
      setTimeout(() => {
        busy = false;
        document.body.classList.remove("pregame");
        root.__enterT0 = performance.now();
        document.body.classList.add("enter");          // Leiste, Plätze und Knöpfe nacheinander einblenden
        setTimeout(() => document.body.classList.remove("enter"), 2000);
        try { onDone(); } catch (e) { console.error(e); }
      }, PAUSE);
    };
    // Sicherheitsnetz, falls der Tab im Hintergrund keine Animationsframes bekommt
    setTimeout(finish, T3 + 1500);

    function frame(now) {
      if (done) return;
      const t = now - t0;
      let R, hole = -1e9;
      if (t < T1) R = rOpen * easeOut(t / T1);
      else if (t < T2) R = rOpen + (diag * 1.9 - rOpen) * easeIn((t - T1) / (T2 - T1));
      else {
        R = diag * 4;
        cover();
        hole = diag * 1.35 * easeOut(clamp01((t - T2) / (T3 - T2)));
      }
      const spin = t / 1000;
      const Rs = Math.max(4, Math.min(R, diag * 1.2));    // Maßstab für Kern und Arme
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          const dx = x + 0.5 - cx, dy = (y + 0.5 - cy) * 1.15;
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          // ausfransender Rand: Radius schwankt mit dem Winkel und der Zeit
          const fr = Math.sin(ang * 5 + spin * 2.3) * 0.5 + Math.sin(ang * 9 - spin * 3.1) * 0.3 + Math.sin(ang * 17 + dist * 0.2) * 0.2;
          const edgeW = Math.max(3, R * 0.32);
          let alpha = clamp01((R - dist + fr * R * 0.12) / edgeW);
          if (hole > -1e8) alpha *= clamp01((dist - hole + fr * Math.max(6, hole * 0.15)) / Math.max(4, hole * 0.3 + 4));
          const th = BAY[(y & 3) * 4 + (x & 3)];
          if (alpha <= th) { d[o + 3] = 0; continue; }
          // Galaxie: heller Kern + zwei Spiralarme, die sich nach außen aufwickeln
          const rr = dist / Rs;
          const core = Math.exp(-rr * 5.5);
          const armA = ang - Math.log(1 + rr * 6) * 1.9 + spin * 2.2;
          const arm = Math.pow(0.5 + 0.5 * Math.cos(2 * armA), 3) * Math.exp(-rr * 1.1);
          const dust = (hash(Math.floor(x / 2), Math.floor(y / 2)) - 0.5) * 0.12;
          let v = 0.16 + core * 1.1 + arm * 0.62 + dust;
          // Rand leuchtet leicht lila
          if (alpha < 0.55) v += 0.12;
          let c;
          if (hash(x, y) > 0.985 && ((x + y + Math.floor(spin * 8)) % 5)) c = Math.random() < 0.3 ? GOLD : RAMP[9];   // funkelnde Sterne
          else {
            const f = Math.max(0, Math.min(RAMP.length - 1.001, v * (RAMP.length - 1) + (th - 0.5) * 0.9));
            c = RAMP[Math.floor(f)];
          }
          d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      if (t < T3) requestAnimationFrame(frame);
      else finish();
    }
    requestAnimationFrame(frame);
  }

  root.Portal = { open, get busy() { return busy; } };
})(window);
