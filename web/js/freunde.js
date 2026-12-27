/* Mit Freunden spielen: Raum öffnen, Code oder Link teilen, Warteraum, Verbindung zum Server.
 * Gemeinsam für Wizard und Kuhhandel. Original: Spiele-Server/browser/freunde.js („npm run verteile“ kopiert es in beide Spiele).
 * Das Spiel selbst steckt in einem Adapter A: starte(s, cfg), stand(s), schritte(liste), leute(sitze), imEnde(), start(), overlay(html) … */
(function (root) {
  "use strict";
  const LOKAL = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)$/.test(location.hostname);
  const SERVER = LOKAL ? `http://${location.hostname}:8787` : "https://spiele.spiele-server.workers.dev";
  const TOUCH = matchMedia("(hover: none)").matches;
  const $ = (s) => document.querySelector(s);
  const lager = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* egal */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } },
  };
  /** Gleiche Regel wie auf dem Server: nichts, was in HTML etwas anstellen könnte */
  const sauber = (x) => String(x || "").replace(/[<>&"'`{}|¦\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 14).trim();
  const NIEMAND = /^(du|you|tú|tu)?$/i;

  let A = null;            // Adapter des Spiels
  let code = null;         // Raum, in dem wir sind (oder hinein wollen)
  let ws = null, raum = null, fertig = true;   // fertig: keine Verbindung gewünscht
  let partie = 0, empfangen = 0, nr = 0;
  let versuch = 0, uhr = null, pingUhr = null, pongUhr = null, wach = null;
  let meldung = "";        // Hinweis im Menü, z. B. „Diesen Raum gibt es nicht“
  let ichBereit = false, balkenText = "", menuOffen = false;
  let frisch = false;      // gerade selbst geöffnet: Varianten vom Startbildschirm übernehmen

  const ich = () => { let id = lager.get("freunde-id"); if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint32Array(5)), (x) => x.toString(36)).join("-"); lager.set("freunde-id", id); } return id; };
  const letzter = () => `freunde-raum-${A.spiel}`;
  const name = () => { const n = sauber(lager.get("freunde-name") || A.name()); return NIEMAND.test(n) ? "" : n; };
  const adresse = () => `${location.origin}${location.pathname}#${code}`;
  const setzeAdresse = (c) => history.replaceState(null, "", c ? `#${c}` : location.pathname + location.search);

  /* ------------------------------------------------------------ Verbindung */

  const offen = () => ws && ws.readyState === 1;
  const schicke = (m) => { if (offen()) ws.send(JSON.stringify(m)); };

  function verbinde() {
    clearTimeout(uhr);
    if (fertig || !code) return;
    if (ws) { ws.onclose = ws.onmessage = ws.onopen = null; try { ws.close(); } catch (e) { /* egal */ } }
    const w = (ws = new WebSocket(`${SERVER.replace("http", "ws")}/raum/${A.spiel}/${code}`));
    const zuLang = setTimeout(() => { if (w.readyState === 0) w.close(); }, 8000);
    w.onopen = () => { clearTimeout(zuLang); schicke({ t: "rein", id: ich(), name: name() }); if (document.hidden) schicke({ t: "weg" }); };
    w.onmessage = (e) => {
      clearTimeout(pongUhr); pongUhr = null;
      if (e.data !== "o") post(JSON.parse(e.data));
    };
    w.onclose = () => {
      clearTimeout(zuLang);
      if (w !== ws || fertig) return;
      versuch += 1;
      if (versuch > 1 || raum) balken();
      if (!raum && versuch === 3) zeige();
      uhr = setTimeout(verbinde, Math.min(5000, 300 * 2 ** versuch));
    };
  }
  /** Lebenszeichen. Kommt keine Antwort, ist die Leitung tot, auch wenn der Browser es noch nicht gemerkt hat. */
  function ping(frist = 5000) {
    if (fertig || !offen() || pongUhr) return;
    ws.send("p");
    pongUhr = setTimeout(() => { pongUhr = null; verbinde(); }, frist);
  }
  function los() {
    fertig = false; versuch = 0;
    clearInterval(pingUhr);
    pingUhr = setInterval(() => { if (!document.hidden) { ping(); if (raum && raum.phase === "spiel" && weg().length === 0) schicke({ t: "schau" }); } }, 20000);
    verbinde();
  }
  function trenne() {
    fertig = true;
    clearTimeout(uhr); clearInterval(pingUhr); clearTimeout(pongUhr); pongUhr = null;
    if (ws) { ws.onclose = ws.onmessage = null; try { ws.close(); } catch (e) { /* egal */ } }
    ws = null; raum = null; partie = 0; code = null; menuOffen = false;
    if (wach) { wach.release().catch(() => {}); wach = null; }
    setzeAdresse(null);
    balken();
  }
  document.addEventListener("visibilitychange", () => {
    if (fertig) return;
    if (document.hidden) return schicke({ t: "weg" });
    wachBleiben();
    if (offen()) { schicke({ t: "da" }); ping(2500); } else { versuch = 0; verbinde(); }
  });
  addEventListener("online", () => { if (!fertig && !offen()) verbinde(); });
  /** Beim Zuschauen soll das Handy nicht dunkel werden */
  function wachBleiben() {
    if (!raum || raum.phase !== "spiel" || !navigator.wakeLock || document.hidden || (wach && !wach.released)) return;
    navigator.wakeLock.request("screen").then((w) => { wach = w; }, () => {});
  }

  function post(m) {
    if (m.t === "fehler") return raus(m.art);
    if (m.t === "raum") {
      const vorher = raum;
      raum = m; versuch = 0; code = m.code;
      lager.set(letzter(), code);
      if (frisch) {
        frisch = false;
        if (m.chef && m.phase === "raum" && A.vorgabe) { m.cfg = { ...m.cfg, ...A.vorgabe() }; schicke({ t: "cfg", cfg: m.cfg }); }
      }
      if (m.phase === "raum") {
        partie = 0;
        if (A.laeuft() && A.imEnde()) balken(); else { A.halt(); zeige(); }
      } else {
        A.leute(m.sitze || []);
        meldeKi(vorher && vorher.sitze, m.sitze);
        ichBereit = !!m.ichBereit;
        bereit();
        balken();
        wachBleiben();
      }
    } else if (m.t === "stand") {
      const gleich = raum && raum.partie === partie && A.laeuft() && m.nr === nr && empfangen === nr;
      empfangen = nr = m.nr;
      if (gleich) return A.frei();   // nichts verpasst
      const s = root.i18.deep(m.s);
      if (raum && raum.partie !== partie) { partie = raum.partie; A.starte(s, raum.cfg, raum.sitze || []); } else A.stand(s);
      bereit();
    } else if (m.t === "schritte") {
      if (m.s[0].nr !== empfangen + 1) return schicke({ t: "stand" });
      empfangen = m.s[m.s.length - 1].nr;
      A.schritte(m.s.map((x) => ({ ...x, s: root.i18.deep(x.s) })));
    } else if (m.t === "nein") A.nein(root.i18(m.text));
  }

  const FEHLER = {
    "kein-raum": "Diesen Raum gibt es nicht (mehr). Prüf den Code.",
    laeuft: "In diesem Raum läuft schon eine Partie.",
    voll: "Der Raum ist voll.",
    name: "Bitte gib deinen Namen ein.",
    entfernt: "Du wurdest aus dem Raum entfernt.",
    ersetzt: "Das Spiel ist in einem anderen Fenster offen.",
  };
  function raus(art) {
    const c = code;
    trenne();
    if (art !== "ersetzt") lager.del(letzter());
    meldung = root.i18(FEHLER[art] || "Verbindung zum Server fehlgeschlagen.");
    A.halt();
    menu(art === "kein-raum" || art === "entfernt" ? "" : c);
  }
  /** Raum absichtlich verlassen */
  function verlasse() {
    schicke({ t: "raus" });
    lager.del(letzter());
    const w = ws; if (w) w.onclose = null;
    trenne();
    A.halt();
    A.start();
  }

  /* ------------------------------------------------------------ Balken oben: Verbindung, wer fehlt */

  const weg = () => ((raum && raum.sitze) || []).map((x, p) => ({ ...x, p })).filter((x) => x.p && x.mensch && !x.da && !x.ki);
  let wegSeit = {};
  function balken() {
    let b = $("#fr-balken");
    if (!b) { b = document.createElement("div"); b.id = "fr-balken"; b.setAttribute("role", "status"); document.body.appendChild(b); }
    let html = "";
    if (!fertig && versuch > 0 && !offen()) html = root.i18("<span>📡 Verbindung weg – ich versuche es weiter …</span>");
    else if (raum && raum.phase === "raum" && A.laeuft()) html = root.i18("<span>Es geht in die nächste Partie!</span><button type=\"button\" data-fr=\"raum\">Zum Raum</button>");
    else if (raum && raum.phase === "spiel") {
      const w = weg(), jetzt = Date.now();
      wegSeit = Object.fromEntries(w.map((x) => [x.name, wegSeit[x.name] || jetzt]));
      const lang = w.find((x) => jetzt - wegSeit[x.name] >= 6000);   // kurz weggeklickt zählt nicht
      if (lang) html = root.i18`<span>💤 ${lang.name} ist gerade weg</span><button type="button" data-fr="ki" data-p="${lang.p}">KI spielt weiter</button>`;
      else if (w.length) setTimeout(balken, 6100 - Math.min(...w.map((x) => jetzt - wegSeit[x.name])));
    }
    if (html === balkenText) return;
    balkenText = html;
    b.innerHTML = A.schmuck ? A.schmuck(html) : html;
    b.classList.toggle("an", !!html);
  }
  document.addEventListener("click", (e) => {
    const k = e.target.closest && e.target.closest("[data-fr]");
    if (!k) return;
    if (k.dataset.fr === "ki") schicke({ t: "ki", p: +k.dataset.p });
    if (k.dataset.fr === "raum") zumRaum();
  });
  function meldeKi(alt, neu) {
    if (!alt || !neu || alt.length !== neu.length) return;
    neu.forEach((x, p) => {
      if (!p || alt[p].name !== x.name) return;
      if (alt[p].mensch && !x.mensch) A.toast(root.i18`${x.name} hat das Spiel verlassen – die KI übernimmt.`);
      else if (x.mensch && x.ki && !alt[p].ki) A.toast(root.i18`🤖 Die KI spielt für ${x.name} weiter.`);
      else if (x.mensch && !x.ki && alt[p].ki) A.toast(root.i18`👋 ${x.name} ist wieder da.`);
    });
  }
  /** Abrechnung: Text am „Weiter“-Knopf, solange die anderen noch lesen */
  function bereit() {
    const k = $("#next-round");
    if (!k || !raum || !ichBereit) return;
    k.disabled = true;
    k.textContent = root.i18`Warte auf die anderen (${raum.bereit}/${raum.noetig}) …`;
  }

  /* ------------------------------------------------------------ Menü und Warteraum */

  const K = (zweit) => (zweit ? A.knopf2 : A.knopf);
  /** Auswahl: Raum öffnen oder mit Code beitreten. Mit Code (aus einem Link) fehlt nur noch der Name. */
  function menu(mitCode = "") {
    menuOffen = true;
    const n = name();
    A.overlay(root.i18`<div class="fr">
      <h2>${mitCode ? root.i18`Raum ${mitCode}` : root.i18("Mit Freunden")}</h2>
      ${meldung ? `<p class="fr-fehler" role="alert">${meldung}</p>` : `<p class="sub">${mitCode ? root.i18("Noch dein Name, dann bist du dabei.") : root.i18("Jeder spielt am eigenen Handy, egal wo.")}</p>`}
      <label>Dein Name <input type="text" id="fr-name" value="${n}" maxlength="14" autocomplete="off" enterkeyhint="done"></label>
      ${mitCode ? root.i18`<button type="button" class="${K()}" id="fr-rein">Mitspielen</button>` : root.i18`
      <button type="button" class="${K()}" id="fr-neu">Raum öffnen</button>
      <div class="fr-oder"><span>oder</span></div>
      <div class="fr-code"><input type="text" id="fr-code" size="4" placeholder="Code" aria-label="Code" maxlength="4" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go"><button type="button" class="${K(1)}" id="fr-rein">Beitreten</button></div>`}
      <button type="button" class="fr-link" id="fr-zurueck">Zurück</button></div>`);
    meldung = "";
    const nimmName = () => {
      const v = sauber($("#fr-name").value);
      if (NIEMAND.test(v)) { $("#fr-name").focus(); $("#fr-name").classList.add("fr-fehlt"); return false; }
      lager.set("freunde-name", v);
      return true;
    };
    const rein = () => {
      const c = mitCode || $("#fr-code").value.toUpperCase().replace(/[^A-Z]/g, "");
      if (!nimmName()) return;
      if (c.length !== 4) { $("#fr-code").focus(); $("#fr-code").classList.add("fr-fehlt"); return; }
      beitreten(c);
    };
    $("#fr-rein").onclick = rein;
    if ($("#fr-code")) {
      $("#fr-code").oninput = (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); };
      $("#fr-code").onkeydown = (e) => { if (e.key === "Enter") rein(); };
      $("#fr-neu").onclick = async (e) => {
        if (!nimmName()) return;
        e.target.disabled = true;
        try {
          const r = await fetch(`${SERVER}/neu/${A.spiel}`, { method: "POST" });
          if (!r.ok) throw new Error(r.status);
          A.track("Freunde", "Raum geöffnet");
          beitreten((await r.json()).code, true);
        } catch (err) { meldung = root.i18("Der Server ist gerade nicht erreichbar. Versuch es gleich noch mal."); menu(); }
      };
    } else $("#fr-name").onkeydown = (e) => { if (e.key === "Enter") rein(); };
    $("#fr-zurueck").onclick = () => { setzeAdresse(null); code = null; menuOffen = false; A.start(); };
    if (!TOUCH && !n) $("#fr-name").focus();
  }
  function beitreten(c, neu = false) {
    frisch = neu; code = c; raum = null; partie = 0; menuOffen = false;
    setzeAdresse(c);
    los();
    zeige();
  }

  let qrBereit = null;
  const ladeQr = () => (qrBereit = qrBereit || new Promise((ok, nein) => { const s = document.createElement("script"); s.src = "js/qr.js"; s.onload = ok; s.onerror = nein; document.head.appendChild(s); }));
  function malQr() {
    const q = $("#fr-qr");
    if (!q) return;
    ladeQr().then(() => { const c = root.qrcode(0, "M"); c.addData(adresse()); c.make(); q.innerHTML = c.createSvgTag({ scalable: true, margin: 2 }); }).catch(() => { q.remove(); });
  }
  async function teile() {
    const url = adresse(), text = root.i18`Spiel mit mir ${A.titel}! Raum ${code}`;
    if (navigator.share && TOUCH) { try { await navigator.share({ title: A.titel, text, url }); } catch (e) { /* abgebrochen */ } return; }
    try { await navigator.clipboard.writeText(url); A.toast(root.i18("Link kopiert – jetzt verschicken!")); } catch (e) { prompt(root.i18("Link zum Verschicken:"), url); }
  }

  /** Warteraum zeichnen (oder „Verbinde …“) */
  function zeige() {
    if (!raum) {
      A.overlay(root.i18`<div class="fr"><h2>Raum ${code}</h2><p class="sub">${versuch >= 3 ? root.i18("Der Server antwortet nicht. Bist du online?") : root.i18("Verbinde …")}</p>
        <button type="button" class="fr-link" id="fr-weg">Abbrechen</button></div>`);
      $("#fr-weg").onclick = verlasse;
      return;
    }
    const m = raum, n = m.spieler.length, chef = m.spieler.find((s) => s.chef), cfg = m.cfg;
    const auf = document.querySelector(".fr details[open]") !== null, oben = $("#overlay").scrollTop;
    const kiMin = Math.max(0, A.min - n), kiMax = A.max - n;
    const wahl = (id, werte, an) => `<div class="seg" id="${id}">${werte.map(([w, t]) => `<button type="button" data-w="${w}" class="${w === an ? "on" : ""}">${t}</button>`).join("")}</div>`;
    const ki = Array.from({ length: kiMax - kiMin + 1 }, (_, i) => [kiMin + i, String(kiMin + i)]);
    const regeln = A.optionen.filter(([k]) => cfg.opts[k]).map(([, t]) => t);
    const haken = ([k, t, d]) => `<label class="chk ${A.eines.includes(k) ? "one" : ""}"><input type="checkbox" data-opt="${k}" ${cfg.opts[k] ? "checked" : ""}><span>${t}<small>${d}</small></span></label>`;
    const einst = m.chef ? root.i18`
        ${ki.length > 1 || kiMin ? root.i18`<label>KI-Mitspieler ${wahl("fr-ki", ki, cfg.ki)}</label>` : ""}
        ${cfg.ki ? root.i18`<label>KI-Stufe ${wahl("fr-stufe", A.stufen, cfg.level)}</label>` : ""}
        ${A.optionen.length ? root.i18`<details class="fr-vars" ${auf ? "open" : ""}><summary><span><b>Varianten</b><small>${regeln.join(" · ") || root.i18("keine aktiv")}</small></span><i>${root.i18("ändern")}</i></summary>
          <div class="chk-wrap"><fieldset class="chk-group"><legend>Nur eine davon</legend>${A.optionen.filter(([k]) => A.eines.includes(k)).map(haken).join("")}</fieldset><div class="chk-free">${A.optionen.filter(([k]) => !A.eines.includes(k)).map(haken).join("")}</div></div></details>` : ""}
        <button type="button" class="${K()}" id="fr-start">Spiel starten</button>`
      : root.i18`<p class="fr-info">${[cfg.ki ? root.i18`${cfg.ki} KI (${A.stufen.find((x) => x[0] === cfg.level)[1]})` : "", ...regeln].filter(Boolean).join(" · ")}</p>
        <p class="fr-warte">${chef ? chef.name : ""} startet das Spiel, sobald alle da sind.</p>`;
    A.overlay(root.i18`<div class="fr fr-raum">
      <h2>Euer Raum</h2>
      <div class="fr-teil"><div class="fr-kopf"><div id="fr-qr"></div><div><div class="fr-gross" aria-label="Raumcode">${m.code}</div>
        <button type="button" class="${K(1)}" id="fr-teilen">🔗 Link schicken</button></div></div>
      <ul class="fr-leute">${m.spieler.map((s, i) => `<li class="${s.da ? "" : "weg"}"><span>${s.chef ? "👑 " : ""}${s.name}${i === m.ich ? ` <small>(${root.i18("Du")})</small>` : s.da ? "" : ` <small>${root.i18("gerade weg")}</small>`}</span>${m.chef && i !== m.ich ? `<button type="button" data-raus="${i}" aria-label="${root.i18("Entfernen")}">✕</button>` : ""}</li>`).join("")}</ul></div>
      <div class="fr-teil">${einst}
      <button type="button" class="fr-link" id="fr-weg">Raum verlassen</button></div></div>`);
    $("#overlay").scrollTop = oben;
    malQr();
    const cfgNeu = (x) => schicke({ t: "cfg", cfg: { ...cfg, ...x } });
    $("#fr-teilen").onclick = teile;
    $("#fr-weg").onclick = verlasse;
    document.querySelectorAll("[data-raus]").forEach((b) => (b.onclick = () => schicke({ t: "entferne", p: +b.dataset.raus })));
    document.querySelectorAll("#fr-ki button").forEach((b) => (b.onclick = () => cfgNeu({ ki: +b.dataset.w })));
    document.querySelectorAll("#fr-stufe button").forEach((b) => (b.onclick = () => cfgNeu({ level: b.dataset.w })));
    document.querySelectorAll(".fr [data-opt]").forEach((i) => (i.onchange = () => {
      const o = { ...cfg.opts, [i.dataset.opt]: i.checked };
      if (i.checked && A.eines.includes(i.dataset.opt)) for (const k of A.eines) if (k !== i.dataset.opt) o[k] = false;
      cfgNeu({ opts: o });
    }));
    const st = $("#fr-start");
    if (st) st.onclick = () => {
      st.disabled = true;
      A.track("Freunde", "Start", `${n} Menschen, ${cfg.ki} KI`);
      schicke({ t: "start" });
    };
  }
  function zumRaum() {
    if (raum && raum.phase === "ende") schicke({ t: "nochmal" });
    A.halt();
    balken();
    if (raum && raum.phase === "raum") zeige();
  }

  const STIL = `
  #overlay:has(.fr){grid-template-columns:minmax(0,1fr)}.fr-panel{max-width:100%;box-sizing:border-box}
  .fr{display:flex;flex-direction:column;gap:10px;text-align:center}
  .fr-teil{display:flex;flex-direction:column;gap:10px;min-width:0}
  .fr h2{margin:0}.fr p{margin:0}.fr .sub{white-space:normal}
  .panel .fr label{display:block;margin:0;text-align:left;font-weight:600}
  .panel .fr label .seg,.panel .fr label>input[type=text]{margin-top:5px}
  .panel .fr button:not(.fr-link):not([data-raus]){margin-top:0;margin-bottom:0}
  .fr button:disabled{opacity:.6}
  .fr-fehler{font-weight:700;color:#e0574c}
  .fr-fehlt{outline:3px solid #e0574c}
  .fr-oder{display:flex;align-items:center;gap:10px;opacity:.7;font-size:14px}.fr-oder::before,.fr-oder::after{content:"";flex:1;height:2px;background:currentColor;opacity:.35}
  .fr-code{display:flex;gap:10px;align-items:stretch}.fr-code>*{flex:1 1 0;min-width:0;width:auto!important}
  .panel .fr-code input{margin:0;text-align:center;text-transform:uppercase;letter-spacing:.25em;font-size:22px}
  .fr-link{background:none;border:0;color:inherit;font:inherit;font-size:15px;text-decoration:underline;opacity:.8;min-height:44px;cursor:pointer;align-self:center;padding:0 16px}
  .fr-kopf{display:flex;gap:14px;align-items:center}.fr-kopf>div:last-child{flex:1;min-width:0}
  #fr-qr{width:124px;height:124px;flex:none;background:#fff;border-radius:8px;overflow:hidden}#fr-qr svg{display:block;width:100%;height:100%}
  .fr-gross{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:42px;line-height:1.15;font-weight:700;letter-spacing:.12em;margin:0 -.12em 6px 0}
  .fr-leute{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px;text-align:left}
  .fr-leute li{display:flex;align-items:center;justify-content:space-between;min-height:38px;padding:0 4px 0 12px;border-radius:8px;background:rgba(128,120,160,.18);font-weight:600}
  .fr-leute li.weg span{opacity:.55}.fr-leute small{font-weight:400;opacity:.75}
  .fr-leute button{width:38px;height:38px;border:0;background:none;color:inherit;font-size:16px;cursor:pointer;opacity:.7}
  .fr-info:empty{display:none}.fr-info{font-size:14px;opacity:.8}.fr-warte{padding:6px 0}
  .fr details{text-align:left}.fr summary{cursor:pointer;font-weight:600;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:10px}.fr summary small{display:block;font-weight:400;font-size:13px;opacity:.8}.fr summary i{flex:none;font-style:normal;text-decoration:underline}
  .panel .fr label.chk{display:flex;gap:10px;align-items:flex-start;margin:6px 0;grid-template-columns:none}
  .panel .fr label.chk input{width:20px;height:20px;margin:2px 0 0;flex:none}.fr .chk small{display:block;font-weight:400;font-size:13px;opacity:.75}
  #fr-balken{position:fixed;z-index:1100;left:8px;right:8px;margin:0 auto;width:fit-content;top:calc(env(safe-area-inset-top,0px) + 6px);transform:translateY(-150%);transition:transform .25s;display:flex;gap:10px;align-items:center;padding:6px 8px 6px 14px;border-radius:12px;background:#17132ef2;color:#fff;font:600 15px/1.25 system-ui,sans-serif;box-shadow:0 4px 18px #0009;visibility:hidden}
  #fr-balken.an{transform:none;visibility:visible}#fr-balken span{padding:6px 6px 6px 0}
  #fr-balken button{flex:none;min-height:40px;padding:0 14px;border:0;border-radius:9px;background:#ffd34e;color:#221a05;font:inherit;cursor:pointer}
  @media(prefers-reduced-motion:reduce){#fr-balken{transition:none}}`;

  root.i18.load(`
Mit Freunden ¦ With friends ¦ Con amigos
👥 Mit Freunden ¦ 👥 With friends ¦ 👥 Con amigos
Raum {0} ¦ Room {0} ¦ Sala {0}
Noch dein Name, dann bist du dabei. ¦ Just your name and you're in. ¦ Solo falta tu nombre.
Jeder spielt am eigenen Handy, egal wo. ¦ Everyone plays on their own phone, anywhere. ¦ Cada uno juega en su móvil, desde donde sea.
Mitspielen ¦ Join in ¦ Unirme
Raum öffnen ¦ Open a room ¦ Abrir sala
oder ¦ or ¦ o
Code ¦ Code ¦ Código
Beitreten ¦ Join ¦ Entrar
Zurück ¦ Back ¦ Volver
Abbrechen ¦ Cancel ¦ Cancelar
Verbinde … ¦ Connecting … ¦ Conectando …
Der Server antwortet nicht. Bist du online? ¦ The server isn't responding. Are you online? ¦ El servidor no responde. ¿Tienes conexión?
Der Server ist gerade nicht erreichbar. Versuch es gleich noch mal. ¦ The server can't be reached right now. Try again in a moment. ¦ No se puede contactar con el servidor. Inténtalo de nuevo en un momento.
Verbindung zum Server fehlgeschlagen. ¦ Connection to the server failed. ¦ Falló la conexión con el servidor.
Diesen Raum gibt es nicht (mehr). Prüf den Code. ¦ This room doesn't exist (any more). Check the code. ¦ Esta sala no existe (o ya no). Revisa el código.
In diesem Raum läuft schon eine Partie. ¦ A game is already running in this room. ¦ En esta sala ya hay una partida en curso.
Der Raum ist voll. ¦ The room is full. ¦ La sala está llena.
Bitte gib deinen Namen ein. ¦ Please enter your name. ¦ Escribe tu nombre.
Du wurdest aus dem Raum entfernt. ¦ You were removed from the room. ¦ Te han sacado de la sala.
Das Spiel ist in einem anderen Fenster offen. ¦ The game is open in another window. ¦ El juego está abierto en otra ventana.
📡 Verbindung weg – ich versuche es weiter … ¦ 📡 Connection lost – still trying … ¦ 📡 Sin conexión – sigo intentándolo …
Es geht in die nächste Partie! ¦ On to the next game! ¦ ¡Vamos a por otra partida!
Zum Raum ¦ To the room ¦ A la sala
💤 {0} ist gerade weg ¦ 💤 {0} is away ¦ 💤 {0} no está
KI spielt weiter ¦ Let the AI play ¦ Que juegue la IA
{0} hat das Spiel verlassen – die KI übernimmt. ¦ {0} left the game – the AI takes over. ¦ {0} ha dejado la partida: sigue la IA.
🤖 Die KI spielt für {0} weiter. ¦ 🤖 The AI is playing for {0}. ¦ 🤖 La IA juega por {0}.
👋 {0} ist wieder da. ¦ 👋 {0} is back. ¦ 👋 {0} ha vuelto.
Warte auf die anderen ({0}/{1}) … ¦ Waiting for the others ({0}/{1}) … ¦ Esperando a los demás ({0}/{1}) …
Spiel mit mir {0}! Raum {1} ¦ Play {0} with me! Room {1} ¦ ¡Juega conmigo a {0}! Sala {1}
Link kopiert – jetzt verschicken! ¦ Link copied – now send it! ¦ Enlace copiado: ¡envíalo!
Link zum Verschicken: ¦ Link to send: ¦ Enlace para enviar:
Euer Raum ¦ Your room ¦ Vuestra sala
🔗 Link schicken ¦ 🔗 Send link ¦ 🔗 Enviar enlace
Raumcode ¦ Room code ¦ Código de la sala
gerade weg ¦ away ¦ ausente
Entfernen ¦ Remove ¦ Quitar
KI-Mitspieler {0} ¦ AI players {0} ¦ Jugadores IA {0}
KI-Stufe {0} ¦ AI level {0} ¦ Nivel de la IA {0}
Varianten ¦ Variants ¦ Variantes
keine aktiv ¦ none active ¦ ninguna activa
ändern ¦ change ¦ cambiar
{0} KI ({1}) ¦ {0} AI ({1}) ¦ {0} IA ({1})
Spiel starten ¦ Start game ¦ Empezar partida
{0} startet das Spiel, sobald alle da sind. ¦ {0} will start the game once everyone is here. ¦ {0} empezará cuando estéis todos.
Raum verlassen ¦ Leave room ¦ Salir de la sala
Nochmal mit Freunden ¦ Play again with friends ¦ Otra vez con amigos
Laufendes Spiel verlassen? Die KI spielt dann für dich weiter. ¦ Leave the running game? The AI will play on for you. ¦ ¿Salir de la partida? La IA seguirá jugando por ti.
`);

  root.Freunde = {
    /** Beim Laden der Seite. true = über einen Raum-Link geöffnet, das Startmenü bleibt zu. */
    init(adapter) {
      A = adapter;
      const st = document.createElement("style"); st.textContent = STIL; document.head.appendChild(st);
      addEventListener("hashchange", () => { const c = location.hash.slice(1).toUpperCase(); if (/^[A-Z]{4}$/.test(c) && c !== code) location.reload(); });
      const c = location.hash.slice(1).toUpperCase();
      if (!/^[A-Z]{4}$/.test(c)) return false;
      code = c;
      if (lager.get(letzter()) === c && name()) beitreten(c); else menu(c);
      return true;
    },
    menu: () => { meldung = ""; menu(); },
    /** In einem Raum oder auf dem Weg hinein */
    get an() { return !!code || menuOffen; },
    get nr() { return nr; }, set nr(v) { nr = v; },
    zug: (a) => { if (offen()) schicke({ t: "zug", nr, a }); else verbinde(); },
    weiter() { ichBereit = true; schicke({ t: "weiter", nr }); if (raum) { raum.bereit = (raum.bereit || 0) + 1; bereit(); } },
    bereit,
    neuerStand: () => schicke({ t: "stand" }),
    /** Verteilt die Gesichter: KI behält ihres, Menschen bekommen die übrigen */
    gesichter(sitze, alle) {
      const frei = alle.slice(1), wahl = [alle[0]];
      sitze.forEach((x, p) => { const k = x.name.toLowerCase(), i = frei.findIndex((f) => (f || "merlin") === k); if (p && !x.mensch && i >= 0) wahl[p] = frei.splice(i, 1)[0]; });
      for (let p = 1; p < alle.length; p++) if (wahl[p] === undefined) wahl[p] = frei.shift();
      return wahl;
    },
    zumRaum, verlasse,
  };
})(typeof self !== "undefined" ? self : this);
