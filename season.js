/* 季節の演出：日付で自動に切りかわる（クリスマスの雪、年末・お正月のあいさつ）。
   端末の日付で判定する。設定でオフにでき、「動きを減らす」設定の端末では雪を降らせない。
   確かめるときは、アドレスの最後に ?season=christmas / yearend / newyear をつける */
const KEY_OFF = "season:off", KEY_SEEN = "season:seen";
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 保存できなくても動く */ } };

// [開始月, 開始日, 終了月, 終了日, 内容]。上にあるものが優先
const SEASONS = [
  { id: "christmas", from: [12, 20], to: [12, 25], snow: true, big: [12, 24, 12, 25], title: "メリークリスマス 🎄", sub: "楽しいクリスマスをお過ごしください", small: "もうすぐクリスマス 🎄" },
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
let canvas, ctx, parts = [], raf = 0, W = 0, H = 0, dpr = 1;
function spawn(first) {
  const snow = season.snow;
  return { x: Math.random() * W, y: first ? Math.random() * H : -10, r: snow ? 1.4 + Math.random() * 3 : 1 + Math.random() * 2.2,
    vy: snow ? 0.5 + Math.random() * 1.1 : 0.25 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6.28, tw: Math.random() * 6.28 };
}
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(season.snow ? 110 : 40, W / (season.snow ? 11 : 28)));
  while (parts.length < n) parts.push(spawn(true));
  parts.length = Math.min(parts.length, n);
}
function frame(t) {
  raf = 0;
  if (document.hidden || !canvas) return;
  ctx.clearRect(0, 0, W, H);
  const dark = document.documentElement.dataset.mode === "dark" || (document.documentElement.dataset.mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  for (const p of parts) {
    p.y += p.vy; p.ph += 0.012; p.x += p.vx + Math.sin(p.ph) * 0.35;
    if (p.y > H + 10 || p.x < -20 || p.x > W + 20) Object.assign(p, spawn(false), { x: Math.random() * W });
    ctx.beginPath();
    if (season.snow) {
      ctx.shadowColor = dark ? "rgba(160,190,255,.55)" : "rgba(60,100,170,.5)"; ctx.shadowBlur = 3;
      ctx.fillStyle = "rgba(255,255,255,.94)";
    } else {
      const a = 0.45 + 0.5 * Math.sin(t / 400 + p.tw);
      ctx.shadowColor = "rgba(255,190,60,.8)"; ctx.shadowBlur = 6; ctx.fillStyle = `rgba(255,205,90,${a})`;
    }
    ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
  }
  raf = requestAnimationFrame(frame);
}
function startFx() {
  if (!season || !(season.snow || season.sparkle) || !motionOk() || !enabled() || canvas) return;
  canvas = document.createElement("canvas"); canvas.className = "season-fx"; canvas.setAttribute("aria-hidden", "true");
  ctx = canvas.getContext("2d"); document.body.append(canvas); resize(); raf = requestAnimationFrame(frame);
}
function stopFx() { if (raf) cancelAnimationFrame(raf); raf = 0; canvas?.remove(); canvas = ctx = null; parts = []; }
addEventListener("resize", () => canvas && resize());
document.addEventListener("visibilitychange", () => { if (!document.hidden && canvas && !raf) raf = requestAnimationFrame(frame); });

/* ---- あいさつ（1日1回、画面の上にしばらく出す） ---- */
function today() { const d = new Date(); return `${season.id}:${d.getFullYear()}${d.getMonth() + 1}${d.getDate()}`; }
function greet() {
  if (!season || !enabled() || document.querySelector(".season-greet")) return;
  if (!new URLSearchParams(location.search).get("season") && get(KEY_SEEN) === today()) return;
  set(KEY_SEEN, today());
  const box = document.createElement("div"); box.className = "season-greet" + (season.big ? " big" : ""); box.setAttribute("role", "status");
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
