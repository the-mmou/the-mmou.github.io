/* 排班出圖：介面與本機儲存（資料只存在這台裝置） */
const APP_VERSION = "2026-12-06-d";
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), attrs);
  e.append(...kids.filter(k => k != null));
  return e;
};
const clone = o => JSON.parse(JSON.stringify(o));
const DEF_SLOTS = ["10:30", "14:30", "18:00"];
const DEF_FOOT = ["/ 時段可做微調", "/ 預約前請詳閱預約須知"];

function freshState() {
  return {
    v: 1, month: keyOf(new Date()).slice(0, 7),
    defaults: [...Array(7)].map(() => [...DEF_SLOTS]),
    footer: [...DEF_FOOT], openUntil: {}, days: {},
    style: { bg: "preset:cocoa", posX: 50, posY: 50, blur: 18, alpha: 54, panel: "cocoa", panelColor: "#8a5a6a", hidePast: true, textMode: "auto", fontTitle: "en-gaegu", fontZh: "zh-jason1", fontNum: "num-comme" },
  };
}

/* ---------- 儲存 ---------- */
let db = null, state = freshState(), photos = []; // photos: {id, blob, url}
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function openDB() {
  const r = indexedDB.open("nw-schedule", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("photos", { keyPath: "id" }); };
  return req(r);
}
const store = (name, mode = "readonly") => db.transaction(name, mode).objectStore(name);
function storeFail() { $("#storeWarn").hidden = false; }
function save() {
  if (!db) return;
  try { store("kv", "readwrite").put(clone(state), "state").onerror = storeFail; } catch { storeFail(); }
}

/* 驗證並補齊讀進來的資料（匯入檔可能是壞的） */
function sanitize(raw) {
  const s = freshState();
  const isTime = t => typeof t === "string" && /^\d{1,2}:\d{2}$/.test(t);
  const times = a => Array.isArray(a) ? a.filter(isTime).slice(0, 3) : null;
  if (!raw || typeof raw !== "object") return s;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(raw.month)) s.month = raw.month;
  if (Array.isArray(raw.defaults) && raw.defaults.length === 7) s.defaults = raw.defaults.map(a => times(a) || [...DEF_SLOTS]);
  if (Array.isArray(raw.footer)) s.footer = [0, 1].map(i => String(raw.footer[i] ?? "").slice(0, 40));
  for (const [k, v] of Object.entries(raw.openUntil || {})) if (/^\d{4}-\d{2}$/.test(k) && /^\d{4}-\d{2}-\d{2}$/.test(v)) s.openUntil[k] = v;
  for (const [k, v] of Object.entries(raw.days || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v) continue;
    const r = {};
    if (typeof v.off === "boolean") r.off = v.off;
    if (times(v.slots)?.length) r.slots = times(v.slots);
    if (Array.isArray(v.taken)) r.taken = v.taken.slice(0, 3).map(Boolean);
    s.days[k] = r;
  }
  const st = raw.style || {}, num = (v, min, max, d) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
  const pick = (v, list, d) => list.includes(v) ? v : d;
  const o = s.style;
  if (typeof st.bg === "string") o.bg = st.bg;
  o.posX = num(st.posX, 0, 100, o.posX); o.posY = num(st.posY, 0, 100, o.posY);
  o.blur = num(st.blur, 0, 40, o.blur); o.alpha = num(st.alpha, 0, 90, o.alpha);
  o.panel = pick(st.panel, [...Object.keys(PANELS), "custom"], o.panel);
  if (/^#[0-9a-f]{6}$/i.test(st.panelColor)) o.panelColor = st.panelColor;
  if (typeof st.hidePast === "boolean") o.hidePast = st.hidePast;
  o.textMode = pick(st.textMode, ["auto", "white", "dark"], o.textMode);
  o.fontTitle = pick(st.fontTitle, FONTS.title.map(f => f.id), o.fontTitle);
  o.fontZh = pick(st.fontZh, FONTS.zh.map(f => f.id), o.fontZh);
  o.fontNum = pick(st.fontNum, FONTS.num.map(f => f.id), o.fontNum);
  return s;
}

