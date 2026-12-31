/* 季節の演出：日付で自動に切りかわる（クリスマスの雪、年末・お正月のあいさつ）。
   端末の日付で判定する。設定でオフにでき、「動きを減らす」設定の端末では雪を降らせない。
   確かめるときは、アドレスの最後に ?season=christmas / yearend / newyear をつける */
const KEY_OFF = "season:off", KEY_SEEN = "season:seen";
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 保存できなくても動く */ } };

// [開始月, 開始日, 終了月, 終了日, 内容]。上にあるものが優先
const SEASONS = [
  { id: "christmas", name: "クリスマス", from: [12, 20], to: [12, 25], snow: true, big: [12, 24, 12, 25], title: "メリークリスマス", sub: "", small: "もうすぐクリスマス" },
  { id: "yearend", name: "年末", from: [12, 26], to: [12, 31], glow: true, title: "今年もありがとうございました", sub: "", small: "今年も、あと少し" },
  { id: "sakura", name: "桜", from: [3, 25], to: [4, 10], petal: true, big: [4, 1, 4, 7], title: "進級おめでとうございます", sub: "", small: "春になりました" },
  { id: "tanabata", name: "七夕", from: [7, 7], to: [7, 7], star: true, title: "今日は七夕です", sub: "", small: "今日は七夕です" },
  { id: "halloween", name: "ハロウィン", from: [10, 31], to: [10, 31], bat: true, title: "ハッピーハロウィン", sub: "", small: "ハッピーハロウィン" },
  { id: "autumn", name: "落ち葉", from: [11, 1], to: [11, 23], leaf: true, title: "", sub: "", small: "" },
  { id: "newyear", name: "お正月", from: [1, 1], to: [1, 7], sparkle: true, big: [1, 1, 1, 3], hero: true, title: "あけましておめでとうございます", sub: "", small: "今年もよろしく" },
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
  if (season.star) return { kind: "star", x: Math.random() * W, y: Math.random() * H * 0.85, r: 2 + Math.random() * 3.5, vy: 0, vx: 0, ph: 0, tw: Math.random() * 6.28, rot: 0, vr: 0 };
  if (season.glow) return { kind: "glow", x: Math.random() * W, y: first ? Math.random() * H : H + 10, r: 2 + Math.random() * 3, vy: -(0.25 + Math.random() * 0.4), vx: 0, ph: Math.random() * 6.28, tw: Math.random() * 6.28, rot: 0, vr: 0 };
  if (season.bat) return { kind: "glow", x: Math.random() * W, y: first ? Math.random() * H : H + 10, r: 1.5 + Math.random() * 2.5, vy: -(0.2 + Math.random() * 0.4), vx: 0, ph: Math.random() * 6.28, tw: Math.random() * 6.28, rot: 0, vr: 0, orange: true };
  if (season.petal) return { kind: "petal", x: Math.random() * W, y: first ? Math.random() * H : -14, r: 7 + Math.random() * 5, vy: 0.5 + Math.random() * 0.7, vx: 0.2 + Math.random() * 0.5, ph: Math.random() * 6.28, tw: 0, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.04, c: Math.random() };
  if (season.leaf) return { kind: "leaf", x: Math.random() * W, y: first ? Math.random() * H : -14, r: 7 + Math.random() * 5, vy: 0.7 + Math.random() * 0.8, vx: (Math.random() - 0.5) * 0.6, ph: Math.random() * 6.28, tw: 0, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.05, c: Math.random() };
  if (!season.snow) return { kind: "dot", x: Math.random() * W, y: first ? Math.random() * H : -10, r: 1 + Math.random() * 2.2, vy: 0.25 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: Math.random() * 6.28, rot: 0, vr: 0 };
  return { kind: "dot", x: Math.random() * W, y: first ? Math.random() * H : -10, r: 1.8 + Math.random() * 3.2, vy: 0.6 + Math.random() * 1.2, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: 0, rot: 0, vr: 0 };
}
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(season.snow ? 90 : season.petal || season.leaf ? 40 : season.star ? 40 : 40, W / (season.snow ? 9 : season.petal || season.leaf ? 26 : season.star ? 14 : 28)));
  while (parts.length < n) parts.push(spawn(true));
  parts.length = Math.min(parts.length, n);
}
// 桜の花びら（先がくぼんだ形）と落ち葉（とがった葉）を、パスで描く。絵文字は使わない
const PETAL = ["#ec8aa3", "#e2708f", "#f09db4"], LEAF = ["#c8553d", "#d98a2b", "#a8632f", "#b9782c"];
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
// 七夕の星（五角星）とながれ星
let shoot = null, nextShoot = 0;
function drawStar(p, t, dark) {
  const a = 0.35 + 0.6 * Math.sin(t / 600 + p.tw) ** 2, r = p.r;
  ctx.save(); ctx.translate(p.x, p.y); ctx.shadowColor = "rgba(255,210,90,.9)"; ctx.shadowBlur = 6; ctx.fillStyle = dark ? `rgba(255,236,170,${a})` : `rgba(240,170,30,${a})`;
  ctx.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r, an = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.closePath(); ctx.fill(); ctx.restore();
}
function drawShoot(t) {
  if (!season.star) return;
  if (!shoot && t >= nextShoot) { shoot = { x: W * (0.4 + Math.random() * 0.6), y: H * Math.random() * 0.3, born: t }; nextShoot = t + 5000 + Math.random() * 5000; }
  if (!shoot) return;
  const k = (t - shoot.born) / 900; if (k > 1) { shoot = null; return; }
  const x = shoot.x - k * W * 0.35, y = shoot.y + k * H * 0.22, g = ctx.createLinearGradient(x, y, x + 90, y - 58);
  g.addColorStop(0, `rgba(255,225,130,${1 - k})`); g.addColorStop(1, "rgba(255,225,130,0)");
  ctx.shadowBlur = 0; ctx.strokeStyle = g; ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 90, y - 58); ctx.stroke();
}
// ハロウィンのこうもり（羽ばたきながら横切る）
let bats = [], nextBat = 0;
function drawBats(t, dark) {
  if (!season.bat) return;
  if (t >= nextBat) { const dir = Math.random() < 0.5 ? 1 : -1; bats.push({ x: dir > 0 ? -30 : W + 30, y: H * (0.1 + Math.random() * 0.5), dir, s: 0.8 + Math.random() * 0.7, ph: Math.random() * 6, sp: 1.4 + Math.random() * 1.2 }); nextBat = t + 1800 + Math.random() * 2500; }
  bats = bats.filter(b => b.x > -60 && b.x < W + 60);
  for (const b of bats) {
    b.x += b.dir * b.sp * Math.max(1, W / 700); const y = b.y + Math.sin(t / 380 + b.ph) * 14, f = Math.sin(t / 90 + b.ph) * 0.6;
    ctx.save(); ctx.translate(b.x, y); ctx.scale(b.dir * b.s, b.s); ctx.shadowBlur = 0; ctx.fillStyle = dark ? "#2b1a40" : "#2a1b3d"; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(10, -14 - 10 * f, 28, -6 - 12 * f); ctx.quadraticCurveTo(22, 2, 17, 4); ctx.quadraticCurveTo(13, 0, 9, 6); ctx.quadraticCurveTo(4, 2, 0, 9);
    ctx.quadraticCurveTo(-4, 2, -9, 6); ctx.quadraticCurveTo(-13, 0, -17, 4); ctx.quadraticCurveTo(-22, 2, -28, -6 - 12 * f); ctx.quadraticCurveTo(-10, -14 - 10 * f, 0, 0); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -2, 4.5, 0, 6.2832); ctx.fill(); ctx.restore();
  }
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
    if (p.y > H + 30 || p.y < -30 || p.x < -30 || p.x > W + 30) {
      if (i >= active) { p.y = H + 60; return; } // 弱い時間は、画面の外に出た粒をもどさない
      Object.assign(p, spawn(false), { x: Math.random() * W });
    }
    if (p.y > H + 30) return;
    if (p.kind === "star") { drawStar(p, t, dark); return; }
    if (p.kind === "glow") { const a = 0.25 + 0.4 * Math.sin(t / 700 + p.tw) ** 2; ctx.shadowColor = p.orange ? "rgba(255,140,30,.9)" : "rgba(255,190,70,.9)"; ctx.shadowBlur = 10; ctx.fillStyle = p.orange ? `rgba(255,150,40,${a + .15})` : `rgba(255,200,100,${a + .15})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill(); return; }
    if (p.kind === "petal" || p.kind === "leaf") { drawShape(p, dark); return; }
    if (season.snow) { ctx.shadowColor = dark ? "rgba(160,190,255,.55)" : "rgba(60,100,170,.5)"; ctx.shadowBlur = 3; ctx.fillStyle = "rgba(255,255,255,.95)"; }
    else { const a = 0.45 + 0.5 * Math.sin(t / 400 + p.tw); ctx.shadowColor = "rgba(255,190,60,.8)"; ctx.shadowBlur = 6; ctx.fillStyle = `rgba(255,205,90,${a})`; }
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
  });
  ctx.shadowBlur = 0; drawSleigh(t); drawShoot(t); drawBats(t, dark);
  raf = requestAnimationFrame(frame);
}
function startFx() {
  if (!season || !(season.snow || season.sparkle || season.petal || season.leaf || season.glow || season.star || season.bat) || !motionOk() || !enabled() || canvas) return;
  canvas = document.createElement("canvas"); canvas.className = "season-fx"; canvas.setAttribute("aria-hidden", "true");
  ctx = canvas.getContext("2d"); document.body.append(canvas); resize(); raf = requestAnimationFrame(frame);
}
function stopFx() { if (raf) cancelAnimationFrame(raf); raf = 0; canvas?.remove(); canvas = ctx = null; parts = []; t0 = 0; sleigh = null; shoot = null; bats = []; nextBat = 0; nextShoot = 0; }
addEventListener("resize", () => canvas && resize());
document.addEventListener("visibilitychange", () => { if (!document.hidden && canvas && !raf) raf = requestAnimationFrame(frame); });

/* ---- あいさつ（1日1回、画面の上にしばらく出す） ---- */
function today() { const d = new Date(), z = n => String(n).padStart(2, "0"); return `${season.id}:${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}`; }
/* ---- 年明け最初に開いたとき：全画面のあけましておめでとう＋クラッカー ---- */
function hero() {
  const box = document.createElement("div"); box.className = "season-hero"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", season.title);
  const cv = document.createElement("canvas"); const t = document.createElement("b"); t.textContent = season.title.replace("あけまして", "あけまして\n");
  const y = document.createElement("small"); y.textContent = String(new Date().getFullYear());
  const close = document.createElement("button"); close.type = "button"; close.className = "btn primary"; close.textContent = "はじめる";
  box.append(cv, y, t, close); document.body.append(box);
  let stop = false, raf2 = 0; const done = () => { stop = true; cancelAnimationFrame(raf2); box.classList.add("out"); setTimeout(() => { box.remove(); window.dispatchEvent(new CustomEvent("season-done")); }, 600); };
  let timer12 = setTimeout(done, 12000);
  const done2 = done; close.onclick = () => { clearTimeout(timer12); done2(); }; box.onclick = e => { if (e.target !== close) { clearTimeout(timer12); done2(); } };
  if (!motionOk()) return;
  const c = cv.getContext("2d"), d = Math.min(devicePixelRatio || 1, 2), w = cv.width = innerWidth * d, h = cv.height = innerHeight * d; c.scale(d, d);
  const cols = ["#e8334a", "#f5b700", "#ffffff", "#ff7aa2", "#3da5ff", "#2ec27e"], bits = [];
  const pop = side => { for (let i = 0; i < 70; i++) { const an = (side < 0 ? -1.05 : -2.09) + (Math.random() - 0.5) * 0.9, sp = (7 + Math.random() * 11) * Math.max(0.8, innerHeight / 800);
    bits.push({ x: side < 0 ? 0 : innerWidth, y: innerHeight, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, r: Math.random() * 6, vr: (Math.random() - .5) * .4, w: 5 + Math.random() * 6, hh: 3 + Math.random() * 4, c: cols[i % cols.length], ph: Math.random() * 6 }); } };
  [[0, -1], [0, 1], [700, -1], [700, 1], [1500, -1], [1500, 1]].forEach(([ms, side]) => setTimeout(() => !stop && pop(side), ms));
  const step = () => { if (stop) return; c.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) { b.vy += 0.22; b.vx *= 0.985; b.vy *= 0.985; b.x += b.vx; b.y += b.vy; b.r += b.vr; b.ph += 0.15; c.save(); c.translate(b.x, b.y); c.rotate(b.r); c.scale(1, Math.cos(b.ph)); c.fillStyle = b.c; c.fillRect(-b.w / 2, -b.hh / 2, b.w, b.hh); c.restore(); }
    while (bits.length && bits[0].y > innerHeight + 30) bits.shift(); raf2 = requestAnimationFrame(step); };
  raf2 = requestAnimationFrame(step);
}
function greet() {
  if (!season || !enabled() || document.querySelector(".season-greet") || !(season.big ? season.title : season.small)) return;
  if (!new URLSearchParams(location.search).get("season") && get(KEY_SEEN) === today()) return;
  const yr = new Date().getFullYear(), previewing = new URLSearchParams(location.search).get("season");
  if (season.hero && season.big && (previewing || get("season:hero") !== String(yr))) { if (!previewing) { set("season:hero", String(yr)); set(KEY_SEEN, today()); } hero(); return; }
  if (!previewing) set(KEY_SEEN, today()); // ?season= の試し表示では、「見た」を記録しない
  const box = document.createElement("div"); box.className = "season-greet" + (season.big ? " big" : "") + (season.id === "christmas" ? " xmas" : ""); box.setAttribute("role", "status");
  const t = document.createElement("b"); t.textContent = season.big ? season.title : season.small;
  const close = document.createElement("button"); close.type = "button"; close.className = "link"; close.textContent = "閉じる"; close.setAttribute("aria-label", "あいさつを閉じる");
  box.append(t);
  if (season.big && season.sub) { const s = document.createElement("span"); s.textContent = season.sub; box.append(s); }
  box.append(close);
  const done = () => { box.classList.add("out"); setTimeout(() => { box.remove(); window.dispatchEvent(new CustomEvent("season-done")); }, 500); };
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
    return { id: x.id, name: x.name, from: x.from, to: x.to, effect: x.glow ? "ゆっくり昇る光の粒" : x.star ? "またたく星とながれ星" : x.bat ? "飛びまわるこうもり" : x.snow ? "雪（強弱をつけて降る・そりが横切る）" : x.sparkle ? "金色のきらめき（初回は全画面のクラッカー）" : x.petal ? "桜の花びら" : x.leaf ? "落ち葉" : "あいさつだけ",
      greeting: x.title ? (x.big ? `${x.title}${x.sub ? "／" + x.sub : ""}` : x.small) : "なし", allowed: allowed(x), now: inRange, next };
  });
}
// 今日、あいさつ（または全画面）がこれから出る／出ている間は true（最初の案内は、そのあとに出す）
const pending = () => !!(season && enabled() && (season.big ? season.title : season.small) && (document.querySelector(".season-greet,.season-hero") || get(KEY_SEEN) !== today()));
window.shiraganeSeason = { pending, status, active: () => season?.id || null, off: () => !enabled() };
function applyConfig(c) {
  cfg = c || {}; if (new URLSearchParams(location.search).get("season")) return;
  const was = season?.id; season = current(); window.dispatchEvent(new CustomEvent("season-status"));
  if (was === season?.id) return;
  stopFx(); document.querySelector(".season-greet")?.remove(); if (season && ready()) { startFx(); greet(); }
}
window.addEventListener("season-config", e => applyConfig(e.detail));
window.dispatchEvent(new CustomEvent("season-status"));
