/* 排班出圖：資料計算與 Canvas 繪圖 */
const W = 1080, H = 1920;

const FONTS = {
  title: [
    { id: "en-gaegu", name: "隨手寫", skew: -0.18, gap: 11 },
    { id: "en-caveat", h: 40, name: "鋼筆字", skew: -0.05, gap: 8 },
    { id: "en-dancing", h: 50, name: "花體", skew: 0, gap: 0 },
    { id: "en-greatvibes", h: 66, name: "優雅花體", skew: 0, gap: 0 },
    { id: "en-parisienne", h: 55, name: "巴黎", skew: 0, gap: 0 },
    { id: "en-mansalva", h: 37, name: "麥克筆", skew: -0.05, gap: 5 },
    { id: "en-shadows", h: 41, name: "清秀", skew: -0.1, gap: 12 },
  ],
  zh: [
    { id: "zh-jason1", name: "圓潤手寫" },
    { id: "zh-jason3", name: "呆萌手寫" },
    { id: "zh-jason2", name: "秀氣手寫" },
    { id: "zh-jason6", name: "Q萌手寫" },
    { id: "zh-jason7", name: "飄逸手寫" },
    { id: "zh-huninn", name: "粉圓體" },
    { id: "zh-wenkai", name: "文楷" },
  ],
  num: [
    { id: "num-comme", name: "清楚" },
    { id: "num-varela", name: "圓潤" },
    { id: "num-quicksand", name: "纖細" },
    { id: "zh", name: "手寫" },
  ],
};

const PANELS = {
  cocoa: { name: "可可", rgb: "100,70,58" },
  black: { name: "墨黑", rgb: "34,30,30" },
  rose: { name: "玫瑰", rgb: "140,84,88" },
  olive: { name: "橄欖", rgb: "86,90,66" },
  navy: { name: "藍灰", rgb: "62,74,94" },
};

const PRESETS = [
  { id: "preset:cocoa", name: "暖棕花影", base: ["#9c7565", "#a9836f", "#73564c"], petal: ["#8e3f45", "#b4686a", "#6f2f38", "#c98d84"], seed: 7 },
  { id: "preset:milk", name: "奶茶", base: ["#b69a82", "#c4a98f", "#8f7360"], petal: ["#e9d6c4", "#c9a488", "#f3e6d8", "#a98468"], seed: 21 },
  { id: "preset:pink", name: "藕粉", base: ["#b98c8c", "#c89d9a", "#8f686d"], petal: ["#e6bcc0", "#a85f70", "#f2d8d6", "#c47e8a"], seed: 33 },
  { id: "preset:green", name: "霧綠", base: ["#8b9481", "#9aa38f", "#636c5c"], petal: ["#d9dcc8", "#5f7052", "#b7c0a4", "#eee9da"], seed: 45 },
  { id: "preset:blue", name: "灰藍", base: ["#848f9e", "#97a0ad", "#586374"], petal: ["#dde2ea", "#5c6a86", "#b9c2d3", "#f0eef2"], seed: 58 },
];

const hexRgb = h => /^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(",") : PANELS.cocoa.rgb;
const panelRgb = s => s.panel === "custom" ? hexRgb(s.panelColor) : (PANELS[s.panel] || PANELS.cocoa).rgb;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