/* ---------- 背景照片 ---------- */
function fixBg() { // 設定碼不含照片：找不到照片就改回內建背景
  if (state.style.bg.startsWith("photo:") && !photos.some(p => p.id === state.style.bg)) state.style.bg = PRESETS[0].id;
}
const imgCache = {};
function loadImage(url) {
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("圖片讀取失敗")); i.src = url; });
}
async function bgSource(id) {
  const p = photos.find(p => p.id === id);
  if (p) return [await (imgCache[p.id] ||= loadImage(p.url)), p.id];
  const pre = PRESETS.find(x => x.id === id) || PRESETS[0];
  return [presetCanvas(pre), pre.id];
}
/* 縮到夠用的大小並轉成 JPEG，省空間 */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, Math.max(1080 / img.naturalWidth, 1920 / img.naturalHeight));
    const c = el("canvas", { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("轉檔失敗")), "image/jpeg", .9));
  } finally { URL.revokeObjectURL(url); }
}
async function addPhoto(blob, id = "photo:" + Date.now() + Math.random().toString(36).slice(2, 6)) {
  photos.push({ id, blob, url: URL.createObjectURL(blob) });
  // 以 ArrayBuffer 存放：部分 iOS／WebKit 不能把 Blob 直接放進 IndexedDB
  if (db) try { const buf = await blob.arrayBuffer(); await req(store("photos", "readwrite").put({ id, buf, type: blob.type })); } // 先轉好再開交易，否則交易會在等待時結束
  catch (e) { console.warn(e); toast("照片沒有存起來，下次打開要重新選一次"); }
  return id;
}

/* ---------- 預覽 ---------- */
let drawQueued = false, drawing = Promise.resolve();
async function paint(canvas) {
  const snap = clone(state);
  await ensureFonts(snap.style);
  const [src, key] = await bgSource(snap.style.bg);
  drawCard(canvas, snap, snap.month, src, key);
}
const previewVisible = () => $("aside").offsetHeight > 0;
function redraw() {
  if (drawQueued || !previewVisible()) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawing = drawing.then(async () => {
      drawQueued = false;
      try { await paint($("#preview")); $("#previewMsg").hidden = true; }
      catch (e) { console.error(e); $("#previewMsg").textContent = "字型或照片載入失敗，請連上網路後重新打開。"; $("#previewMsg").hidden = false; }
    });
  });
}

/* ---------- 提示與對話框 ---------- */
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 2200);
}
function openSheet(build) {
  const box = $("#sheet .box"); box.replaceChildren(); build(box); $("#sheet").hidden = false;
}
const closeSheet = () => $("#sheet").hidden = true;
function ask(title, yes, fn) {
  openSheet(box => box.append(
    el("h3", { textContent: title }),
    el("button", { className: "wide primary", textContent: yes, onclick: () => { closeSheet(); fn(); } }),
    el("button", { className: "wide", textContent: "取消", onclick: closeSheet })));
}

/* ---------- 修改與復原 ---------- */
const history_ = [];
function change(fn) {
  history_.push(clone({ month: state.month, days: state.days, openUntil: state.openUntil, defaults: state.defaults, footer: state.footer }));
  if (history_.length > 50) history_.shift();
  fn(); save(); render();
}
function undo() {
  const h = history_.pop(); if (!h) return;
  Object.assign(state, h); save(); render(); toast("已復原上一步");
}
const record = key => state.days[key] ||= {};
function toggleOff(key) { const d = resolveDay(state, key); change(() => record(key).off = !d.off); }
/* 只有單獨改過時間的日子才記 slots；只標「-」的日子會跟著預設時段走 */
function setSlots(key, slots, taken) {
  const timesChanged = slots.join() !== resolveDay(state, key).slots.join();
  Object.assign(record(key), { taken }, timesChanged ? { slots } : {});
}
/* 改預設時段時，把「-」記號跟到對應的新時段 */
function setDefaults(targets, list) {
  const marked = Object.keys(state.days).filter(k => state.days[k].taken && !state.days[k].slots).map(k => [k, resolveDay(state, k)]);
  targets.forEach(i => state.defaults[i] = [...list]);
  for (const [k, before] of marked) {
    const after = resolveDay(state, k).slots;
    const renamed = before.slots.length === after.length ? before.slots.filter(t => !after.includes(t)).map(t => before.taken[before.slots.indexOf(t)]) : [];
    state.days[k].taken = after.map(t => before.slots.includes(t) ? before.taken[before.slots.indexOf(t)] : !!renamed.shift());
  }
}
function toggleTaken(key, i) {
  const d = resolveDay(state, key);
  change(() => { const t = [...d.taken]; t[i] = !t[i]; record(key).taken = t; });
}

