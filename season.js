/* 季節の演出：日付で自動に切りかわる（クリスマスの雪、年末・お正月のあいさつ）。
   端末の日付で判定する。設定でオフにでき、「動きを減らす」設定の端末では雪を降らせない。
   確かめるときは、アドレスの最後に ?season=christmas / yearend / newyear をつける */
const KEY_OFF = "season:off", KEY_SEEN = "season:seen";
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 保存できなくても動く */ } };

// [開始月, 開始日, 終了月, 終了日, 内容]。上にあるものが優先
const SEASONS = [
  { id: "christmas", name: "クリスマス", from: [12, 20], to: [12, 25], snow: true, big: [12, 24, 12, 25], title: "メリークリスマス 🎄🎅", sub: "楽しいクリスマスをお過ごしください ⛄", small: "もうすぐクリスマス 🎄" },
  { id: "yearend", name: "年末", from: [12, 26], to: [12, 31], title: "今年もありがとうございました", sub: "どうぞ、よいお年をお迎えください", small: "今年も、あと少しです" },
  { id: "sakura", name: "桜", from: [3, 25], to: [4, 10], petal: true, big: [4, 1, 4, 7], title: "進級おめでとうございます", sub: "新しい学年も、よろしくお願いします", small: "春になりました" },
  { id: "tanabata", name: "七夕", from: [7, 7], to: [7, 7], title: "今日は七夕です", sub: "", small: "今日は七夕です", plain: true },
  { id: "halloween", name: "ハロウィン", from: [10, 31], to: [10, 31], title: "ハッピーハロウィン", sub: "", small: "ハッピーハロウィン", plain: true },
  { id: "autumn", name: "落ち葉", from: [11, 1], to: [11, 23], leaf: true, title: "", sub: "", small: "" },
  { id: "newyear", name: "お正月", from: [1, 1], to: [1, 7], sparkle: true, big: [1, 1, 1, 3], title: "あけましておめでとうございます 🎍", sub: "今年もよろしくお願いします", small: "今年もよろしくお願いします" }
];
const cmp = (m, d) => m * 100 + d;
// 管理者の設定（settings/seasons）：off＝すべて止める、disabled＝季節ごとに止める
let cfg = window.__seasonCfg || {};
const allowed = s => !cfg.off && !(cfg.disabled && cfg.disabled[s.id]);
function current(now = new Date()) {
  const q = new URLSearchParams(location.search).get("season");
  if (q) return SEASONS.find(s => s.id === q) ? { ...SEASONS.find(s => s.id === q), big: true } : null;
  const t = cmp(now.getMonth() + 1, now.getDate());
  const s = SEASONS.find(x => t >= cmp(...x.from) && t <= cmp(...x.to) && allowed(x));
  if (!s) return null;
  const big = !s.big || (t >= cmp(s.big[0], s.big[1]) && t <= cmp(s.big[2], s.big[3]));
  return { ...s, big };
}