/* ---------- 日期 ---------- */
const pad = n => String(n).padStart(2, "0");
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d || 1); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monthEndKey = mk => { const d = parseKey(mk); return keyOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
const openUntilOf = (st, mk) => st.openUntil[mk] || monthEndKey(mk);

function gridOf(st, mk, forceRows) {
  const first = parseKey(mk);
  const start = addDays(first, -first.getDay());
  const dim = parseKey(monthEndKey(mk)).getDate();
  const monthRows = Math.ceil((first.getDay() + dim) / 7);
  const openDays = Math.round((parseKey(openUntilOf(st, mk)) - start) / 86400000) + 1;
  const rows = forceRows || Math.min(6, Math.max(monthRows, Math.ceil(openDays / 7)));
  const weeks = [];
  for (let r = 0; r < rows; r++) {
    weeks.push([...Array(7)].map((_, c) => {
      const d = addDays(start, r * 7 + c);
      if (d < first) return null; // 上個月的格子留白
      return { date: d, key: keyOf(d), wd: c, open: keyOf(d) <= openUntilOf(st, mk), inMonth: d.getMonth() === first.getMonth() };
    }));
  }
  return weeks;
}

function resolveDay(st, key) {
  const wd = parseKey(key).getDay();
  const rec = st.days[key] || {};
  const def = st.defaults[wd];
  const fallback = st.defaults.find(a => a.length) || ["10:30", "14:30", "18:00"];
  const off = rec.off ?? def.length === 0;
  const slots = rec.slots || (def.length ? def : fallback);
  return { off, slots, taken: slots.map((_, i) => !!(rec.taken && rec.taken[i])) };
}

/* 圖上這一格要畫什麼：只有日期／休假／時段 */
function cellKind(st, cell, today) {
  if (!cell.open || (st.style.hidePast && cell.key < today)) return "date";
  return resolveDay(st, cell.key).off ? "off" : "slots";
}

function dayLabel(d, mk) {
  return d.getDate() === 1 && d.getMonth() !== parseKey(mk).getMonth() ? `${d.getMonth() + 1}月` : String(d.getDate());
}

/* ---------- 字型 ---------- */
const fontJobs = {};
function loadFont(id) {
  if (!fontJobs[id]) {
    const face = new FontFace("nw-" + id, `url(fonts/${id}.woff2)`);
    fontJobs[id] = face.load().then(f => { document.fonts.add(f); return true; })
      .catch(e => { delete fontJobs[id]; throw e; });
  }
  return fontJobs[id];
}
function neededFonts(style) {
  const a = [style.fontTitle, style.fontZh, "zh-huninn"];
  if (style.fontNum !== "zh") a.push(style.fontNum);
  return [...new Set(a)];
}
const ensureFonts = style => Promise.all(neededFonts(style).map(loadFont));

const family = id => `"nw-${id}", "nw-zh-huninn", sans-serif`;

/* 以參考字的實際筆畫高度決定字級，讓不同字型看起來一樣大 */
function fit(ctx, id, ref, inkH) {
  ctx.font = `100px ${family(id)}`;
  let m = ctx.measureText(ref);
  const size = 100 * inkH / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
  ctx.font = `${size}px ${family(id)}`;
  m = ctx.measureText(ref);
  return { id, size, mid: (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 };
}

function widthOf(ctx, text, gap) {
  if (!gap) return ctx.measureText(text).width;
  const cs = [...text];
  return cs.reduce((s, c) => s + ctx.measureText(c).width, 0) + gap * (cs.length - 1);
}

function put(ctx, f, text, x, cy, { align = "center", gap = 0, skew = 0, maxW = 0, bold = 0, sx = 1 } = {}) {
  ctx.font = `${f.size}px ${family(f.id)}`;
  let w = widthOf(ctx, text, gap);
  const k = maxW && w > maxW ? maxW / w : 1;
  ctx.save();
  ctx.translate(x, cy + f.mid * k);
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.scale(k * sx, k);
  let px = align === "center" ? -w / 2 : 0;
  const draw = (t, at) => {
    ctx.fillText(t, at, 0);
    if (bold) { ctx.lineWidth = bold; ctx.strokeText(t, at, 0); }
  };
  if (!gap) draw(text, px);
  else for (const c of text) { draw(c, px); px += ctx.measureText(c).width + gap; }
  ctx.restore();
}

/* ---------- 背景 ---------- */
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

const presetCache = {};
function presetCanvas(p) {
  if (presetCache[p.id]) return presetCache[p.id];
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"), r = rng(p.seed);
  const g = x.createLinearGradient(W, 0, 0, H);
  g.addColorStop(0, p.base[1]); g.addColorStop(.45, p.base[0]); g.addColorStop(1, p.base[2]);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const soft = (cx, cy, rx, ry, ang, color, a) => {
    x.save(); x.translate(cx, cy); x.rotate(ang); x.scale(rx, ry);
    const s = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    s.addColorStop(0, color); s.addColorStop(.6, color); s.addColorStop(1, color + "00");
    x.globalAlpha = a; x.fillStyle = s; x.beginPath(); x.arc(0, 0, 1, 0, 7); x.fill(); x.restore();
  };
  // 窗光與枝影
  for (let i = 0; i < 7; i++) soft(200 + r() * 900, 150 + i * 270 + r() * 120, 520 + r() * 300, 45 + r() * 55, -.55 + r() * .15, i % 2 ? "#ffe2c8" : "#3c2620", i % 2 ? .22 : .2);
  // 花叢：左上角與左側
  const cluster = (cx, cy, spread, n, size) => {
    for (let i = 0; i < n; i++) {
      const fx = cx + (r() - .5) * spread, fy = cy + (r() - .5) * spread * .8;
      const col = p.petal[Math.floor(r() * p.petal.length)], s = size * (.6 + r() * .8), a0 = r() * 7;
      for (let k = 0; k < 5; k++) {
        const a = a0 + k * 1.2566;
        soft(fx + Math.cos(a) * s * .55, fy + Math.sin(a) * s * .55, s * .62, s * .45, a, col, .55 + r() * .3);
      }
    }
  };
  cluster(130, 140, 430, 22, 70); cluster(620, 40, 380, 9, 62); cluster(-30, 560, 260, 9, 58); cluster(-40, 1330, 220, 5, 52);
  return (presetCache[p.id] = c);
}

function boxBlur(img, r) {
  const { width: w, height: h, data } = img;
  const tmp = new Uint8ClampedArray(data.length);
  const pass = (src, dst, len, lines, step, lineStep) => {
    const n = 2 * r + 1;
    for (let l = 0; l < lines; l++) {
      const o = l * lineStep;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += src[o + Math.min(len - 1, Math.max(0, i)) * step + c];
        for (let i = 0; i < len; i++) {
          dst[o + i * step + c] = sum / n;
          sum += src[o + Math.min(len - 1, i + r + 1) * step + c] - src[o + Math.max(0, i - r) * step + c];
        }
      }
      for (let i = 0; i < len; i++) dst[o + i * step + 3] = 255;
    }
  };
  for (let k = 0; k < 3; k++) { pass(data, tmp, w, h, 4, w * 4); pass(tmp, data, h, w, w * 4, 4); }
}

/* 不用 ctx.filter（iPhone Safari 不支援），自己縮圖＋方框模糊 */
let bgCache = { key: "", canvas: null };
function backgroundCanvas(src, key, blur, posX, posY) {
  const k = [key, blur, posX, posY].join("|");
  if (bgCache.key === k) return bgCache.canvas;
  const f = blur < 6 ? 1 : blur < 14 ? 2 : 4;
  const c = document.createElement("canvas"); c.width = W / f; c.height = H / f;
  const x = c.getContext("2d", { willReadFrequently: true });
  const s = Math.max(c.width / src.width, c.height / src.height);
  const dw = src.width * s, dh = src.height * s;
  x.imageSmoothingQuality = "high";
  x.drawImage(src, (c.width - dw) * posX / 100, (c.height - dh) * posY / 100, dw, dh);
  const r = Math.round(blur / f);
  if (r > 0) { const img = x.getImageData(0, 0, c.width, c.height); boxBlur(img, r); x.putImageData(img, 0, 0); }
  bgCache = { key: k, canvas: c };
  return c;
}

/* ---------- 出圖 ---------- */
const L = { panel: { x: 96, y: 418, w: 868, h: 1378 }, col0: 198, colStep: 111, titleY: 368, weekY: 497, row0: 572, rowStep: 187.4, footY: 1675 };

/* 取某區塊的平均相對亮度（0~1），用來自動選白字或深字 */
function lumaOf(canvas, x, y, w, h) {
  const t = document.createElement("canvas"); t.width = t.height = 6;
  const c = t.getContext("2d", { willReadFrequently: true });
  c.drawImage(canvas, x, y, w, h, 0, 0, 6, 6);
  const d = c.getImageData(0, 0, 6, 6).data, lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += lin(d[i]); g += lin(d[i + 1]); b += lin(d[i + 2]); }
  const n = d.length / 4;
  return .2126 * r / n + .7152 * g / n + .0722 * b / n;
}
const INK = { light: "#fffdfb", dark: "#3b2a24" };

