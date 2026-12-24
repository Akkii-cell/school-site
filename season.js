/* 季節の演出：日付で自動に切りかわる（クリスマスの雪、年末・お正月のあいさつ）。
   端末の日付で判定する。設定でオフにでき、「動きを減らす」設定の端末では雪を降らせない。
   確かめるときは、アドレスの最後に ?season=christmas / yearend / newyear をつける */
const KEY_OFF = "season:off", KEY_SEEN = "season:seen";
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 保存できなくても動く */ } };

// [開始月, 開始日, 終了月, 終了日, 内容]。上にあるものが優先
const SEASONS = [
  { id: "christmas", from: [12, 20], to: [12, 25], snow: true, big: [12, 24, 12, 25], title: "メリークリスマス 🎄🎅", sub: "楽しいクリスマスをお過ごしください ⛄", small: "もうすぐクリスマス 🎄" },
  { id: "yearend", from: [12, 26], to: [12, 31], title: "今年もありがとうございました", sub: "どうぞ、よいお年をお迎えください", small: "今年も、あと少しです" },
  { id: "newyear", from: [1, 1], to: [1, 7], sparkle: true, big: [1, 1, 1, 3], title: "あけましておめでとうございます 🎍", sub: "今年もよろしくお願いします", small: "今年もよろしくお願いします" }
];
const cmp = (m, d) => m * 100 + d;
function current(now = new Date()) {
  const q = new URLSearchParams(location.search).get("season");
  if (q) return SEASONS.find(s => s.id === q) ? { ...SEASONS.find(s => s.id === q), big: true } : null;
  const t = cmp(now.getMonth() + 1, now.getDate());
  const s = SEASONS.find(x => t >= cmp(...x.from) && t <= cmp(...x.to));
  if (!s) return null;
  const big = !s.big || (t >= cmp(s.big[0], s.big[1]) && t <= cmp(s.big[2], s.big[3]));
  return { ...s, big };
}

const season = current();
const enabled = () => get(KEY_OFF) !== "1";
const motionOk = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---- 雪・きらめき ---- */
// クリスマス：丸い雪。強く降る時間と弱い時間を交互にして、降りはじめが目に入るようにする
let canvas, ctx, parts = [], raf = 0, W = 0, H = 0, dpr = 1, t0 = 0, sleigh = null, nextSleigh = 0;
const CYCLE = 50000, HEAVY = 16000; // 50秒のうち、はじめの16秒は強く降る
const level = t => { const p = (t - t0) % CYCLE, ramp = x => Math.min(1, Math.max(0, x)); return 0.3 + 0.7 * Math.min(ramp(p / 2500), ramp((HEAVY - p) / 2500)); };
function spawn(first) {
  if (!season.snow) return { kind: "dot", x: Math.random() * W, y: first ? Math.random() * H : -10, r: 1 + Math.random() * 2.2, vy: 0.25 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: Math.random() * 6.28, rot: 0, vr: 0 };
  return { kind: "dot", x: Math.random() * W, y: first ? Math.random() * H : -10, r: 1.8 + Math.random() * 3.2, vy: 0.6 + Math.random() * 1.2, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: 0, rot: 0, vr: 0 };
}
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(season.snow ? 90 : 40, W / (season.snow ? 9 : 28)));
  while (parts.length < n) parts.push(spawn(true));
  parts.length = Math.min(parts.length, n);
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
    if (season.snow) { ctx.shadowColor = dark ? "rgba(160,190,255,.55)" : "rgba(60,100,170,.5)"; ctx.shadowBlur = 3; ctx.fillStyle = "rgba(255,255,255,.95)"; }
    else { const a = 0.45 + 0.5 * Math.sin(t / 400 + p.tw); ctx.shadowColor = "rgba(255,190,60,.8)"; ctx.shadowBlur = 6; ctx.fillStyle = `rgba(255,205,90,${a})`; }
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
  });
  ctx.shadowBlur = 0; drawSleigh(t);
  raf = requestAnimationFrame(frame);
}
function startFx() {
  if (!season || !(season.snow || season.sparkle) || !motionOk() || !enabled() || canvas) return;
  canvas = document.createElement("canvas"); canvas.className = "season-fx"; canvas.setAttribute("aria-hidden", "true");
  ctx = canvas.getContext("2d"); document.body.append(canvas); resize(); raf = requestAnimationFrame(frame);
}
function stopFx() { if (raf) cancelAnimationFrame(raf); raf = 0; canvas?.remove(); canvas = ctx = null; parts = []; t0 = 0; sleigh = null; }
addEventListener("resize", () => canvas && resize());
document.addEventListener("visibilitychange", () => { if (!document.hidden && canvas && !raf) raf = requestAnimationFrame(frame); });

/* ---- あいさつ（1日1回、画面の上にしばらく出す） ---- */
function today() { const d = new Date(); return `${season.id}:${d.getFullYear()}${d.getMonth() + 1}${d.getDate()}`; }
function greet() {
  if (!season || !enabled() || document.querySelector(".season-greet")) return;
  if (!new URLSearchParams(location.search).get("season") && get(KEY_SEEN) === today()) return;
  set(KEY_SEEN, today());
  const box = document.createElement("div"); box.className = "season-greet" + (season.big ? " big" : "") + (season.id === "christmas" ? " xmas" : ""); box.setAttribute("role", "status");
  const t = document.createElement("b"); t.textContent = season.big ? season.title : season.small;
  const close = document.createElement("button"); close.type = "button"; close.className = "link"; close.textContent = "閉じる"; close.setAttribute("aria-label", "あいさつを閉じる");
  box.append(t);
  if (season.big) { const s = document.createElement("span"); s.textContent = season.sub; box.append(s); }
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
