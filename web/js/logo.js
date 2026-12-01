/* Wizard – eigenes Pixel-Logo. Jeder Buchstabe ist von Hand als Pixelraster gezeichnet
 * (kräftige Serifenschrift), dazu ein Zauberhut auf dem „I“ und ein paar Funkelsterne. */
(function (root) {
  "use strict";
  const GLYPHS = {
    W: [
      "#####.###.#####",
      ".###...#...###.",
      ".###..###..###.",
      ".###..###..###.",
      "..###.###.###..",
      "..###.###.###..",
      "..###.#.#.###..",
      "...####.####...",
      "...###...###...",
      "...###...###...",
      "....#.....#....",
    ],
    I: [
      "#####",
      ".###.",
      ".###.",
      ".###.",
      ".###.",
      ".###.",
      ".###.",
      ".###.",
      ".###.",
      ".###.",
      "#####",
    ],
    Z: [
      "##########",
      "###....###",
      "##....###.",
      ".....###..",
      "....###...",
      "...###....",
      "..###.....",
      ".###......",
      "###.....##",
      "###....###",
      "##########",
    ],
    A: [
      ".....##.....",
      "....####....",
      "....####....",
      "...##.###...",
      "...##.###...",
      "..##...###..",
      "..#########.",
      ".##.....###.",
      ".##.....###.",
      "##.......###",
      "####...#####",
    ],
    R: [
      "#########..",
      ".###...###.",
      ".###...###.",
      ".###...###.",
      ".###..###..",
      ".######....",
      ".###.###...",
      ".###..###..",
      ".###..###..",
      ".###...###.",
      "#####..####",
    ],
    D: [
      "#########..",
      ".###...###.",
      ".###....###",
      ".###....###",
      ".###....###",
      ".###....###",
      ".###....###",
      ".###....###",
      ".###....###",
      ".###...###.",
      "#########..",
    ],
  };
  // Zauberhut über dem I (o = Hut, g = Goldband, s = Stern)
  const HAT = [
    "......o.....",
    ".....oo.....",
    ".....ooo....",
    "....ooso....",
    "....oooo....",
    "...oooooo...",
    "...gggggg...",
    "oooooooooooo",
  ];
  const FILL = ["#fff3c4", "#ffe08a", "#ffe08a", "#f5c542", "#e8b33a", "#e8b33a", "#d9a12a", "#b07a1c", "#b07a1c", "#8a5c12", "#8a5c12"];

  function draw(canvas, scale = 6) {
    const word = "WIZARD";
    const gap = 1, top = HAT.length - 1, pad = 3;
    let width = 0;
    for (const ch of word) width += GLYPHS[ch][0].length + gap;
    width -= gap;
    const W = width + pad * 2 + 2, H = 11 + top + pad * 2 + 3;
    canvas.width = W * scale;
    canvas.height = H * scale;
    const x = canvas.getContext("2d");
    const grid = Array.from({ length: H }, () => Array(W).fill(null));
    let cx = pad;
    let iX = 0;
    for (const ch of word) {
      const g = GLYPHS[ch];
      if (ch === "I") iX = cx;
      g.forEach((row, y) => [...row].forEach((c, i) => { if (c === "#") grid[y + top + pad][cx + i] = FILL[y]; }));
      cx += g[0].length + gap;
    }
    // Hut auf das I setzen (leicht schief)
    const hx = iX - 4 + 1, hy = pad - 1;
    HAT.forEach((row, y) => [...row].forEach((c, i) => {
      const col = c === "o" ? (i < 6 ? "#7d6fc6" : "#574a9a") : c === "g" ? "#e8b33a" : c === "s" ? "#ffe08a" : null;
      if (col && grid[y + hy] && hx + i >= 0 && hx + i < W) grid[y + hy][hx + i] = col;
    }));
    // Umriss (dunkelrot) und harter Schatten
    const filled = (yy, xx) => yy >= 0 && yy < H && xx >= 0 && xx < W && grid[yy][xx];
    const px = (xx, yy, c) => { x.fillStyle = c; x.fillRect(xx * scale, yy * scale, scale, scale); };
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      if (filled(yy - 2, xx - 2) || filled(yy - 1, xx - 2) || filled(yy - 2, xx - 1)) px(xx, yy, "#07060d");
    }
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      if (filled(yy, xx)) continue;
      for (const [dy, dx] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        if (filled(yy + dy, xx + dx)) { px(xx, yy, "#5c1a1f"); break; }
      }
    }
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (grid[yy][xx]) px(xx, yy, grid[yy][xx]);
    // Glanzkante oben an den Buchstaben
    for (let yy = 1; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      if (grid[yy][xx] && !grid[yy - 1][xx] && FILL.includes(grid[yy][xx])) px(xx, yy, "#ffffff");
    }
    // Funkelsterne
    const star = (sx, sy) => { px(sx, sy, "#ffffff"); px(sx - 1, sy, "#ffe08a"); px(sx + 1, sy, "#ffe08a"); px(sx, sy - 1, "#ffe08a"); px(sx, sy + 1, "#ffe08a"); };
    star(W - 3, top + 1);
    star(2, H - 5);
    return canvas;
  }

  root.Logo = { draw };
})(window);