function drawCard(canvas, st, mk, bgSrc, bgKey, today = keyOf(new Date())) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d"), s = st.style;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(backgroundCanvas(bgSrc, bgKey, s.blur, s.posX, s.posY), 0, 0, W, H);
  const pickInk = (luma) => s.textMode === "dark" || (s.textMode === "auto" && luma > .35) ? INK.dark : INK.light;
  const titleInk = pickInk(lumaOf(canvas, 300, 320, 480, 100)); // 標題在背景上
  const p = L.panel;
  ctx.fillStyle = `rgba(${panelRgb(s)},${s.alpha / 100})`;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  const ink = pickInk(lumaOf(canvas, p.x, p.y, p.w, p.h)); // 其餘文字在色塊上

  ctx.fillStyle = ctx.strokeStyle = titleInk;
  ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";

  const tf = FONTS.title.find(f => f.id === s.fontTitle);
  const title = fit(ctx, tf.id, "H", tf.h || 34);
  ctx.fillStyle = ctx.strokeStyle = titleInk;
  put(ctx, title, MONTHS[parseKey(mk).getMonth()], 533, L.titleY, { gap: tf.gap, skew: tf.skew, maxW: 720, bold: .8 });

  ctx.fillStyle = ctx.strokeStyle = ink;
  const colX = c => L.col0 + c * L.colStep + 8;
  const zh = s.fontZh;
  const head = fit(ctx, zh, "國", 41), off = fit(ctx, zh, "假", 29), foot = fit(ctx, zh, "國", 24), dayZh = fit(ctx, zh, "0", 22);
  const time = fit(ctx, s.fontNum === "zh" ? zh : s.fontNum, "0", 19);
  WEEK.forEach((t, c) => put(ctx, head, t, colX(c), L.weekY));

  const weeks = gridOf(st, mk);
  const step = weeks.length >= 6 ? L.rowStep : Math.min(212, L.rowStep * 6 / weeks.length);
  weeks.forEach((week, r) => {
    const y = L.row0 + r * step;
    week.forEach((cell, c) => {
      if (!cell) return;
      const x = colX(c) + 4;
      put(ctx, dayZh, dayLabel(cell.date, mk), x, y, { skew: -.14, gap: 3.5, sx: 1.12, bold: .2 });
      const kind = cellKind(st, cell, today);
      if (kind === "date") return;
      const d = resolveDay(st, cell.key);
      if (kind === "off") put(ctx, off, "休假", x - 4, y + 73, { maxW: 100, bold: .25 });
      else d.slots.forEach((t, i) => put(ctx, time, d.taken[i] ? "-" : t, x - 2, y + 45 + i * 27.5 - (d.taken[i] ? 5 : 0), { gap: 1, maxW: 100 }));
    });
  });

  st.footer.forEach((t, i) => { if (t.trim()) put(ctx, foot, t, 180, L.footY + i * 36.5, { align: "left", gap: 3, maxW: 750 }); });
  return { title: titleInk, text: ink };
}
