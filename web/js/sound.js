/* Wizard – Klang: Soundeffekte + interaktive Musik (alles per WebAudio erzeugt, keine Dateien).
 *
 * Sound.play(name)       Effekt (card, deal, tick, trick, mytrick, wizard, jester, good, bad, fanfare, err, magic, stamp)
 * Music.setState({...})  Spielzustand → Musik reagiert (Runde, Spannung, du bist dran, Training, dunkel, Menü)
 * Music.cardPlayed(c)    gespielte Karte erklingt als Ton im Takt (Wert = Tonhöhe, Farbe = Klangfarbe)
 * Music.sting(name)      kurzer Einwurf auf dem nächsten Schlag (wizard, mytrick, trick, hit, miss, win, end)
 *
 * Musik: eigener Chiptune-Track, „mystische Taverne“, 96 BPM, Grundton D. Dieselbe Melodie in Dur (auf Kurs)
 * oder Moll (knapp/verloren/dunkel). Mit jeder Runde kommen Spuren dazu: Pad+Bass → Arpeggio → Schlagzeug → Melodie,
 * letzte Runde zusätzlich Gegenstimme. Knapp: Herzschlag-Bass. Verloren: gedämpft (Tiefpass). Du bist dran: Shaker.
 */
(function (root) {
  "use strict";
  const A = { ctx: null, master: null, sfxBus: null, musicBus: null, verb: null, lp: null };

  function init() {
    if (A.ctx) return A.ctx;
    try { A.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
    const c = A.ctx;
    A.master = c.createDynamicsCompressor();
    A.master.threshold.value = -14; A.master.ratio.value = 3; A.master.connect(c.destination);
    // Hall: selbst erzeugte Impulsantwort (abklingendes Rauschen)
    A.verb = c.createConvolver();
    const len = Math.floor(c.sampleRate * 1.8), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    A.verb.buffer = ir;
    const vg = c.createGain(); vg.gain.value = 0.32; A.verb.connect(vg); vg.connect(A.master);
    A.sfxBus = c.createGain(); A.sfxBus.gain.value = 1; A.sfxBus.connect(A.master);
    A.lp = c.createBiquadFilter(); A.lp.type = "lowpass"; A.lp.frequency.value = 16000; A.lp.Q.value = 0.4;
    A.musicBus = c.createGain(); A.musicBus.gain.value = 0; A.lp.connect(A.musicBus); A.musicBus.connect(A.master);
    document.addEventListener("visibilitychange", () => {
      if (!A.ctx) return;
      if (document.hidden) A.ctx.suspend(); else if (Sound.on || Music.on) A.ctx.resume();
    });
    return c;
  }
  function wake() {
    if (!init()) return null;
    if (A.ctx.state === "suspended" && !document.hidden) A.ctx.resume();
    return A.ctx;
  }

  // ------------------------------------------------------------------ Bausteine
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let noiseBuf = null;
  function noiseBuffer() {
    if (noiseBuf) return noiseBuf;
    const c = A.ctx, b = c.createBuffer(1, c.sampleRate * 1, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return (noiseBuf = b);
  }
  /** Ton mit Hüllkurve. env: [Anschlag, Abklingen auf sustain, sustain, Ausklingen] */
  function osc(dest, t, f, dur, { type = "triangle", vol = 0.1, a = 0.005, d = 0.08, s = 0.6, r = 0.12, f1 = null, glide = null, verb = 0, detune = 0, vib = 0 } = {}) {
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + (glide || dur));
    if (vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 5.2; lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + r + 0.05); }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * s), t + a + d);
    g.gain.setValueAtTime(Math.max(0.0002, vol * s), t + Math.max(a + d, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + d, dur) + r);
    o.connect(g); g.connect(dest);
    if (verb) { const sg = c.createGain(); sg.gain.value = verb; g.connect(sg); sg.connect(A.verb); }
    o.start(t); o.stop(t + Math.max(a + d, dur) + r + 0.05);
    return o;
  }
  function noise(dest, t, dur, { vol = 0.15, type = "bandpass", f = 2500, f1 = null, q = 1, a = 0.002, verb = 0, am = 0 } = {}) {
    const c = A.ctx, src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noiseBuffer(); src.loop = true;
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (am) { // Lautstärke-Pulse (z. B. Mischen)
      const l = c.createOscillator(), lg = c.createGain(), mg = c.createGain();
      l.frequency.value = am; lg.gain.value = 0.5; mg.gain.value = 0.5;
      l.connect(lg); lg.connect(mg.gain); g.connect(mg); mg.connect(dest);
      l.start(t); l.stop(t + dur + 0.05);
    } else g.connect(dest);
    src.connect(fl); fl.connect(g);
    if (verb) { const sg = c.createGain(); sg.gain.value = verb; g.connect(sg); sg.connect(A.verb); }
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ------------------------------------------------------------------ Effekte (in D, passend zur Musik)
  const D = 62; // D4
  const SFX = {
    card(t, o) {
      const v = o.quiet ? 0.5 : 1;
      noise(A.sfxBus, t, 0.05, { vol: 0.32 * v, f: rnd(2600, 3800), q: 0.9 });          // Papier-Snap
      noise(A.sfxBus, t + 0.004, 0.09, { vol: 0.12 * v, type: "lowpass", f: 900 });
      osc(A.sfxBus, t, rnd(150, 175), 0.03, { type: "sine", vol: 0.22 * v, d: 0.03, s: 0.2, r: 0.04, f1: 70, glide: 0.06 }); // Klopf auf den Tisch
    },
    deal(t) {
      noise(A.sfxBus, t, 0.42, { vol: 0.16, f: 3000, q: 0.6, am: 28 });                 // Mischen (Riffle)
      for (let i = 0; i < 4; i++) SFX.card(t + 0.45 + i * 0.075, { quiet: true });
    },
    tick(t) {
      osc(A.sfxBus, t, 1250, 0.012, { type: "sine", vol: 0.09, d: 0.012, s: 0.1, r: 0.03, f1: 700, glide: 0.03 }); // Holz-Klick
      noise(A.sfxBus, t, 0.02, { vol: 0.06, f: 4200, q: 2 });
    },
    trick(t) { noise(A.sfxBus, t, 0.32, { vol: 0.09, f: 700, f1: 2600, q: 0.8, a: 0.06 }); },
    mytrick(t) {
      noise(A.sfxBus, t, 0.3, { vol: 0.1, f: 800, f1: 3200, q: 0.8, a: 0.05 });
      [D + 24, D + 31].forEach((m, i) => bell(A.sfxBus, t + 0.12 + i * 0.07, mtof(m), 0.05));
    },
    wizard(t) {
      [0, 7, 12, 16, 19, 24].forEach((iv, i) => bell(A.sfxBus, t + i * 0.045, mtof(D + 12 + iv), 0.045, 0.5));
      noise(A.sfxBus, t, 0.9, { vol: 0.05, type: "highpass", f: 6000, a: 0.2, verb: 0.6 });
    },
    jester(t) {
      osc(A.sfxBus, t, 330, 0.32, { type: "square", vol: 0.045, d: 0.05, s: 0.7, r: 0.08, f1: 110, glide: 0.32, vib: 18 });
      osc(A.sfxBus, t + 0.02, 660, 0.06, { type: "triangle", vol: 0.05, d: 0.05, s: 0.1, r: 0.05 });
    },
    good(t) { [0, 4, 7, 12].forEach((iv, i) => osc(A.sfxBus, t + i * 0.09, mtof(D + 12 + iv), 0.16, { type: "triangle", vol: 0.1, d: 0.06, s: 0.5, r: 0.2, verb: 0.4 })); },
    bad(t) { [7, 3, 0].forEach((iv, i) => osc(A.sfxBus, t + i * 0.15, mtof(D + iv), 0.22, { type: "triangle", vol: 0.1, d: 0.08, s: 0.5, r: 0.25, verb: 0.3 })); },
    fanfare(t) {
      const seq = [[0, 0.12], [7, 0.12], [12, 0.12], [16, 0.24], [12, 0.12], [16, 0.12], [19, 0.6]];
      let at = 0;
      for (const [iv, d] of seq) { osc(A.sfxBus, t + at, mtof(D + 12 + iv), d, { type: "square", vol: 0.05, d: 0.04, s: 0.7, r: 0.15, verb: 0.4 }); osc(A.sfxBus, t + at, mtof(D + iv), d, { type: "triangle", vol: 0.08, d: 0.04, s: 0.7, r: 0.15 }); at += d; }
    },
    err(t) { osc(A.sfxBus, t, 140, 0.16, { type: "sawtooth", vol: 0.05, d: 0.05, s: 0.6, r: 0.06, f1: 110 }); },
    magic(t) {
      noise(A.sfxBus, t, 0.7, { vol: 0.12, f: 400, f1: 5000, q: 0.7, a: 0.25, verb: 0.5 });   // Swoosh
      [0, 4, 7, 11, 14, 19].forEach((iv, i) => bell(A.sfxBus, t + 0.2 + i * 0.06, mtof(D + 12 + iv), 0.04, 0.6));
    },
    stamp(t) {
      osc(A.sfxBus, t, 120, 0.12, { type: "sine", vol: 0.35, d: 0.1, s: 0.2, r: 0.08, f1: 60 });
      noise(A.sfxBus, t, 0.06, { vol: 0.22, type: "lowpass", f: 700 });
    },
  };
  function bell(dest, t, f, vol = 0.05, verb = 0.35) {
    osc(dest, t, f, 0.02, { type: "sine", vol, d: 0.5, s: 0.0005, r: 0.4, verb });
    osc(dest, t, f * 2.76, 0.02, { type: "sine", vol: vol * 0.35, d: 0.18, s: 0.001, r: 0.15, verb });
  }

  const Sound = {
    on: true,
    init: wake,
    /** Mitschnitt (z. B. Hörprobe auf der Testseite): MediaStream des Gesamtklangs */
    tap() { if (!wake()) return null; const d = A.ctx.createMediaStreamDestination(); A.master.connect(d); return d.stream; },
    get ctx() { return A.ctx; },
    play(name) {
      if (!this.on || !wake()) return;
      const mus = Music.playing();
      // musikalische Effekte übernimmt die Musik im Takt, wenn sie läuft
      if (mus) {
        const only = { good: "hit", bad: "miss", fanfare: "win", wizard: "wizard" }[name];
        if (only) { Music.sting(only); return; }
        if (name === "trick" || name === "mytrick") Music.sting(name);
      }
      const f = SFX[name];
      if (f) f(A.ctx.currentTime + 0.005, { quiet: mus });
    },
  };

  // ------------------------------------------------------------------ Musik
  const BPM = 96, STEP = 60 / BPM / 4; // 16tel
  const SCALES = { dur: [0, 2, 4, 5, 7, 9, 11], moll: [0, 2, 3, 5, 7, 8, 10] };
  // Abschnitte: je Takt Akkord-Stufe (0 = I) und Melodie in Achteln (Tonstufen über D5, "." = Pause, "-" = halten)
  const SONG = [
    // A
    [0, "4 - 2 4 7 - 4 -"], [4, "6 - 4 - 8 - 6 5"], [5, "5 - 7 - 9 - 7 -"], [3, "7 - 5 - 3 - - -"],
    [0, "4 - 2 4 7 - 9 -"], [4, "8 - 6 - 4 - 6 -"], [3, "5 - 3 - 5 7 5 3"], [4, "4 - - - 1 - - -"],
    // A'
    [0, "4 - 2 4 7 - 4 -"], [4, "6 - 4 - 8 - 6 5"], [5, "5 - 7 - 9 - 7 -"], [3, "7 - 5 - 3 - - -"],
    [3, "3 - 5 - 7 - 5 -"], [4, "4 - 6 - 8 - 6 -"], [0, "7 - 4 - 2 - 4 -"], [0, "0 - - - . . . ."],
    // B
    [5, "9 - 7 - 5 - 7 9"], [3, "10 - 9 - 7 - 5 -"], [0, "9 - 7 - 4 - 7 -"], [4, "8 - - 6 4 - 1 -"],
    [5, "9 - 7 - 5 - 7 9"], [3, "10 - 12 - 10 - 9 7"], [4, "8 - 6 - 8 - 11 -"], [4, "11 - - - . . . ."],
    // Brücke
    [3, "3 - - 5 - - 7 -"], [4, "8 - - 6 - - 4 -"], [2, "4 - 6 - 9 - 6 -"], [5, "5 - - - 4 - 2 -"],
  ].map(([ch, mel]) => ({ ch, mel: mel.split(" ") }));

  const LAYERS = ["pad", "bass", "arp", "perc", "mel", "counter", "heart", "shaker", "cards"];
  const M = {
    on: true, vol: 0.55, started: false, timer: null, step: 0, next: 0, gains: {},
    st: { menu: true, round: 1, rounds: 15, tension: "ok", myTurn: false, training: false, dark: false },
    mode: "dur", duck: 1,
  };

  function deg(scale, d, base) {
    const o = Math.floor(d / 7), i = ((d % 7) + 7) % 7;
    return base + 12 * o + scale[i];
  }
  function chordMidis(scale, root, base) { return [0, 2, 4].map((k) => deg(scale, root + k, base)); }

  function targets() {
    const s = M.st, g = {};
    LAYERS.forEach((l) => (g[l] = 0));
    g.cards = 1;
    if (s.menu) { g.pad = 0.8; g.arp = 0.45; g.bass = 0.35; return g; }
    const prog = s.rounds > 1 ? (s.round - 1) / (s.rounds - 1) : 1;
    g.pad = 0.75; g.bass = 0.8;
    if (prog >= 0.2) g.arp = 0.6;
    if (prog >= 0.45) g.perc = 0.75;
    if (prog >= 0.7) g.mel = 0.8;
    if (s.round >= s.rounds) { g.mel = 1; g.counter = 0.6; g.perc = 1; g.arp = 0.75; }
    if (s.tension === "tight") { g.heart = 1; g.mel *= 0.7; }
    if (s.tension === "lost") { g.arp = 0; g.perc = 0; g.mel = 0; g.counter = 0; g.pad = 0.7; g.bass = 0.6; }
    if (s.myTurn && s.tension !== "lost") g.shaker = 0.6;
    return g;
  }
  function applyTargets(t, setMode = true) {
    const g = targets();
    for (const l of LAYERS) M.gains[l].gain.setTargetAtTime(g[l], t, 0.6);
    const s = M.st;
    A.lp.frequency.setTargetAtTime(s.tension === "lost" ? 700 : s.dark && !s.training ? 5000 : 16000, t, 0.5);
    if (setMode) M.mode = s.training && s.tension === "ok" ? "dur" : s.tension !== "ok" || s.dark ? "moll" : "dur"; // Tongeschlecht nur am Taktanfang
  }

  function scheduleStep(i, t) {
    const bar = Math.floor(i / 16), pos = i % 16;
    const sec = SONG[bar % SONG.length];
    const sc = SCALES[M.mode];
    const G = M.gains;
    if (pos === 0) applyTargets(t);
    const chord = chordMidis(sc, sec.ch, D - 12); // D3-Lage
    const bright = M.st.training;
    // Pad: Akkord über den ganzen Takt
    if (pos === 0) chord.forEach((m, k) => osc(G.pad, t, mtof(m + 12), STEP * 15, { type: bright ? "square" : "triangle", vol: bright ? 0.018 : 0.04, a: 0.35, d: 0.4, s: 0.8, r: 0.6, verb: 0.35, detune: k * 4 - 4 }));
    // Bass: Grundton auf 1, Quinte auf 2+, Grundton auf 3
    if (pos === 0 || pos === 6 || pos === 8 || pos === 14) {
      const m = pos === 6 || pos === 14 ? chord[2] - 12 : chord[0] - 12;
      osc(G.bass, t, mtof(m), STEP * (pos === 0 || pos === 8 ? 3.5 : 1.5), { type: "triangle", vol: 0.18, d: 0.08, s: 0.7, r: 0.08 });
    }
    // Herzschlag (knapp): tief, „bumm-bumm“ auf jedem Schlag
    if (pos % 4 === 0) {
      osc(G.heart, t, 58, 0.09, { type: "sine", vol: 0.42, d: 0.08, s: 0.2, r: 0.06, f1: 40 });
      if (pos % 8 === 0) osc(G.heart, t + STEP * 1.1, 54, 0.07, { type: "sine", vol: 0.3, d: 0.06, s: 0.2, r: 0.05, f1: 38 });
    }
    // Arpeggio: 16tel durch die Akkordtöne
    { const pat = [0, 1, 2, 3, 2, 1]; const k = pat[pos % pat.length]; const m = k === 3 ? chord[0] + 24 : chord[k] + 12;
      osc(G.arp, t, mtof(m + 12), STEP * 0.8, { type: "square", vol: 0.016, d: 0.05, s: 0.3, r: 0.05, verb: 0.2 }); }
    // Schlagzeug: Kick 1 und 3, Snare 2 und 4, Hi-Hat auf Achteln
    if (pos === 0 || pos === 8 || pos === 10) osc(G.perc, t, 110, 0.06, { type: "sine", vol: 0.32, d: 0.06, s: 0.2, r: 0.05, f1: 45 });
    if (pos === 4 || pos === 12) noise(G.perc, t, 0.12, { vol: 0.09, f: 1800, q: 0.7 });
    if (pos % 2 === 0) noise(G.perc, t, 0.03, { vol: pos % 4 === 2 ? 0.05 : 0.03, type: "highpass", f: 7000 });
    // Shaker (du bist dran)
    noise(G.shaker, t, 0.04, { vol: pos % 2 ? 0.025 : 0.04, type: "highpass", f: 5500 });
    // Melodie (Achtel) + Gegenstimme (letzte Runde)
    if (pos % 2 === 0) {
      const tok = sec.mel[pos / 2];
      if (tok !== "." && tok !== "-") {
        let len = 1;
        while (pos / 2 + len < 8 && sec.mel[pos / 2 + len] === "-") len++;
        const m = deg(sc, +tok, D + 12);
        osc(G.mel, t, mtof(m), STEP * 2 * len - 0.03, { type: bright ? "triangle" : "square", vol: bright ? 0.07 : 0.035, a: 0.01, d: 0.1, s: 0.65, r: 0.1, verb: 0.3, vib: len > 1 ? 4 : 0 });
        osc(G.counter, t + STEP, mtof(deg(sc, +tok - 2, D)), STEP * 2 * len - 0.03, { type: "triangle", vol: 0.06, d: 0.1, s: 0.6, r: 0.1 });
      }
    }
    M.curChord = chord; M.curScale = sc;
  }

  function tick() {
    const c = A.ctx;
    if (!c) return;
    while (M.next < c.currentTime + 0.14) {
      scheduleStep(M.step, M.next);
      M.step++;
      M.next += STEP;
    }
  }
  /** nächster Rasterpunkt (div = 16tel je Raster: 2 = Achtel, 4 = Viertel) */
  function quant(div) {
    const c = A.ctx, now = c.currentTime + 0.03;
    const startStep = M.step - Math.round((M.next - now) / STEP);
    let s = Math.ceil(Math.max(startStep, 0) / div) * div;
    let t = M.next - (M.step - s) * STEP;
    while (t < now) { s += div; t += div * STEP; }
    return t;
  }

  function start() {
    if (!M.on || !wake()) return;
    const c = A.ctx;
    if (!M.started) {
      for (const l of LAYERS) { const g = c.createGain(); g.gain.value = 0; g.connect(A.lp); M.gains[l] = g; }
      M.started = true;
      M.step = 0; M.next = c.currentTime + 0.1;
      applyTargets(c.currentTime);
    }
    A.musicBus.gain.setTargetAtTime(M.vol * M.duck, c.currentTime, 0.4);
    if (M.next < c.currentTime) M.next = c.currentTime + 0.05; // nach einer Pause nicht alles Verpasste auf einmal spielen
    if (!M.timer) M.timer = setInterval(tick, 25);
  }
  function stop() {
    if (M.timer) { clearInterval(M.timer); M.timer = null; }
    if (A.ctx) A.musicBus.gain.setTargetAtTime(0, A.ctx.currentTime, 0.2);
  }
  function duck(amount = 0.45, secs = 1.4) {
    if (!A.ctx || !M.timer) return;
    const t = A.ctx.currentTime, g = A.musicBus.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(M.vol * amount, t, 0.05);
    g.setTargetAtTime(M.vol, t + secs, 0.5);
  }

  // Kartentöne: Wert → Tonstufe, Farbe → Klangfarbe
  const SUIT_VOICE = [
    (d, t, f) => bell(d, t, f, 0.06, 0.4),                                                        // Blau: Glocke
    (d, t, f) => osc(d, t, f, 0.32, { type: "sine", vol: 0.09, a: 0.04, d: 0.1, s: 0.7, r: 0.25, vib: 5, verb: 0.35 }), // Grün: Flöte
    (d, t, f) => osc(d, t, f, 0.16, { type: "square", vol: 0.04, d: 0.06, s: 0.5, r: 0.12, verb: 0.2 }),            // Rot: Puls
    (d, t, f) => { osc(d, t, f, 0.02, { type: "triangle", vol: 0.12, d: 0.25, s: 0.01, r: 0.2, verb: 0.3 }); osc(d, t, f * 2, 0.02, { type: "sine", vol: 0.03, d: 0.1, s: 0.01, r: 0.1 }); }, // Gelb: Harfe
  ];
  function cardPlayed(c) {
    if (!Music.playing()) return false;
    const t = quant(2), G = M.gains, sc = M.curScale || SCALES.dur;
    if (c >= 52 && c < 56) { // Zauberer: voller Akkord mit Funkeln
      (M.curChord || [50, 54, 57]).forEach((m, i) => bell(G.cards, t + i * 0.035, mtof(m + 24), 0.05, 0.6));
      noise(G.cards, t, 0.7, { vol: 0.04, type: "highpass", f: 6500, a: 0.15, verb: 0.6 });
    } else if (c >= 56) { // Narr: schiefer Rutsch nach unten
      osc(G.cards, t, mtof(D + 7) * 1.03, 0.3, { type: "square", vol: 0.04, d: 0.05, s: 0.7, r: 0.08, f1: mtof(D - 2), glide: 0.3, vib: 12 });
    } else {
      const v = (c % 13) + 1, s = Math.floor(c / 13);
      SUIT_VOICE[s](G.cards, t, mtof(deg(sc, v - 1, D + 7)));
    }
    return true;
  }
  function sting(name) {
    if (!Music.playing()) return;
    const G = M.gains, sc = M.curScale || SCALES.dur;
    const t = quant(4);
    const n = (d, at, len, o = {}) => osc(G.cards, t + at, mtof(deg(o.sc || sc, d, D + 12)), len, { type: "triangle", vol: 0.1, d: 0.06, s: 0.6, r: 0.2, verb: 0.4, ...o });
    duck(0.5, name === "win" ? 3 : 1.4);
    switch (name) {
      case "wizard": (M.curChord || [50, 54, 57]).forEach((m, i) => osc(G.cards, t, mtof(m + 12), 1.2, { type: "triangle", vol: 0.06, a: 0.35, d: 0.3, s: 0.7, r: 0.6, verb: 0.6, detune: i * 6 })); break;
      case "mytrick": [4, 6, 7].forEach((d, i) => n(d, i * STEP * 1, STEP * 1.5)); break;
      case "trick": [4, 2].forEach((d, i) => n(d, i * STEP * 2, STEP * 2, { vol: 0.05 })); break;
      case "hit": [[3, 0], [4, 1], [7, 2]].forEach(([d, i]) => n(d, i * STEP * 2, STEP * 2.2, { sc: SCALES.dur })); n(9, STEP * 4, STEP * 6, { sc: SCALES.dur, type: "square", vol: 0.05 }); break;
      case "miss": [[5, 0], [3, 1], [0, 2]].forEach(([d, i]) => n(d, i * STEP * 3, STEP * 3.2, { sc: SCALES.moll })); break;
      case "win": [0, 4, 7, 9, 11, 14].forEach((d, i) => n(d, i * STEP * 1.5, i === 5 ? STEP * 10 : STEP * 1.6, { sc: SCALES.dur, type: "square", vol: 0.06 })); break;
      case "end": [7, 4, 2, 0].forEach((d, i) => n(d, i * STEP * 3, STEP * 3.5, { sc: SCALES.moll, vol: 0.07 })); break;
    }
  }

  const Music = {
    get on() { return M.on; },
    set on(v) { M.on = !!v; if (M.on) { if (A.ctx) start(); } else stop(); }, // Start erst nach einer Berührung (iOS)
    get vol() { return M.vol; },
    set vol(v) { M.vol = v; if (A.ctx && M.timer) A.musicBus.gain.setTargetAtTime(v, A.ctx.currentTime, 0.2); },
    start, stop, cardPlayed, sting,
    playing: () => !!(M.on && M.timer && A.ctx && A.ctx.state === "running"),
    setState(s) {
      const before = JSON.stringify(M.st);
      Object.assign(M.st, s);
      if (JSON.stringify(M.st) === before) return;
      if (A.ctx && M.started && (s.menu !== undefined || s.tension !== undefined)) {
        // Spannung/Menü sofort, nicht erst am Taktanfang
        applyTargets(A.ctx.currentTime, false);
      }
    },
    get state() { return { ...M.st, mode: M.mode, step: M.step }; },
  };

  root.Sound = Sound;
  root.Music = Music;
})(window);