/* ---------- 排班頁 ---------- */
let mode = "tap", range = [];
const shortDate = k => { const d = parseKey(k); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`; };
const HINTS = {
  tap: "點日期＝休假／上班\n點時間＝被約走（變成 -），再點一次恢復",
  range: "先點休假第一天，再點最後一天",
  day: "點任一天的日期，修改那天的時間",
  until: "點日曆上「最後開放預約的那天」，\n或按下面的快速按鈕",
};

function onDate(key) {
  if (mode === "until") { mode = "tap"; change(() => state.openUntil[state.month] = key); toast("開放預約到 " + shortDate(key)); }
  else if (mode === "range") { range = range.length === 1 ? [range[0], key].sort() : [key]; render(); }
  else if (mode === "day") daySheet(key);
  else if (key > openUntilOf(state, state.month)) toast("這天還沒開放，要開放請按上面「開放預約到」");
  else toggleOff(key);
}

function renderCal() {
  const cal = $("#cal"); cal.replaceChildren(...WEEK.map(w => el("div", { className: "wh", textContent: w })));
  const today = keyOf(new Date());
  for (const week of gridOf(state, state.month, mode === "until" ? 6 : 0)) for (const c of week) {
    if (!c) { cal.append(el("div", { className: "day blank" })); continue; }
    const d = resolveDay(state, c.key);
    const sel = mode === "range" && range.length && c.key >= range[0] && c.key <= (range[1] || range[0]);
    const box = el("div", { className: ["day", c.inMonth ? "" : "next", c.open ? "" : "closed", c.key < today ? "past" : "", sel ? "sel" : ""].join(" ") });
    box.dataset.key = c.key;
    box.append(el("button", { className: "num", textContent: dayLabel(c.date, state.month), onclick: () => onDate(c.key) }));
    const act = fn => () => (mode === "tap" ? fn() : onDate(c.key));
    if (!c.open) box.append(el("div", { className: "none", textContent: "未開放" }));
    else if (d.off) box.append(el("button", { className: "offb", textContent: "休假", onclick: act(() => toggleOff(c.key)) }));
    else d.slots.forEach((t, i) => box.append(el("button", { className: "slot" + (d.taken[i] ? " taken" : ""), textContent: d.taken[i] ? "-" : t, ariaLabel: `${shortDate(c.key)} ${t}${d.taken[i] ? " 已約走" : ""}`, onclick: act(() => toggleTaken(c.key, i)) })));
    cal.append(box);
  }
}

/* ---------- 時間清單編輯器（單日與預設共用） ---------- */
const TIMES = [...Array((23 - 7) * 4 + 1)].map((_, i) => `${pad(7 + Math.floor(i / 4))}:${pad(i % 4 * 15)}`);
function timeSelect(value, onpick) {
  const list = TIMES.includes(value) ? TIMES : [...TIMES, value].sort();
  const s = el("select", { ariaLabel: "時間", onchange: () => onpick(s.value) }, ...list.map(t => el("option", { value: t, textContent: t })));
  s.value = value; return s;
}
function nextTime(slots) { return DEF_SLOTS.find(t => !slots.includes(t) && t > (slots.at(-1) || "")) || DEF_SLOTS.find(t => !slots.includes(t)) || "20:00"; }
function slotEditor(slots, taken, onedit) {
  const wrap = el("div");
  slots.forEach((t, i) => wrap.append(el("div", { className: "slotrow" },
    timeSelect(t, v => { const pairs = slots.map((x, j) => [j === i ? v : x, !!taken?.[j]]).sort((a, b) => a[0].localeCompare(b[0])); onedit(pairs.map(p => p[0]), taken && pairs.map(p => p[1])); }),
    taken && el("button", { className: taken[i] ? "on" : "", textContent: taken[i] ? "已約走" : "可預約", onclick: () => { const k = [...taken]; k[i] = !k[i]; onedit(slots, k); } }),
    el("button", { textContent: "刪除", disabled: slots.length <= 1, onclick: () => onedit(slots.filter((_, j) => j !== i), taken && taken.filter((_, j) => j !== i)) }))));
  if (slots.length < 3) wrap.append(el("button", { className: "wide", textContent: "＋ 增加一個時段", onclick: () => {
    const add = nextTime(slots), pairs = [...slots.map((t, i) => [t, taken?.[i]]), [add, false]].sort((a, b) => a[0].localeCompare(b[0]));
    onedit(pairs.map(p => p[0]), taken && pairs.map(p => !!p[1]));
  } }));
  return wrap;
}

function daySheet(key) {
  openSheet(box => {
    const d = resolveDay(state, key), again = () => daySheet(key);
    box.append(el("h3", { textContent: shortDate(key) }),
      state.days[key]?.slots ? el("p", { className: "note", textContent: "這天的時間是單獨改過的" }) : null,
      el("div", { className: "seg", style: "grid-template-columns:1fr 1fr" },
        el("button", { className: d.off ? "" : "on", textContent: "上班", onclick: () => { change(() => record(key).off = false); again(); } }),
        el("button", { className: d.off ? "on" : "", textContent: "休假", onclick: () => { change(() => record(key).off = true); again(); } })));
    if (!d.off) box.append(
      slotEditor(d.slots, d.taken, (s, t) => { change(() => setSlots(key, [...s], [...t])); again(); }),
      el("button", { className: "wide", textContent: "整天約滿", onclick: () => { change(() => setSlots(key, [...d.slots], d.slots.map(() => true))); again(); } }));
    box.append(
      el("button", { className: "wide", textContent: "這天改回預設", onclick: () => { change(() => delete state.days[key]); again(); } }),
      el("button", { className: "wide primary", textContent: "完成", onclick: closeSheet }));
  });
}

function applyRange(off) {
  if (!range.length) return;
  const a = range[0], b = range[1] || a;
  change(() => { for (let d = parseKey(a); keyOf(d) <= b; d = addDays(d, 1)) record(keyOf(d)).off = off; range = []; mode = "tap"; });
  toast(`${shortDate(a)}${a === b ? "" : " 到 " + shortDate(b)} ${off ? "設為休假" : "改回上班"}`);
}

/* ---------- 外觀頁 ---------- */
/* 自訂色塊：選色盤開著時不能重畫這個元素，否則選色盤會被關掉 */
const customSwatch = el("label", { className: "swatch file", style: "display:flex;min-height:48px;border:1.5px solid var(--soft);border-radius:12px;padding:8px 14px;background:#fff" },
  el("i", { style: "background:#8a5a6a" }), "自訂顏色",
  el("input", { type: "color", ariaLabel: "自訂色塊顏色", oninput: e => {
    Object.assign(state.style, { panel: "custom", panelColor: e.target.value });
    e.target.parentElement.querySelector("i").style.background = e.target.value;
    document.querySelectorAll("#panelList .sel").forEach(b => b.classList.remove("sel"));
    customSwatch.classList.add("sel"); redraw();
  }, onchange: save }));
function setStyle(k, v) { state.style[k] = v; save(); renderLook(); redraw(); }
const thumbs = {};
function presetThumb(p) {
  if (!thumbs[p.id]) { const c = el("canvas", { width: 152, height: 270 }); c.getContext("2d").drawImage(presetCanvas(p), 0, 0, 152, 270); thumbs[p.id] = c.toDataURL("image/jpeg", .7); }
  return thumbs[p.id];
}
function renderLook() {
  const s = state.style;
  if ($("#look").offsetParent === null) return;
  const tile = (id, url, name) => el("button", { className: s.bg === id ? "sel" : "", style: `background-image:url(${url})`, ariaLabel: name, onclick: () => setStyle("bg", id) }, el("span", { textContent: name }));
  const left = $("#bgList").scrollLeft;
  $("#bgList").replaceChildren(...photos.map((p, i) => tile(p.id, p.url, "照片" + (i + 1))), ...PRESETS.map(p => tile(p.id, presetThumb(p), p.name)));
  $("#bgList").scrollLeft = left;
  const mine = photos.some(p => p.id === s.bg);
  $("#bgDelete").hidden = $("#posBox").hidden = !mine;
  for (const k of ["posX", "posY", "blur", "alpha"]) $("#" + k).value = s[k];
  $("#panelList").replaceChildren(...Object.entries(PANELS).map(([id, p]) => el("button", { className: "swatch" + (s.panel === id ? " sel" : ""), onclick: () => setStyle("panel", id) }, el("i", { style: `background:rgb(${p.rgb})` }), p.name)), customSwatch);
  customSwatch.classList.toggle("sel", s.panel === "custom");
  customSwatch.querySelector("i").style.background = s.panelColor;
  customSwatch.querySelector("input").value = s.panelColor;
  $("#textList").replaceChildren(...[["auto", "自動"], ["white", "白字"], ["dark", "深色字"]].map(([id, name]) => el("button", { className: s.textMode === id ? "on" : "", textContent: name, onclick: () => setStyle("textMode", id) })));
  const fontButtons = (box, list, key) => {
    if (!box.children.length) box.append(...list.map(f => {
      const thumb = f.id === "zh" ? "zh-jason1" : f.id;
      const b = el("button", { onclick: () => pickFont(key, f.id) }, el("img", { src: `fonts/thumbs/${thumb}.png`, alt: "" }), el("span", { textContent: f.id === "zh" ? "手寫（跟中文字型一樣）" : f.name }));
      b.dataset.font = f.id; return b;
    }));
    for (const b of box.children) b.classList.toggle("sel", b.dataset.font === s[key]);
  };
  fontButtons($("#fontTitle"), FONTS.title, "fontTitle");
  fontButtons($("#fontZh"), FONTS.zh, "fontZh");
  fontButtons($("#fontNum"), FONTS.num, "fontNum");
}
async function pickFont(key, id) {
  if (id !== "zh") {
    const slow = setTimeout(() => toast("字型下載中…"), 300);
    try { await loadFont(id); } catch { toast("這個字型還沒下載好，請連上網路再試"); return; } finally { clearTimeout(slow); }
  }
  setStyle(key, id);
}

/* ---------- 設定頁 ---------- */
let wdSel = -1; // -1 = 每天
function renderSetup() {
  $("#wdTabs").replaceChildren(...[-1, 0, 1, 2, 3, 4, 5, 6].map(i => el("button", { className: wdSel === i ? "on" : "", textContent: i < 0 ? "每天" : WEEK[i], onclick: () => { wdSel = i; renderSetup(); } })));
  const all = [0, 1, 2, 3, 4, 5, 6], open = all.filter(i => state.defaults[i].length);
  const targets = wdSel >= 0 ? [wdSel] : open.length ? open : all; // 「每天」不動固定公休的日子
  const cur = wdSel < 0 ? state.defaults.find(a => a.length) || [] : state.defaults[wdSel];
  const apply = list => change(() => setDefaults(targets, list));
  const box = $("#defEditor"); box.replaceChildren();
  const name = wdSel < 0 ? "每天" : "星期" + WEEK[wdSel];
  if (wdSel < 0 && new Set(open.map(i => state.defaults[i].join())).size > 1) box.append(el("p", { className: "note", textContent: "目前每個星期幾的時間不完全一樣；在這裡改會讓有營業的日子全部相同。" }));
  if (!cur.length) box.append(el("p", { className: "note", textContent: name + "固定公休" }), el("button", { className: "wide primary", textContent: "改成有營業", onclick: () => apply(DEF_SLOTS) }));
  else {
    box.append(slotEditor(cur, null, apply));
    if (wdSel >= 0) box.append(el("button", { className: "wide", textContent: name + "固定公休", onclick: () => apply([]) }));
  }
  $("#pastHide").classList.toggle("on", state.style.hidePast); $("#pastShow").classList.toggle("on", !state.style.hidePast);
  for (const i of [0, 1]) if (document.activeElement !== $("#foot" + i)) $("#foot" + i).value = state.footer[i];
}

/* ---------- 匯出／匯入 ---------- */
const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canShare = file => !!(navigator.canShare && navigator.canShare({ files: [file] }));
function download(file) {
  const a = el("a", { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const toDataURL = blob => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
async function exportFile() {
  markBackup();
  const data = { app: "nw-schedule", state, photos: await Promise.all(photos.map(async p => ({ id: p.id, data: await toDataURL(p.blob) }))) };
  const file = new File([JSON.stringify(data)], `排班設定-${keyOf(new Date()).replaceAll("-", "")}.json`, { type: "application/json" });
  if (!isMobile || !canShare(file)) { download(file); toast("設定檔已下載"); return; }
  openSheet(box => box.append(el("h3", { textContent: "設定檔準備好了" }),
    el("button", { className: "wide primary", textContent: "分享／儲存設定檔", onclick: async () => {
      try { await navigator.share({ files: [file] }); closeSheet(); } catch (e) { if (e.name !== "AbortError") download(file); }
    } }),
    el("button", { className: "wide", textContent: "關閉", onclick: closeSheet })));
}
async function importFile(f) {
  let data, blobs;
  try {
    data = JSON.parse(await f.text());
    if (data.app !== "nw-schedule" || !data.state) throw 0;
    blobs = await Promise.all((data.photos || []).filter(p => /^photo:\w+$/.test(p.id) && String(p.data).startsWith("data:image/"))
      .map(async p => ({ id: p.id, blob: await (await fetch(p.data)).blob() })));
  } catch { toast("這不是排班設定檔，沒有匯入"); return; }
  ask("匯入後會蓋掉這台裝置現在的班表和設定，確定嗎？", "確定匯入", async () => {
    if (db) await req(store("photos", "readwrite").clear());
    photos.forEach(p => URL.revokeObjectURL(p.url)); photos = [];
    for (const k in imgCache) delete imgCache[k];
    bgCache.key = "";
    for (const p of blobs) await addPhoto(p.blob, p.id);
    state = sanitize(data.state); fixBg(); history_.length = 0; save(); render(); toast("匯入完成");
  });
}

/* ---------- 設定碼（純文字備份，可貼到 LINE） ---------- */
const toB64u = u8 => { let s = ""; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""); };
const fromB64u = t => Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
const pipe = async (u8, stream) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());
async function makeCode() {
  const s = clone(state), cut = keyOf(addDays(new Date(), -45));
  for (const k of Object.keys(s.days)) if (k < cut) delete s.days[k]; // 太舊的日子不帶，讓文字短一點
  if (s.style.bg.startsWith("photo:")) s.style.bg = PRESETS[0].id;
  const raw = new TextEncoder().encode(JSON.stringify({ app: "nw-schedule", state: s }));
  return window.CompressionStream ? "NWS-z:" + toB64u(await pipe(raw, new CompressionStream("gzip"))) + "." : "NWS-p:" + toB64u(raw) + ".";
}
async function readCode(text) {
  const m = text.replace(/\s+/g, "").match(/NWS-([zp]):([A-Za-z0-9_-]+)\./);
  if (!m) throw new Error("no code");
  let u8 = fromB64u(m[2]);
  if (m[1] === "z") u8 = await pipe(u8, new DecompressionStream("gzip"));
  const data = JSON.parse(new TextDecoder().decode(u8));
  if (data.app !== "nw-schedule" || !data.state) throw new Error("bad");
  return data;
}
async function copyCode() {
  const code = await makeCode();
  markBackup();
  openSheet(box => {
    const ta = el("textarea", { className: "code", readOnly: true, value: code });
    box.append(el("h3", { textContent: "設定碼" }), el("p", { className: "note", textContent: "按「複製」，再到 LINE 貼給自己。到另一台裝置按「貼上設定碼匯入」。" }), ta,
      el("button", { className: "wide primary", textContent: "複製", onclick: async () => {
        try { await navigator.clipboard.writeText(code); toast("已複製，可以貼到 LINE 了"); }
        catch { ta.focus(); ta.select(); toast("請長按文字，選「拷貝」"); }
      } }),
      el("button", { className: "wide", textContent: "關閉", onclick: closeSheet }));
  });
}
function pasteCode() {
  openSheet(box => {
    const ta = el("textarea", { className: "code", placeholder: "在這裡貼上設定碼" });
    box.append(el("h3", { textContent: "貼上設定碼" }), ta,
      el("button", { className: "wide primary", textContent: "匯入", onclick: async () => {
        let data; try { data = await readCode(ta.value); } catch { toast("這不是設定碼，請重新複製完整的一段"); return; }
        ask("匯入後會蓋掉這台裝置現在的班表和設定（背景照片不受影響），確定嗎？", "確定匯入", () => {
          state = sanitize(data.state); fixBg(); history_.length = 0; save(); render(); toast("匯入完成");
        });
      } }),
      el("button", { className: "wide", textContent: "取消", onclick: closeSheet }));
  });
}

/* ---------- 備份提醒 ---------- */
let meta = { first: Date.now(), lastBackup: 0, snooze: 0 };
const DAY_MS = 86400000;
function saveMeta() { if (db) try { store("kv", "readwrite").put({ ...meta }, "meta"); } catch {} }
function markBackup() { meta.lastBackup = Date.now(); saveMeta(); $("#backupTip").hidden = true; }
function checkBackup() {
  const hasData = Object.keys(state.days).length > 0 || Object.keys(state.openUntil).length > 0, since = Date.now() - (meta.lastBackup || meta.first);
  const show = hasData && since > 30 * DAY_MS && Date.now() > meta.snooze;
  $("#backupTip").hidden = !show;
  if (show) $("#backupMsg").textContent = meta.lastBackup ? `已經 ${Math.floor(since / DAY_MS)} 天沒有備份班表了，建議匯出一份存起來。` : "班表還沒有備份過，建議匯出一份存起來。";
}

/* ---------- 出圖 ---------- */
function summary() {
  const today = keyOf(new Date()); let off = 0, taken = 0, free = 0;
  for (const week of gridOf(state, state.month)) for (const c of week) {
    if (!c || cellKind(state, c, today) === "date") continue;
    const d = resolveDay(state, c.key);
    if (d.off) off++; else d.taken.forEach(t => t ? taken++ : free++);
  }
  return `開放到 ${shortDate(openUntilOf(state, state.month))}・休假 ${off} 天・已約走 ${taken} 個時段・可預約 ${free} 個時段`;
}
let outURL, outFile;
async function makeImage() {
  const btn = $("#make"); btn.disabled = true; btn.textContent = "製作中";
  try {
    const c = el("canvas");
    await paint(c); // 內含字型載入確認；載不到就不出圖
    const blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("toBlob")), "image/png"));
    outFile = new File([blob], `班表-${state.month}.png`, { type: "image/png" });
    URL.revokeObjectURL(outURL); outURL = URL.createObjectURL(blob);
    $("#outImg").src = outURL; $("#outSummary").textContent = summary();
    const share = isMobile && canShare(outFile), dl = $("#downloadBtn");
    $("#shareBtn").hidden = !share;
    dl.href = outURL; dl.download = outFile.name; dl.classList.toggle("primary", !share);
    $("#outNote").textContent = isMobile ? "也可以長按圖片 →「儲存到照片」。" : "圖片會存到「下載」資料夾。";
    $("#output").hidden = false;
  } catch (e) { console.error(e); toast("出圖失敗：字型或照片沒載入好，請連上網路再試一次"); }
  finally { btn.disabled = false; btn.textContent = "出圖"; }
}

/* ---------- 畫面更新 ---------- */
function render() {
  const m = parseKey(state.month);
  $("#monthName").textContent = `${m.getFullYear()} 年 ${m.getMonth() + 1} 月`;
  const until = $("#untilBtn");
  until.textContent = mode === "until" ? "取消選擇" : `開放預約到 ${shortDate(openUntilOf(state, state.month))}　✎ 更改`;
  document.querySelectorAll("#modes button").forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
  until.classList.toggle("on", mode === "until");
  $("#hint").textContent = HINTS[mode]; $("#hint").style.whiteSpace = "pre-line";
  $("#rangeBar").hidden = mode !== "range"; $("#quickOpen").hidden = mode !== "until";
  $("#rangeOff").disabled = $("#rangeOn").disabled = !range.length;
  $("#undo").disabled = !history_.length;
  renderCal(); renderLook(); renderSetup(); redraw();
}
function setOpen(key) {
  const first = parseKey(state.month), max = keyOf(addDays(addDays(first, -first.getDay()), 41)); // 圖片最多 6 排
  const clamped = key > max; mode = "tap";
  change(() => state.openUntil[state.month] = clamped ? max : key);
  toast(clamped ? `圖片最多放 6 排，只能開放到 ${shortDate(max)}` : "開放預約到 " + shortDate(key));
}
function quickOpen(q) {
  const cur = parseKey(openUntilOf(state, state.month)), m = parseKey(state.month);
  setOpen({ w1: () => keyOf(addDays(cur, 7)), w2: () => keyOf(addDays(cur, 14)), m0: () => monthEndKey(state.month), m1: () => monthEndKey(keyOf(new Date(m.getFullYear(), m.getMonth() + 1, 1))) }[q]());
}
function goMonth(n) { const d = parseKey(state.month); state.month = keyOf(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7); range = []; if (mode === "until") mode = "tap"; save(); render(); }
function setTab(t) {
  document.body.dataset.tab = t; if (t !== "plan") { mode = "tap"; range = []; }
  document.querySelectorAll("nav [data-tab]").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}

function bind() {
  $("#prevM").onclick = () => goMonth(-1);
  $("#nextM").onclick = () => goMonth(1);
  $("#untilBtn").onclick = () => { mode = mode === "until" ? "tap" : "until"; range = []; render(); };
  document.querySelectorAll("#modes button").forEach(b => b.onclick = () => { mode = b.dataset.mode; range = []; render(); });
  $("#undo").onclick = undo;
  document.querySelectorAll(".quick button").forEach(b => b.onclick = () => quickOpen(b.dataset.q));
  $("#pastHide").onclick = () => setStyle("hidePast", true);
  $("#pastShow").onclick = () => setStyle("hidePast", false);
  $("#allTimes").onclick = () => { wdSel = -1; setTab("setup"); };
  $("#rangeOff").onclick = () => applyRange(true);
  $("#rangeOn").onclick = () => applyRange(false);
  $("#rangeCancel").onclick = () => { range = []; mode = "tap"; render(); };
  document.querySelectorAll("nav [data-tab]").forEach(b => b.onclick = () => setTab(b.dataset.tab));
  for (const k of ["posX", "posY", "blur", "alpha"]) {
    $("#" + k).oninput = e => { state.style[k] = +e.target.value; redraw(); };
    $("#" + k).onchange = save;
  }
  $("#bgFile").onchange = async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    toast("照片處理中…");
    try { const id = await addPhoto(await shrink(f)); Object.assign(state.style, { posX: 50, posY: 50 }); setStyle("bg", id); toast("已換上新照片"); }
    catch (err) { console.error(err); toast("這張照片讀不了，請換一張"); }
  };
  $("#bgDelete").onclick = () => ask("要刪除這張背景照片嗎？\n（手機相簿裡的原照片不受影響）", "刪除", async () => {
    const id = state.style.bg, i = photos.findIndex(p => p.id === id); if (i < 0) return;
    URL.revokeObjectURL(photos[i].url); photos.splice(i, 1); delete imgCache[id];
    if (db) await req(store("photos", "readwrite").delete(id));
    setStyle("bg", PRESETS[0].id);
  });
  $("#resetMonth").onclick = () => ask("這個月（含圖上的下月幾天）的休假、被約走記號和單日改的時間，全部清掉改回預設？", "全部套回預設", () => {
    change(() => gridOf(state, state.month).flat().forEach(c => c && delete state.days[c.key]));
    toast("已套回預設（可按排班頁的復原）");
  });
  for (const i of [0, 1]) $("#foot" + i).onchange = e => change(() => state.footer[i] = e.target.value);
  $("#footReset").onclick = () => change(() => state.footer = [...DEF_FOOT]);
  $("#exportBtn").onclick = exportFile;
  $("#copyCode").onclick = copyCode; $("#pasteCode").onclick = pasteCode;
  $("#backupGo").onclick = () => { setTab("setup"); $("#exportBtn").scrollIntoView({ block: "center" }); };
  $("#backupLater").onclick = () => { meta.snooze = Date.now() + 7 * DAY_MS; saveMeta(); $("#backupTip").hidden = true; };
  $("#updateBtn").onclick = () => location.reload();
  $("#importFile").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) importFile(f); };
  $("#make").onclick = makeImage;
  $("#shareBtn").onclick = async () => {
    try { await navigator.share({ files: [outFile] }); }
    catch (e) { if (e.name !== "AbortError") toast("分享沒成功，請長按圖片儲存"); }
  };
  $("#outClose").onclick = () => $("#output").hidden = true;
  $("#sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };
  $("#tipClose").onclick = () => { $("#installTip").hidden = true; try { localStorage.nwTip = "1"; } catch {} };
  matchMedia("(min-width:960px)").addEventListener("change", redraw);
}

/* ---------- 離線 ---------- */
async function prepareOffline() {
  const note = $("#offline");
  if (!("serviceWorker" in navigator)) { note.textContent = "這個瀏覽器不支援離線使用。"; return; }
  try {
    navigator.serviceWorker.addEventListener("message", e => { if (e.data?.v && e.data.v !== APP_VERSION) $("#updateTip").hidden = false; }); // 頁面是舊版：提醒重開
    await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(ok => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
    const ids = [...FONTS.title, ...FONTS.zh, ...FONTS.num].filter(f => f.id !== "zh").map(f => f.id);
    for (const [i, id] of ids.entries()) {
      note.textContent = `離線資料準備中 ${i + 1}/${ids.length}…`;
      for (const url of [`fonts/${id}.woff2`, `fonts/thumbs/${id}.png`]) { const r = await fetch(url); if (!r.ok) throw new Error(url); await r.blob(); }
    }
    note.textContent = "✓ 已可離線使用";
  } catch (e) { console.warn(e); note.textContent = "離線資料還沒下載完，下次連網打開會繼續。"; }
}

async function start() {
  try {
    db = await openDB();
    const saved = await req(store("kv").get("state"));
    if (saved) state = sanitize(saved);
    for (const p of await req(store("photos").getAll())) {
      const blob = p.buf ? new Blob([p.buf], { type: p.type || "image/jpeg" }) : p.blob; // 舊格式直接存 Blob
      photos.push({ id: p.id, blob, url: URL.createObjectURL(blob) });
    }
    const m = await req(store("kv").get("meta")); if (m) meta = { ...meta, ...m }; else saveMeta();
    fixBg();
  } catch (e) { console.warn(e); storeFail(); }
  bind(); $("#ver").textContent = "版本 " + APP_VERSION; setTab("plan"); checkBackup();
  navigator.storage?.persist?.();
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  let dismissed = false; try { dismissed = !!localStorage.nwTip; } catch {}
  $("#installTip").hidden = !(/iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone && !dismissed);
  prepareOffline();
}
start();
