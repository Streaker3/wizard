/* Wizard – wirbelnder Pixel-Hintergrund (eigener WebGL-Shader).
 * Verschachteltes Rauschen wird um die Tischmitte verdreht und auf wenige Palettenfarben
 * reduziert (4×4-Muster). Gerendert in kleiner Auflösung, dann pixelig hochskaliert.
 */
(function (root) {
  "use strict";
  const PX = 5; // Bühnenpixel je Hintergrund-Pixel

  const VS = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";
  const FS = `
precision mediump float;
uniform vec2 res;
uniform float t;
uniform vec3 c0; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3; uniform vec3 c4;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * n(p); p = p * 2.1 + vec2(3.1, 7.7); a *= 0.5; } return v; }
float b2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  float r = length(uv);
  float a = atan(uv.y, uv.x) + 0.9 / (r + 0.45) + t * 0.04;
  vec2 p = vec2(cos(a), sin(a)) * r * 2.4;
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.05)), fbm(p + vec2(4.7, 1.9) - t * 0.04));
  float v = fbm(p * 1.3 + 2.2 * q);
  v = v * 1.25 - r * 0.55 + 0.05;
  float lv = clamp(v * 4.2 + (bayer(gl_FragCoord.xy) - 0.5) * 0.8, 0.0, 4.0);
  vec3 col = c0;
  if (lv > 1.0) col = c1;
  if (lv > 2.0) col = c2;
  if (lv > 2.85) col = c3;
  if (lv > 3.55) col = c4;
  gl_FragColor = vec4(col, 1.0);
}`;

  const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
  // Grundton Nacht-Violett; bei Trumpf färbt sich der Wirbel dunkel in die Trumpffarbe
  const THEMES = {
    nacht: ["#0b0a12", "#16132a", "#221c3e", "#2f2757", "#3e3473"],
    0: ["#080b16", "#0f1a33", "#162a52", "#203c70", "#2b4f8c"],
    1: ["#07100c", "#0d1f17", "#143024", "#1c4232", "#255640"],
    2: ["#120809", "#22100f", "#381717", "#4d1f1d", "#632824"],
    3: ["#110d06", "#21180b", "#352610", "#4a3515", "#5e451a"],
  };
  let cur = THEMES.nacht.map(hex), target = cur.map((c) => c.slice());

  let gl, cv, prog, loc = {}, stage, running = false, t0 = performance.now(), lastDraw = 0;

  function init(stageEl) {
    stage = stageEl;
    cv = document.createElement("canvas");
    cv.id = "bg";
    cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;z-index:-2;image-rendering:pixelated;pointer-events:none";
    stage.prepend(cv);
    gl = cv.getContext("webgl", { antialias: false, preserveDrawingBuffer: false });
    if (!gl) { stage.classList.add("no-bg"); return; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
    } catch (e) { console.warn("Hintergrund-Shader:", e); stage.classList.add("no-bg"); gl = null; return; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const pl = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(pl);
    gl.vertexAttribPointer(pl, 2, gl.FLOAT, false, 0, 0);
    ["res", "t", "c0", "c1", "c2", "c3", "c4"].forEach((k) => (loc[k] = gl.getUniformLocation(prog, k)));
    cur.forEach((c, i) => gl.uniform3fv(loc[`c${i}`], c));
    resize();
    start();
  }

  function resize() {
    if (!gl) return;
    const w = Math.ceil(stage.offsetWidth / PX), h = Math.ceil(stage.offsetHeight / PX);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
    gl.uniform2f(loc.res, w, h);
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (document.hidden || now - lastDraw < 33) return; // ~30 Bilder pro Sekunde reichen
    lastDraw = now;
    // Farben weich zum Ziel überblenden
    let moving = false;
    cur.forEach((c, i) => {
      for (let k = 0; k < 3; k++) { const d = target[i][k] - c[k]; if (Math.abs(d) > 0.002) { c[k] += d * 0.06; moving = true; } }
      if (moving) gl.uniform3fv(loc[`c${i}`], c);
    });
    gl.uniform1f(loc.t, (now - t0) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** instant = sofort umfärben statt überblenden (z. B. beim Start einer neuen Partie) */
  function tint(suit, instant = false) {
    const t = THEMES[suit === null || suit === undefined ? "nacht" : suit] || THEMES.nacht;
    target = t.map(hex);
    if (instant && gl) target.forEach((c, i) => { cur[i] = c.slice(); gl.uniform3fv(loc[`c${i}`], cur[i]); });
  }

  function start() { if (!gl || running) return; running = true; requestAnimationFrame(frame); }
  function stop() { running = false; }

  root.BG = { init, resize, start, stop, tint };
})(window);