let season = current();
const enabled = () => get(KEY_OFF) !== "1";
const motionOk = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---- 雪・きらめき ---- */
// クリスマス：丸い雪。強く降る時間と弱い時間を交互にして、降りはじめが目に入るようにする
let canvas, ctx, parts = [], raf = 0, W = 0, H = 0, dpr = 1, t0 = 0, sleigh = null, nextSleigh = 0;
const CYCLE = 50000, HEAVY = 16000; // 50秒のうち、はじめの16秒は強く降る
const level = t => { const p = (t - t0) % CYCLE, ramp = x => Math.min(1, Math.max(0, x)); return 0.3 + 0.7 * Math.min(ramp(p / 2500), ramp((HEAVY - p) / 2500)); };
function spawn(first) {
  if (season.petal) return { kind: "petal", x: Math.random() * W, y: first ? Math.random() * H : -14, r: 5 + Math.random() * 4, vy: 0.5 + Math.random() * 0.7, vx: 0.2 + Math.random() * 0.5, ph: Math.random() * 6.28, tw: 0, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.04, c: Math.random() };
  if (season.leaf) return { kind: "leaf", x: Math.random() * W, y: first ? Math.random() * H : -14, r: 7 + Math.random() * 5, vy: 0.7 + Math.random() * 0.8, vx: (Math.random() - 0.5) * 0.6, ph: Math.random() * 6.28, tw: 0, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.05, c: Math.random() };
  if (!season.snow) return { kind: "dot", x: Math.random() * W, y: first ? Math.random() * H : -10, r: 1 + Math.random() * 2.2, vy: 0.25 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: Math.random() * 6.28, rot: 0, vr: 0 };
  return { kind: "dot", x: Math.random() * W, y: first ? Math.random() * H : -10, r: 1.8 + Math.random() * 3.2, vy: 0.6 + Math.random() * 1.2, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: 0, rot: 0, vr: 0 };
}
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(season.snow ? 90 : season.petal || season.leaf ? 28 : 40, W / (season.snow ? 9 : season.petal || season.leaf ? 36 : 28)));
  while (parts.length < n) parts.push(spawn(true));
  parts.length = Math.min(parts.length, n);
}
// 桜の花びら（先がくぼんだ形）と落ち葉（とがった葉）を、パスで描く。絵文字は使わない
const PETAL = ["#f7c6d0", "#f4b2c1", "#fbd9e0"], LEAF = ["#c8553d", "#d98a2b", "#a8632f", "#b9782c"];
function drawShape(p, dark) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.ph * 1.7)));
  ctx.shadowBlur = 0; ctx.globalAlpha = dark ? 0.8 : 0.9;
  const r = p.r; ctx.beginPath();
  if (p.kind === "petal") {
    ctx.fillStyle = PETAL[Math.floor(p.c * PETAL.length)];
    ctx.moveTo(0, r); ctx.bezierCurveTo(-r * 1.1, r * 0.2, -r * 0.8, -r, -r * 0.18, -r * 0.8); ctx.lineTo(0, -r * 0.55); ctx.lineTo(r * 0.18, -r * 0.8); ctx.bezierCurveTo(r * 0.8, -r, r * 1.1, r * 0.2, 0, r);
  } else {
    ctx.fillStyle = LEAF[Math.floor(p.c * LEAF.length)];
    ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.9, -r * 0.2, 0, r); ctx.quadraticCurveTo(-r * 0.9, -r * 0.2, 0, -r);
  }
  ctx.fill();
  if (p.kind === "leaf") { ctx.strokeStyle = "rgba(90,40,20,.45)"; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.lineTo(0, r * 1.15); ctx.stroke(); }
  ctx.restore();
}
function drawSleigh(t) {
  if (!season.snow) return;
  if (!sleigh && t >= nextSleigh) { sleigh = { x: W + 40, y: H * (0.1 + Math.random() * 0.12), born: t }; nextSleigh = t + 40000 + Math.random() * 20000; }
  if (!sleigh) return;
  sleigh.x -= Math.max(1.6, W / 330); const y = sleigh.y + Math.sin((t - sleigh.born) / 500) * 10;
  ctx.shadowBlur = 0; ctx.globalAlpha = 1; ctx.font = "34px system-ui, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
  ctx.fillText("🦌🛷", sleigh.x, y);
  for (let i = 1; i <= 5; i++) { ctx.globalAlpha = 0.7 - i * 0.12; ctx.font = "14px system-ui"; ctx.fillText("✨", sleigh.x + 30 + i * 16, y + 8 + Math.sin(i + t / 200) * 4); }
  ctx.globalAlpha = 1;
  if (sleigh.x < -90) sleigh = null;
}
function frame(t) {
  raf = 0;
  if (document.hidden || !canvas) return;
  if (!t0) { t0 = t; nextSleigh = t + 5000; }
  ctx.clearRect(0, 0, W, H);
  const dark = document.documentElement.dataset.mode === "dark" || (document.documentElement.dataset.mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const lv = season.snow ? level(t) : 1, active = Math.ceil(parts.length * lv);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  parts.forEach((p, i) => {
    p.y += p.vy * (0.75 + 0.25 * lv); p.ph += 0.012; p.x += p.vx + Math.sin(p.ph) * 0.45; p.rot += p.vr;
    if (p.y > H + 30 || p.x < -30 || p.x > W + 30) {
      if (i >= active) { p.y = H + 60; return; } // 弱い時間は、画面の外に出た粒をもどさない
      Object.assign(p, spawn(false), { x: Math.random() * W });
    }
    if (p.y > H + 30) return;
    if (p.kind === "petal" || p.kind === "leaf") { drawShape(p, dark); return; }
    if (season.snow) { ctx.shadowColor = dark ? "rgba(160,190,255,.55)" : "rgba(60,100,170,.5)"; ctx.shadowBlur = 3; ctx.fillStyle = "rgba(255,255,255,.95)"; }
    else { const a = 0.45 + 0.5 * Math.sin(t / 400 + p.tw); ctx.shadowColor = "rgba(255,190,60,.8)"; ctx.shadowBlur = 6; ctx.fillStyle = `rgba(255,205,90,${a})`; }
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
  });
  ctx.shadowBlur = 0; drawSleigh(t);
  raf = requestAnimationFrame(frame);
}
function startFx() {
  if (!season || !(season.snow || season.sparkle || season.petal || season.leaf) || !motionOk() || !enabled() || canvas) return;
  canvas = document.createElement("canvas"); canvas.className = "season-fx"; canvas.setAttribute("aria-hidden", "true");
  ctx = canvas.getContext("2d"); document.body.append(canvas); resize(); raf = requestAnimationFrame(frame);
}
function stopFx() { if (raf) cancelAnimationFrame(raf); raf = 0; canvas?.remove(); canvas = ctx = null; parts = []; t0 = 0; sleigh = null; }
addEventListener("resize", () => canvas && resize());
document.addEventListener("visibilitychange", () => { if (!document.hidden && canvas && !raf) raf = requestAnimationFrame(frame); });

/* ---- あいさつ（1日1回、画面の上にしばらく出す） ---- */
function today() { const d = new Date(); return `${season.id}:${d.getFullYear()}${d.getMonth() + 1}${d.getDate()}`; }
function greet() {
  if (!season || !enabled() || document.querySelector(".season-greet") || !(season.big ? season.title : season.small)) return;
  if (!new URLSearchParams(location.search).get("season") && get(KEY_SEEN) === today()) return;
  set(KEY_SEEN, today());
  const box = document.createElement("div"); box.className = "season-greet" + (season.big ? " big" : "") + (season.id === "christmas" ? " xmas" : ""); box.setAttribute("role", "status");
  const t = document.createElement("b"); t.textContent = season.big ? season.title : season.small;
  const close = document.createElement("button"); close.type = "button"; close.className = "link"; close.textContent = "閉じる"; close.setAttribute("aria-label", "あいさつを閉じる");
  box.append(t);
  if (season.big && season.sub) { const s = document.createElement("span"); s.textContent = season.sub; box.append(s); }
  box.append(close);
  const done = () => { box.classList.add("out"); setTimeout(() => box.remove(), 500); };
  close.onclick = done; setTimeout(done, season.big ? 14000 : 7000);
  document.body.append(box);
}

/* ---- 画面が出てから始める（ログイン前には出さない） ---- */
function ready() { const a = document.getElementById("app"); return a && !a.hidden; }
let waited = 0;
const timer = setInterval(() => {
  waited += 500;
  if (ready()) { clearInterval(timer); startFx(); greet(); }
  else if (waited > 120000) clearInterval(timer);
}, 500);

/* ---- 設定のスイッチ ---- */
const sw = document.getElementById("seasonToggle");
if (sw) {
  sw.checked = enabled();
  sw.closest("label").hidden = false;
  sw.onchange = () => { set(KEY_OFF, sw.checked ? null : "1"); if (sw.checked) { if (ready()) { startFx(); greet(); } } else { stopFx(); document.querySelector(".season-greet")?.remove(); } };
}

/* ---- 管理者の画面から見られるように ---- */
function status(now = new Date()) {
  const t = cmp(now.getMonth() + 1, now.getDate()), y = now.getFullYear();
  return SEASONS.map(x => {
    const a = cmp(...x.from), b = cmp(...x.to), inRange = t >= a && t <= b;
    const next = inRange ? null : new Date(t > b ? y + 1 : y, x.from[0] - 1, x.from[1]);
    return { id: x.id, name: x.name, from: x.from, to: x.to, effect: x.snow ? "雪（強弱をつけて降る・そりが横切る）" : x.sparkle ? "金色のきらめき" : x.petal ? "桜の花びら" : x.leaf ? "落ち葉" : "あいさつだけ",
      greeting: x.title ? (x.big ? `${x.title}${x.sub ? "／" + x.sub : ""}` : x.small) : "なし", allowed: allowed(x), now: inRange, next };
  });
}
window.shiraganeSeason = { status, active: () => season?.id || null, off: () => !enabled() };
function applyConfig(c) {
  cfg = c || {}; if (new URLSearchParams(location.search).get("season")) return;
  const was = season?.id; season = current(); window.dispatchEvent(new CustomEvent("season-status"));
  if (was === season?.id) return;
  stopFx(); document.querySelector(".season-greet")?.remove(); if (season && ready()) { startFx(); greet(); }
}
window.addEventListener("season-config", e => applyConfig(e.detail));
window.dispatchEvent(new CustomEvent("season-status"));
