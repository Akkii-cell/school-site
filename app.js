import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup, signInAnonymously, linkWithPopup } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, doc, query, where, onSnapshot, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { firebaseConfig, ADMIN_UID, VAPID_KEY, APPCHECK_SITE_KEY } from "./config.js";

let acStatus = "off";
const fb = initializeApp(firebaseConfig);
// App Check：サイトの鍵（Fraud Defense＝reCAPTCHA Enterprise）を設定したときだけ有効。空なら何もしない
if (APPCHECK_SITE_KEY) {
  try {
    const ac = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-app-check.js");
    const appCheck = ac.initializeAppCheck(fb, { provider: new ac.ReCaptchaEnterpriseProvider(APPCHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
    acStatus = "checking";
    // 起動時に1回だけトークンを取ってみて、結果を管理者の「状況」に出す（不安定な理由を探るため）
    ac.getToken(appCheck).then(() => { acStatus = "ok"; }, e => { acStatus = "ng:" + String(e?.code || e?.message || e).slice(0, 80); console.warn("App Check token", e); })
      .finally(() => { try { renderStats(); } catch { /* 管理者でないときは何もしない */ } });
  } catch (e) { acStatus = "ng:" + String(e?.code || e?.message || e).slice(0, 80); console.warn("App Check", e); }
}
const auth = getAuth(fb);
const db = getFirestore(fb);

// ボタンやラベルの小さなアイコン（線の太さ1.8にそろえる）
const ICONS = { clip: "m20 11-8.6 8.6a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4L14.5 7", bookmark: "M6 4h12v17l-6-4-6 4z", clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0", pin: "M9 4h6l-1 6 3 3v2h-5v5l-1 1-1-1v-5H5v-2l3-3z" };
const icon = (name, filled) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "ic" + (filled ? " on" : "")); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", ICONS[name]); s.append(p); return s; };
const AVATARS = ["👤","🐱","🐶","🦊","🦁","🐼","🐨","🐻","🐰","🐸","🐵","🐧","🐦","🦖","🦄","✏️","📐","📚","🎒","🎓","🧪","🎨","🎺","🎸","💻","⚽","🏀","⚾","🎾","🏐","🏓","🏸","🏃","💃","🎮","🕹️","🎧","🎬","📸","🔮","🛹","🚀","🛸","✈️","🏎️","🔥","⚡","🌟","🌈","👑"];
const REACTIONS = [["like","👍 いいね"],["checked","👀 確認した"],["thanks","🙏 ありがとう"]];
const TARGET = { "両方": "全体", "7-1": "7-1組", "7-2": "7-2組" };

/* ---------- 小さな道具 ---------- */
const $ = id => document.getElementById(id);
// 入力された文字は必ずテキストとして入れる（HTMLとして解釈させない）
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k.startsWith("aria-") || k === "role") el.setAttribute(k, v);
    else el[k] = v;
  }
  el.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 保存できなくても動く */ } }
};
// ダイアログをマウスやタッチで開いたとき、先頭のボタンに枠が出ないようにする（キーボードで開いたときは枠を残す）
let byKey = false;
addEventListener("keydown", () => { byKey = true; }, true);
addEventListener("pointerdown", () => { byKey = false; }, true);
const openModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () { openModal.call(this); if (!byKey) document.activeElement?.blur?.(); };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const millis = v => v?.toMillis ? v.toMillis() : (v ? new Date(v).getTime() : Date.now());
const when = v => new Date(millis(v)).toLocaleString("ja-JP", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" });

let toastTimer;
function toast(msg) {
  const t = $("toast");
  // ダイアログを開いていても手前に表示する
  (document.querySelector("dialog[open]") || document.body).append(t);
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
function friendly(e) {
  const map = {
    "auth/invalid-credential":"メールアドレスかパスワードが違います。","auth/wrong-password":"メールアドレスかパスワードが違います。","auth/user-not-found":"メールアドレスかパスワードが違います。",
    "auth/invalid-email":"メールアドレスの形式が正しくありません。","auth/email-already-in-use":"このメールアドレスは登録済みです。「ログイン」を押してください。",
    "auth/weak-password":"パスワードは6文字以上にしてください。","auth/too-many-requests":"回数が多すぎます。しばらくしてからお試しください。",
    "auth/popup-closed-by-user":"ログインがキャンセルされました。","auth/cancelled-popup-request":"ログインがキャンセルされました。","auth/popup-blocked":"ポップアップを許可してください。",
    "auth/admin-restricted-operation":"「名前で参加」はまだ準備中です。管理者に知らせてください。","auth/operation-not-allowed":"このログイン方法はまだ準備中です。管理者に知らせてください。",
    "auth/network-request-failed":"通信できません。電波を確認してください。","auth/account-exists-with-different-credential":"別のログイン方法で登録されています。",
    "permission-denied":"この操作はできません。","unavailable":"通信できません。電波を確認してください。"
  };
  return map[e?.code] || "うまくいきませんでした。もう一度お試しください。";
}
// 二重送信を防ぎつつ実行する
async function run(button, errorId, fn) {
  if (button?.disabled) return;
  if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
  if (errorId) $(errorId).textContent = "";
  try { await fn(); }
  catch (e) { console.error(e); logFailure(e); const m = e.userMessage || friendly(e); errorId ? $(errorId).textContent = m : toast(m); }
  finally { if (button) { button.disabled = false; button.removeAttribute("aria-busy"); } }
}
const fail = userMessage => { throw Object.assign(new Error(userMessage), { userMessage }); };

/* ---------- テーマ色（この端末に保存） ---------- */
const THEMES = [["blue","ブルー"],["green","グリーン"],["purple","パープル"],["pink","ピンク"],["orange","オレンジ"],["gray","グラファイト"]];
function applyTheme(id) {
  const theme = THEMES.some(t => t[0] === id) ? id : "blue";
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  $("themeGrid").replaceChildren(...THEMES.map(([key, label]) => h("button", { type: "button", role: "radio", class: "swatch", "aria-checked": String(key === theme),
    onclick: () => { store.set("theme", key); applyTheme(key); applyMode(); } }, h("i", { class: "dot-" + key }), label)));
}
// 表示モード：自動は端末の設定に合わせる
const darkMedia = matchMedia("(prefers-color-scheme: dark)");
function applyMode() {
  const m = ["light", "dark"].includes(store.get("mode")) ? store.get("mode") : "auto";
  document.documentElement.dataset.mode = m === "dark" || (m === "auto" && darkMedia.matches) ? "dark" : "light";
  document.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  const frame = document.getElementById("previewFrame")?.contentDocument;
  if (frame?.documentElement) { frame.documentElement.dataset.mode = document.documentElement.dataset.mode; }
}
document.querySelectorAll("#modeGroup [data-mode]").forEach(b => b.onclick = () => { store.set("mode", b.dataset.mode); applyMode(); });
darkMedia.addEventListener?.("change", applyMode);
applyTheme(store.get("theme")); applyMode();

/* ---------- 状態 ---------- */
let user = null, isOwner = false, isAdmin = false, me = null, view = "loading";
let adminIds = new Set(), presence = {};
let gateSubs = [], appSubs = [], appKey = "";
// 参加の手続き中は、「承認待ち」の画面を一瞬だけ出さずに、読み込み中のままにする（ちらつき防止）
let joining = false, redecide = null;
// 招待コードの比べ方：全角→半角、空白や見えない文字を取り除き、大文字にそろえる
const normCode = t => String(t || "").normalize("NFKC").replace(/[\s\u200b-\u200d\u2060\ufeff]/g, "").toUpperCase();
let onbOpen = false, pushAskOpen = false, pushAskShown = false;
let autoJoin = {}, tokenUids = new Set(), monitors = [], seasonCfg = {};
let posts = [], members = {}, tags = [], reminders = [], announcements = [], inbox = [], periods = [], bars = [], countdowns = [], allPosts = [], laterIds = new Set(), drafts = [], contacts = [], draftId = null;
let current = new Date(), wantedPost = new URLSearchParams(location.hash.slice(1)).get("post");

/* ---- 監視ログ ----
   記録は、ログインしている人が自分の分だけ書ける。読めるのはオーナーだけ（firestore.rules の securityLogs）。
   サイトの中で気づけた「怪しい動き」と不具合の参考記録で、攻撃の完全な証拠ではない。
   種類ごとに30枠を使い回すので、大量に送りつけられてもあふれない。パスワードやメールアドレスは記録しない。 */
const LOG_TYPES = { login_fail: "ログイン失敗", invite_fail: "招待コードの間違い", denied: "権限エラー", error: "画面のエラー", csp: "セキュリティ設定の違反", join: "招待コードで参加", admin: "管理者の操作", suspicious: "不審な動き" };
const LOG_LEVELS = { danger: "危険", warn: "注意", info: "情報" };
let logCount = 0, deniedAt = [], logs = [], canLog = false, logUnsub = null, viewerIds = new Set();
const deviceName = () => {
  const u = navigator.userAgent;
  const os = /iPhone|iPad/.test(u) ? "iOS" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : "不明";
  const br = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\/|CriOS/.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "不明";
  return os + "・" + br;
};
// 端末ごとの番号（1文字）。同じ人の別の端末は、別々に記録される
const devId = (() => {
  let d = store.get("devId");
  if (!/^[0-9a-z]$/.test(d || "")) { d = "0123456789abcdefghijklmnopqrstuvwxyz"[crypto.getRandomValues(new Uint8Array(1))[0] % 36]; store.set("devId", d); }
  return d;
})();
// この端末で起きた回数を覚えておく帳面（同じ内容は1つの記録にまとめて「何回起きたか」を数える）
const readBook = () => { try { const b = JSON.parse(store.get("logBook") || ""); if (b && b.e && b.ptr) return b; } catch { /* 初回など */ } return { ptr: {}, e: {} }; };
const logSent = new Map(), logTimers = new Map();
async function audit(type, level, msg) {
  try {
    if (!user) return;
    msg = String(msg).slice(0, 200);
    const book = readBook(), uid = user.uid;
    // 管理者の操作は、1回ごとに別の記録にして、あとから順番に追えるようにする
    const key = `${uid}|${type}|${msg}` + (type === "admin" ? "|" + Date.now() : "");
    let e = book.e[key];
    if (!e) {
      const slot = (book.ptr[type] || 0) % 30; book.ptr[type] = slot + 1;
      for (const k of Object.keys(book.e)) if (book.e[k].uid === uid && book.e[k].type === type && book.e[k].slot === slot) delete book.e[k]; // 古い記録の枠を使い回す
      e = book.e[key] = { uid, type, msg, slot, count: 0, first: Date.now(), level };
      const keys = Object.keys(book.e);
      if (keys.length > 150) keys.sort((x, y) => book.e[x].first - book.e[y].first).slice(0, keys.length - 150).forEach(k => delete book.e[k]);
    }
    e.count = Math.min(e.count + 1, 1e6); e.level = level;
    store.set("logBook", JSON.stringify(book));
    // 続けて起きたときは、書き込みを減らす（普通は1分に1回、危険は10分に1回）。回数はその間も数えている
    const gap = level === "danger" ? 600000 : 60000, wait = gap - (Date.now() - (logSent.get(key) || 0));
    if (wait <= 0) await sendLog(key);
    else if (!logTimers.has(key)) logTimers.set(key, setTimeout(() => { logTimers.delete(key); sendLog(key); }, wait));
  } catch { /* 記録できなくても、操作は止めない */ }
}
async function sendLog(key) {
  try {
    const e = readBook().e[key];
    if (!e || !user || user.uid !== e.uid || logCount >= 60) return;
    logCount++; logSent.set(key, Date.now());
    await setDoc(doc(db, "securityLogs", `${e.uid}_${e.type}_${devId}_${e.slot}`),
      { type: e.type, level: e.level, uid: e.uid, msg: e.msg, at: serverTimestamp(), ua: deviceName(), dev: devId, count: e.count, first: e.first, pushed: false });
  } catch { /* 記録できなくても、操作は止めない */ }
}
// ログインする前の失敗は誰のものか分からないので、この端末に数だけ覚えておき、ログインできたときに記録する
function noteLoginFail() {
  try { const n = (Number(store.get("loginFails")) || 0) + 1; store.set("loginFails", String(Math.min(n, 99))); } catch { /* 覚えられなくてもよい */ }
}
function flushLoginFails() {
  const n = Number(store.get("loginFails")) || 0;
  if (!n) return;
  store.set("loginFails", "");
  audit("login_fail", n >= 5 ? "warn" : "info", `ログインに${n}回失敗したあと、ログインできた（この端末）`);
}
function logFailure(e) {
  const code = String(e?.code || "");
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/too-many-requests"].includes(code)) { noteLoginFail(); return; }
  if (e?.userMessage || code.startsWith("auth/")) return; // 入力ミスなどの案内は記録しない
  if (code === "permission-denied") {
    const now = Date.now();
    deniedAt = deniedAt.filter(t => now - t < 600000); deniedAt.push(now);
    if (deniedAt.length >= 5) audit("suspicious", "danger", "10分のうちに権限エラーが5回以上出た");
    else audit("denied", "warn", "権限のない操作が拒否された");
    return;
  }
  audit("error", "info", `${code || e?.name || "エラー"}：${String(e?.message || "").slice(0, 120)}`);
}
addEventListener("error", e => {
  if (!e.message || /ResizeObserver/.test(e.message)) return;
  audit("error", "info", `${e.message.slice(0, 100)}（${String(e.filename || "").split("/").pop()}:${e.lineno}）`);
});
addEventListener("unhandledrejection", e => {
  const r = e.reason; if (r?.userMessage) return;
  audit("error", "info", `未処理：${String(r?.code || r?.name || "")} ${String(r?.message || r || "").slice(0, 120)}`);
});
document.addEventListener("securitypolicyviolation", e => {
  const ext = /^(chrome|moz|safari|edge)-extension:/;
  if (ext.test(e.blockedURI) || ext.test(e.sourceFile || "")) return; // ブラウザの拡張機能による違反は無視
  let blocked = e.blockedURI; try { blocked = new URL(e.blockedURI).origin; } catch { /* inline など */ }
  const dir = String(e.violatedDirective).split(" ")[0];
  // 通信・画像・フォント・見た目だけの読み込みは、拡張機能が原因のことが多いので「情報」。スクリプトや埋め込みは「注意」
  const mild = ["connect-src", "img-src", "font-src", "media-src", "style-src-elem", "style-src-attr"].includes(dir);
  audit("csp", mild ? "info" : "warn", `${e.violatedDirective}：${String(blocked).slice(0, 80)}`);
});

// オーナーだけの一覧
// 見られるのは、オーナーと、オーナーが許可した管理者だけ（ルールでも制限している）
function setLogAccess(on) {
  if (on === canLog) return;
  canLog = on; $("logTab").hidden = !on; $("logClear").hidden = !isOwner;
  if (on) logUnsub = onSnapshot(collection(db, "securityLogs"), s => { logs = list(s).filter(l => l.type !== "hb"); renderLog(); }, e => console.error(e));
  else {
    logUnsub?.(); logUnsub = null; logs = []; $("count-log").textContent = "";
    if ($("logTab").getAttribute("aria-selected") === "true") $("dashboard").querySelector("[data-tab]:not([hidden])")?.click();
  }
}
function renderLog() {
  if (!canLog) return;
  const lv = $("logLevel").value, ty = $("logType").value, day = Date.now() - 864e5;
  const matched = logs.filter(l => (!lv || l.level === lv) && (!ty || l.type === ty));
  const shown = matched.slice().sort((a, b) => millis(b.at) - millis(a.at)).slice(0, 300);
  $("logClear").textContent = lv || ty ? `表示中の${matched.length}件を消す` : "ログを全部消す";
  const hot = logs.filter(l => l.level === "danger" && millis(l.at) > day).length;
  $("count-log").textContent = hot || "";
  $("logSummary").textContent = `${logs.length}件・延べ${logs.reduce((n, l) => n + (l.count || 1), 0)}回（直近24時間の「危険」：${hot}件）` + (logs.length > shown.length && shown.length === 300 ? "　新しい300件を表示" : "");
  const who = uid => uid === ADMIN_UID ? "オーナー" : members[uid]?.name ? members[uid].name + "さん" : "未参加の人（" + uid.slice(0, 6) + "）";
  const fmt = v => new Date(millis(v)).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  $("logList").replaceChildren(...(shown.length ? shown.map(l => h("div", { class: "item log " + l.level },
    h("strong", { textContent: `${LOG_LEVELS[l.level] || l.level}　${LOG_TYPES[l.type] || l.type}${l.count > 1 ? `　${l.count}回` : ""}` }),
    h("span", { class: "muted", textContent: `${l.count > 1 && l.first ? `最初 ${fmt(l.first)}　最後 ${fmt(l.at)}` : fmt(l.at)}　${who(l.uid)}　${l.ua || ""}${l.dev ? `（端末${l.dev}）` : ""}` }),
    h("span", { textContent: l.msg }))) : none("記録はありません")));
}
$("logType").replaceChildren(h("option", { value: "", textContent: "種類：すべて" }), ...Object.entries(LOG_TYPES).map(([v, t]) => h("option", { value: v, textContent: t })));
$("logLevel").onchange = $("logType").onchange = renderLog;
$("logClear").onclick = e => run(e.currentTarget, "dashError", async () => {
  const lv = $("logLevel").value, ty = $("logType").value;
  const target = logs.filter(l => (!lv || l.level === lv) && (!ty || l.type === ty));
  if (!isOwner || !target.length || !confirm(lv || ty ? `表示中の${target.length}件を消しますか？（元に戻せません）` : "監視ログをすべて消しますか？（元に戻せません）")) return;
  for (let i = 0; i < target.length; i += 400) { const b = writeBatch(db); target.slice(i, i + 400).forEach(l => b.delete(doc(db, "securityLogs", l.id))); await b.commit(); }
  toast("ログを消しました");
});
const groups = new Map();
let postsLoaded = false;
// 開いた直後に表示する日（次の登校日）は、投稿・休み・長期休みの設定がそろってから決める
// 既読：生徒が投稿を表示したら、1投稿につき1回だけ記録する（管理者が人数を見る）
let readDone = new Set(), readFailed = new Set();
function loadReadDone() {
  if (!readDone.size) { try { readDone = new Set(JSON.parse(store.get("reads:" + user.uid) || "[]")); } catch { readDone = new Set(); } }
}
function markReads(visible) {
  if (!user || isAdmin || isOwner || document.hidden || view !== "app") return;
  loadReadDone();
  const fresh = visible.filter(p => !readDone.has(p.id) && !readFailed.has(p.id));
  if (!fresh.length) return;
  fresh.forEach(p => {
    readDone.add(p.id);
    setDoc(doc(db, "posts", p.id, "reads", user.uid), { at: serverTimestamp() }).then(() => { if (alertCfg.on === true && alertCfg.read === true) tellAdmin("read", p.id); }).catch(() => { readDone.delete(p.id); readFailed.add(p.id); });
  });
  store.set("reads:" + user.uid, JSON.stringify([...readDone].slice(-400)));
}
let datePending = false, ready = {}, autoKey = "", waitTimer = 0;
const cards = new Map(); // postId -> { el, subs, ... }

function show(name) {
  view = name;
  $("gate").hidden = name === "app";
  $("app").hidden = name !== "app";
  document.querySelectorAll("[data-view]").forEach(v => v.hidden = v.dataset.view !== name);
}

/* ---------- ログインと承認 ---------- */
// 名前だけの参加はメールがないので、本人確認に使う短い番号を両方の画面に出す
const checkCode = uid => uid.slice(-4).toUpperCase();
$("nameJoin").onclick = e => run(e.currentTarget, "joinError", () => signInAnonymously(auth));
// LINEの中のブラウザは保存先が別で、Googleログインも使えない
if (/ Line\//.test(navigator.userAgent)) $("lineNote").hidden = false;
onAuthStateChanged(auth, u => {
  // 別の人に切り替わったら画面を丸ごと作り直す（前の人の権限や表示を残さない）
  if (user && (!u || u.uid !== user.uid)) { location.reload(); return; }
  if (!u) { show("login"); return; }
  if (user) return;
  user = u; isOwner = isAdmin = u.uid === ADMIN_UID;
  flushLoginFails();
  if (isOwner) { me = { name: "管理者", avatar: "👑", classId: "管理" }; startApp(); return; }
  show("loading");
  $("setupAccount").textContent = `${u.email || "このブラウザ"} はまだ参加していません。管理者が承認するまで、投稿は見られません。`;
  $("pendingCode").textContent = checkCode(u.uid);
  if (u.isAnonymous) {
    $("pendingBack").textContent = "申請をやめて最初に戻る";
    $("deviceNote").hidden = false;
  }
  const got = {};
  const decide = redecide = () => {
    if (!("s" in got && "m" in got && "r" in got && "a" in got)) return;
    if (got.s) { stopApp(); show("suspended"); }
    else if (got.m) {
      if (view === "pending") toast("アカウントが承認されました");
      // 管理者に任命・解除されたら、権限を残さないように画面を作り直す
      if (view === "app" && isAdmin !== !!got.a) { location.reload(); return; }
      joining = false; isAdmin = !!got.a; me = got.m; startApp();
    }
    else { stopApp(); show(joining && got.r ? "loading" : got.r ? "pending" : "setup"); }
  };
  gateSubs = [["s","suspended"],["m","members"],["r","requests"],["a","admins"]].map(([key, col]) =>
    onSnapshot(doc(db, col, u.uid), { includeMetadataChanges: true }, s => {
      // 通信前の「無い」は信用しない（圏外で申請画面に飛ばさない）
      if (!s.exists() && s.metadata?.fromCache) return;
      // 自分の書き込みがサーバーに届く前の「仮の状態」では、画面を始めない（承認なし参加のとき、届く前に読み込みを始めて、権限エラーになっていた）
      if (s.metadata?.hasPendingWrites) return;
      got[key] = s.exists() ? s.data() : null; decide();
    }, e => {
      console.error(e);
      if (key === "a") { got.a = null; decide(); } else toast(friendly(e));
    }));
});

$("authForm").addEventListener("submit", e => {
  e.preventDefault();
  const register = e.submitter?.value === "register";
  run(e.submitter, "authError", async () => {
    await (register ? createUserWithEmailAndPassword : signInWithEmailAndPassword)(auth, $("email").value.trim(), $("password").value);
  });
});
$("googleLogin").onclick = e => run(e.currentTarget, "authError", () => signInWithPopup(auth, new GoogleAuthProvider()));
$("resetPassword").onclick = e => run(e.currentTarget, "authError", async () => {
  const email = $("email").value.trim();
  if (!email) fail("メールアドレスを入力してから押してください。");
  await sendPasswordResetEmail(auth, email);
  toast("登録がある場合、再設定メールが届きます");
});

$("setupForm").addEventListener("submit", e => {
  e.preventDefault();
  run(e.submitter, "setupError", async () => {
    const name = $("setupName").value.trim();
    if (!name) fail("名前を入力してください。");
    joining = true;
    // 招待コードだけで参加できる設定かどうかは、申請と同時に調べる（待ち時間を減らす）
    const ajP = getDoc(doc(db, "config", "autoJoin")).catch(() => null);
    const rawCode = $("setupCode").value, code = normCode(rawCode);
    const send = () => setDoc(doc(db, "requests", user.uid), {
      name, classId: $("setupClass").value, avatar: "👤", code,
      loginId: user.email || "", agreedAt: serverTimestamp()
    });
    // 入力ミスの記録に、原因を調べる手がかり（コードそのものは残さない）をつける
    const hint = () => `長さ${rawCode.length}・全角${/[^\x00-\x7f]/.test(rawCode) ? "あり" : "なし"}・空白${/\s/.test(rawCode) ? "あり" : "なし"}・App Check ${acStatus === "ok" ? "取得済み" : acStatus.slice(0, 20)}`;
    try {
      try { await send(); }
      catch (err) {
        // 新しくログインした直後は、確認の準備が間に合わず一度だけ拒否されることがある。1回だけ、少し待ってやり直す
        if (err.code !== "permission-denied") throw err;
        await new Promise(r => setTimeout(r, 1200));
        await send();
        audit("invite_fail", "info", `1回目は拒否、自動のやり直しで成功（${hint()}）`);
      }
    } catch (err) {
      joining = false; redecide?.();
      if (err.code === "permission-denied") { audit("invite_fail", "warn", `招待コードの入力ミス（${hint()}）`); fail("招待コードが違います。管理者に確認してください。"); }
      throw err;
    }
    // オーナーが「招待コードだけで参加」をオンにしている間は、承認を待たずに参加する
    try {
      const aj = (await ajP)?.data();
      if (aj?.enabled === true && (aj.until == null || aj.until > Date.now())) {
        const b = writeBatch(db);
        b.set(doc(db, "members", user.uid), { name, classId: $("setupClass").value, avatar: "👤", pushed: false, via: "invite" });
        b.set(doc(db, "memberPrivate", user.uid), { loginId: user.email || "", approvedAt: serverTimestamp() });
        b.delete(doc(db, "requests", user.uid));
        await b.commit(); audit("join", "info", `招待コードで参加：${name}`);
        setTimeout(() => { joining = false; redecide?.(); }, 5000); // 画面が切り替わらなかったときの保険
        return;
      }
    } catch (err) {
      console.warn(err); audit("denied", "warn", "招待コードでの自動参加に失敗：" + (err.code || err.message || "").slice(0, 60));
      toast("自動で参加できませんでした。承認をお待ちください");
    }
    joining = false; redecide?.();
    await tellAdmin("request");
  });
});

$("appealForm").addEventListener("submit", e => {
  e.preventDefault();
  run(e.submitter, "appealError", async () => {
    const reason = $("appealReason").value.trim();
    if (!reason) fail("理由を入力してください。");
    try { await setDoc(doc(db, "appeals", user.uid), { reason, createdAt: serverTimestamp() }); }
    catch (err) { if (err.code === "permission-denied") fail("すでに送信されています。管理者の確認をお待ちください。"); throw err; }
    e.target.reset(); toast("異議申し立てを送信しました");
  });
});

async function logout() {
  // 名前だけの参加は、ログアウトすると同じアカウントに戻れない
  if (user?.isAnonymous && !confirm("ログアウトすると、このアカウントには戻れません。使うには、もう一度申請と承認が必要です。ログアウトしますか？")) return;
  const token = store.get("pushToken");
  if (token) { try { await deleteDoc(doc(db, "pushTokens", token)); } catch (e) { console.warn(e); } store.set("pushToken", ""); }
  // ログアウトしたら、オフラインとして記録する
  if (user && !isOwner) { try { await setDoc(doc(db, "presence", user.uid), { at: serverTimestamp(), online: false }); } catch (e) { console.warn(e); } }
  await signOut(auth);
}
document.querySelectorAll("[data-logout]").forEach(b => b.onclick = () => run(b, null, logout));

// 管理者への通知。失敗しても本体の操作は成功扱いにする
async function tellAdmin(type, postId = "") {
  if (isAdmin) return;
  try { await addDoc(collection(db, "adminInbox"), { type, uid: user.uid, postId, createdAt: serverTimestamp(), pushed: false }); }
  catch (e) { console.warn(e); }
}

/* ---------- メイン画面 ---------- */
function stopApp() {
  appSubs.forEach(f => f()); appSubs = []; appKey = "";
  cards.forEach(c => c.subs.forEach(f => f())); cards.clear();
  $("posts").replaceChildren(); groups.clear(); postsLoaded = false;
  confirms.forEach(v => v.off()); confirms.clear();
  readDone = new Set(); readFailed = new Set(); posts = []; allPosts = []; laterIds = new Set(); drafts = []; contacts = []; periods = []; bars = []; countdowns = []; barSig = cdSig = ""; $("bars").replaceChildren(); $("countdowns").replaceChildren(); announcements = []; inbox = []; ready = {}; $("loadError").textContent = "";
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
}

function listen(ref, fn, failed) {
  appSubs.push(onSnapshot(ref, fn, e => { console.error(e); $("loadError").textContent = "一部の情報を読み込めませんでした。" + friendly(e); failed?.(); }));
}
const list = s => s.docs.map(d => ({ id: d.id, ...d.data() }));

function startApp() {
  const key = isAdmin ? "admin" : me.classId;
  const first = view !== "app";
  // ブラウザに「勝手に消さないで」と頼む（対応していない場合は何もしない）
  if (first) navigator.storage?.persist?.().catch(() => {});
  if (first) { datePending = true; autoKey = ""; current = tomorrow(); }
  if (appKey !== key) {
    stopApp(); appKey = key;
    const mine = where("classTarget", "in", ["両方", me.classId]);
    listen(isAdmin ? collection(db, "posts") : query(collection(db, "posts"), mine), s => {
      postsLoaded = true;
      allPosts = list(s).sort((a, b) => millis(b.createdAt) - millis(a.createdAt)); posts = dueOnly();
      settle("posts"); updateDate();
      renderPosts(); renderNotices(s);
      if (wantedPost && posts.some(p => p.id === wantedPost)) { const id = wantedPost; wantedPost = null; history.replaceState(null, "", location.pathname + location.search); goToPost(id); }
    });
    listen(collection(db, "members"), s => {
      members = Object.fromEntries(list(s).map(m => [m.id, m]));
      cards.forEach(c => { drawComments(c); drawStatus(c); }); if (isAdmin) { renderDashboard(); renderNotices(); }
    });
    listen(collection(db, "tags"), s => { tags = list(s); renderTags(); renderPosts(); });
    const got = name => { settle(name); updateDate(); renderPosts(); };
    appSubs.push(onSnapshot(doc(db, "settings", "adminAlerts"), s => { alertCfg = s.data() || {}; if (isAdmin) drawAlerts(); }, () => {}));
    appSubs.push(onSnapshot(doc(db, "settings", "onboarding"), s => { onbCfg = s.data() || {}; drawOnbPush(); drawOnbAdmin(); }, () => {}));
    appSubs.push(onSnapshot(doc(db, "settings", "seasons"), s => { seasonCfg = s.data() || {}; window.__seasonCfg = seasonCfg; window.dispatchEvent(new CustomEvent("season-config", { detail: seasonCfg })); }, () => {}));
    listen(doc(db, "settings", "holidays"), s => { holidays = s.data() || {}; got("holidays"); drawViewTime(); retime(); }, () => got("holidays"));
    listen(collection(db, "periods"), s => { periods = list(s); updateDate(); renderPosts(); renderPeriodAdmin(); });
    listen(collection(db, "bars"), s => { bars = list(s); renderBars(true); renderBarAdmin(); });
    listen(isAdmin ? collection(db, "countdowns") : query(collection(db, "countdowns"), where("classTarget", "in", ["両方", me.classId])), s => { countdowns = list(s); renderCountdowns(true); renderCountdownAdmin(); });
    if (!isOwner) startPresence();
    listen(doc(db, "laterLists", user.uid), s => { laterIds = new Set(s.data()?.ids || []); renderPosts(); renderLater(); });
    if (isAdmin) { listen(query(collection(db, "drafts"), where("uid", "==", user.uid)), s => { drafts = list(s).sort((a, b) => millis(b.updatedAt) - millis(a.updatedAt)); renderDrafts(); });
      listen(collection(db, "contacts"), s => { contacts = list(s).sort((a, b) => millis(b.at) - millis(a.at)); renderContacts(); }); }
    if (isAdmin) startAdmin();
    else listen(query(collection(db, "announcements"), where("published", "==", true), mine), s => { announcements = list(s); renderNotices(s); });
  }
  document.body.classList.toggle("is-admin", isAdmin);
  $("myAvatar").textContent = me.avatar || "👤";
  show("app");
  if (first) {
    settle(); updateDate(); renderPosts(); registerPush(false); guide();
    // 設定の読み込みが返ってこなくても、いつまでも待たない
    clearTimeout(waitTimer);
    waitTimer = setTimeout(() => { if (datePending) { ready.holidays = true; settle(); renderPosts(); } }, 5000);
  }
}

function guide() {
  const k = "guide_" + user.uid;
  if (!store.get(k)) { toast("確認した予定には 👀 を押して知らせよう"); store.set(k, "1"); }
}

/* 日付 */
const noon = (days = 0) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days); return d; };
const tomorrow = () => noon(1);
// 開いたときに表示する日：明日から順に見て、最初の「登校日」か「投稿がある休みの日」。
// 投稿の開始日〜終了日は表示する期間なので、その中の休みの日も「投稿がある日」になる
// 管理者が決めた時間帯（休みの設定の中に保存。未設定なら、いつでも明日）：その時間帯なら「明日」から、それ以外は「今日」から探す
const toMin = (v, d) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v || ""); return m ? Math.min(+m[1] * 60 + +m[2], 1440) : d; };
const tomorrowWindow = () => [toMin(holidays.tomorrowFrom, 0), toMin(holidays.tomorrowTo, 1440)];
function showsTomorrow(now = new Date()) {
  if (holidays.tomorrowOff === true) return false; // 「ずっと今日」
  const m = now.getHours() * 60 + now.getMinutes(), [from, to] = tomorrowWindow();
  return to > from ? m >= from && m < to : m >= from; // 「まで」が「から」以前なら夜をまたぐ（0:00をすぎると日付が変わるので、その日が「今日」として開く）
}
function defaultDay() {
  for (let i = showsTomorrow() ? 1 : 0; i <= 366; i++) {
    const d = noon(i), key = ymd(d);
    if (!isHoliday(d) || postsOn(key).length) return d;
  }
  return tomorrow();
}
// 時間帯をまたいだら、自分で日付を動かしていない人だけ、表示する日も切りかえる
function retime() {
  if (view !== "app" || datePending) return;
  const key = ymd(defaultDay());
  if (key === autoKey) return;
  if (ymd(current) === autoKey && !hasDraft()) { showDefault(); renderPosts(); }
}
function nextSchoolDay() {
  for (let i = 1; i <= 366; i++) if (!isHoliday(noon(i))) return noon(i);
  return tomorrow();
}
function showDefault() { current = defaultDay(); autoKey = ymd(current); updateDate(); }
function settle(name) {
  if (name) ready[name] = true;
  if (!datePending || !(ready.posts && ready.holidays)) return;
  datePending = false; showDefault();
}
function updateDate() {
  $("dateNum").textContent = current.getDate();
  $("dateLabel").textContent = `${current.getMonth()+1}月 ${"日月火水木金土"[current.getDay()]}曜日`;
  const diff = Math.round((new Date(ymd(current)) - new Date(ymd(new Date()))) / 86400000);
  // 「今日」「明日」などの言い方があればそれを、なければ、期間があるときは期間の名前だけ（年は出さない）、ないときは年を出す
  const rel = ({ "-1": "昨日", "0": "今日", "1": "明日" })[diff] || (diff > 1 && ymd(current) === ymd(nextSchoolDay()) ? "次の登校日" : ""), per = periodName(ymd(current));
  $("dateSub").textContent = [rel || (per ? "" : current.getFullYear() + "年"), per].filter(Boolean).join("・");
  $("dateSub").title = $("dateSub").textContent; // 長い期間名は画面では省略するので、全文はここで見られる
  $("datePick").value = ymd(current);
  // 戻るボタン：行き先は「最初に開いたときの日」（明日。休みなら次の登校日か投稿がある日）
  const home = defaultDay(), ahead = Math.round((new Date(ymd(home)) - new Date(ymd(new Date()))) / 86400000);
  $("today").hidden = datePending || ymd(current) === ymd(home);
  $("today").textContent = ahead <= 0 ? "今日へ" : ahead === 1 ? "明日へ" : !isHoliday(home) ? "次の登校日へ" : "次の投稿の日へ";
}
function swapAnim(dir) { const el = $("posts"); el.classList.remove("swap-next", "swap-prev"); void el.offsetWidth; el.classList.add(dir > 0 ? "swap-next" : "swap-prev"); const n = $("dateNum"); n.classList.remove("pop"); void n.offsetWidth; n.classList.add("pop"); }
function moveTo(d) { const dir = d > current ? 1 : -1; datePending = false; current = d; updateDate(); renderPosts(); swapAnim(dir); }
const addDays = n => { const d = new Date(current); d.setDate(d.getDate() + n); return d; };
$("prevDay").onclick = () => moveTo(addDays(-1));
$("nextDay").onclick = () => moveTo(addDays(1));
$("today").onclick = () => { datePending = false; showDefault(); renderPosts(); };
$("datePick").onchange = e => { if (e.target.value) moveTo(new Date(e.target.value + "T12:00:00")); };

const onDate = p => ymd(current) >= p.startDate && ymd(current) <= p.endDate;

/* 休みの日：毎週の曜日 ＋ 指定した日 － 例外の登校日 */
let holidays = {}, calDate = new Date();
const weeklyDays = () => holidays.weekly || [];
const isHoliday = d => {
  const key = ymd(d);
  return !(holidays.school || []).includes(key) && ((holidays.dates || []).includes(key) || weeklyDays().includes(d.getDay()));
};
// 表示する順番：連絡事項 → 宿題 → 予定
const CATS = ["連絡事項", "宿題", "予定"];
const postsOn = key => posts.filter(p => key >= p.startDate && key <= p.endDate)
  .sort((a, b) => CATS.indexOf(a.category) - CATS.indexOf(b.category));
// 期間（夏休み・テスト期間など）：その日にかかる期間
const periodsOn = key => periods.filter(p => key >= p.start && key <= p.end).sort((a, b) => a.start.localeCompare(b.start));
const periodName = key => periodsOn(key).map(p => p.name).join("・");
const dayAria = (d, count) => `${d.getMonth()+1}月${d.getDate()}日${isHoliday(d) ? "、休み" : ""}${periodName(ymd(d)) ? "、" + periodName(ymd(d)) : ""}${count ? `、投稿${count}件` : ""}`;
// ホームの1週間表示（日曜始まり）
function periodTag(key, cls) {
  const ps = periodsOn(key);
  if (!ps.length) return null;
  const el = h("i", { class: cls, textContent: ps.map(p => p.name).join("・") });
  if (/^#[0-9a-fA-F]{6}$/.test(ps[0].color || "")) el.style.setProperty("--pc", ps[0].color);
  return el;
}
function renderWeek() {
  const start = addDays(-current.getDay());
  $("week").replaceChildren(...Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const key = ymd(d), count = postsOn(key).length;
    return h("button", { type: "button", class: "day" + (count ? " has" : "") + (isHoliday(d) ? " off" : "") + (key === ymd(new Date()) ? " now" : ""),
      "aria-pressed": String(key === ymd(current)), "aria-label": dayAria(d, count), onclick: () => moveTo(d) },
      h("small", { textContent: "日月火水木金土"[i] }), h("b", { textContent: String(d.getDate()) }), periodTag(key, "per"));
  }));
}

/* 大きいカレンダー画面 */
const catClass = c => "c" + ["予定", "宿題", "連絡事項"].indexOf(c);
function renderBigCalendar() {
  const y = calDate.getFullYear(), m = calDate.getMonth();
  $("calTitle").textContent = `${y}年${m+1}月`;
  $("calGrid").replaceChildren(
    ..."日月火水木金土".split("").map(w => h("span", { class: "weekname", textContent: w })),
    ...Array.from({ length: new Date(y, m, 1).getDay() }, () => h("span")),
    ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
      const d = new Date(y, m, i + 1, 12), key = ymd(d), items = postsOn(key);
      return h("button", { type: "button", class: "cell" + (isHoliday(d) ? " off" : "") + (key === ymd(new Date()) ? " now" : ""),
        "aria-pressed": String(key === ymd(calDate)), "aria-label": dayAria(d, items.length),
        onclick: () => {
          calDate = d; renderBigCalendar();
          $("calGrid").querySelector("[aria-pressed=true]")?.focus({ preventScroll: true });
          // 画面が低い端末では、選んだ日の内容が見える位置まで送る
          if ($("calDay").getBoundingClientRect().top > innerHeight - 90) $("calDay").scrollIntoView({ behavior: "smooth", block: "nearest" });
        } },
        h("b", { textContent: String(i + 1) }), periodTag(key, "per"),
        h("span", { class: "evs" }, items.slice(0, 2).map(p => h("span", { class: "ev " + catClass(p.category), textContent: p.title })),
          items.length > 2 && h("span", { class: "more", textContent: `ほか${items.length - 2}件` })),
        h("span", { class: "dots" }, items.slice(0, 3).map(p => h("i", { class: catClass(p.category) }))));
    }),
    // 月末の後ろの空きマスも白で埋める
    ...Array.from({ length: (7 - (new Date(y, m, 1).getDay() + new Date(y, m + 1, 0).getDate()) % 7) % 7 }, () => h("span")));
  const key = ymd(calDate), items = postsOn(key), off = isHoliday(calDate);
  $("calDay").replaceChildren(
    h("h3", {}, `${calDate.getMonth()+1}月${calDate.getDate()}日（${"日月火水木金土"[calDate.getDay()]}）`, off && h("em", { textContent: "休み" })),
    ...(items.length ? CATS.filter(c => items.some(p => p.category === c)).map(c => h("div", { class: "cal-cat" },
      h("h4", { class: catClass(c), textContent: c }),
      items.filter(p => p.category === c).map(p => h("button", { type: "button", class: "cal-item", onclick: () => { $("calendarDialog").close(); current = new Date(calDate); updateDate(); goToPost(p.id); } },
        h("strong", { textContent: p.title }), h("span", {}, formatted(p.body))))))
      : [h("p", { class: "muted", textContent: "予定・連絡・宿題はありません" })]));
  // 休みの設定は管理者だけ
  $("holidayTools").hidden = !isAdmin;
  $("toggleHoliday").textContent = `${calDate.getMonth()+1}月${calDate.getDate()}日を${off ? "登校日にする" : "休みにする"}`;
  document.querySelectorAll("#weekly input").forEach(i => i.checked = weeklyDays().includes(Number(i.value)));
}
function renderCalendar() { renderWeek(); if ($("calendarDialog").open) renderBigCalendar(); }
function openCalendar() {
  closeMenu(); calDate = new Date(current); $("calendarDialog").showModal(); renderBigCalendar(); $("calendarDialog").scrollTop = 0;
}
function moveMonth(n) {
  // 月を動かしたら、同じ日付ではなく、その月の今日（今月のとき）か1日を選ぶ
  const first = new Date(calDate.getFullYear(), calDate.getMonth() + n, 1, 12), now = new Date();
  calDate = first.getFullYear() === now.getFullYear() && first.getMonth() === now.getMonth() ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12) : first;
  $("calGrid").removeAttribute("data-dir"); void $("calGrid").offsetWidth; $("calGrid").dataset.dir = n < 0 ? "prev" : "next";
  renderBigCalendar();
}
$("calPrev").onclick = () => moveMonth(-1);
$("calNext").onclick = () => moveMonth(1);
$("calNow").onclick = () => { calDate = new Date(); renderBigCalendar(); };
async function saveHolidays(next, message) {
  await setDoc(doc(db, "settings", "holidays"), { weekly: weeklyDays(), dates: holidays.dates || [], school: holidays.school || [], tomorrowFrom: holidays.tomorrowFrom ?? null, tomorrowTo: holidays.tomorrowTo ?? null, tomorrowOff: holidays.tomorrowOff === true, ...next });
  toast(message);
}
$("toggleHoliday").onclick = e => run(e.currentTarget, null, async () => {
  const key = ymd(calDate), off = isHoliday(calDate), weekly = weeklyDays().includes(calDate.getDay());
  const dates = (holidays.dates || []).filter(x => x !== key), school = (holidays.school || []).filter(x => x !== key);
  if (off && weekly) school.push(key);
  if (!off && !weekly) dates.push(key);
  await saveHolidays({ dates, school }, off ? "登校日にしました" : "休みにしました");
});
// 「最初に開く日」の時間帯（管理者）
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
function drawViewTime() {
  const [from, to] = tomorrowWindow();
  if (document.activeElement !== $("tomorrowFrom")) $("tomorrowFrom").value = holidays.tomorrowFrom || "";
  if (document.activeElement !== $("tomorrowTo")) $("tomorrowTo").value = holidays.tomorrowTo || "";
  const t = m => m >= 1440 ? "24:00" : hhmm(m), wrap = to <= from && to < 1440;
  const now = showsTomorrow() ? "明日" : "今日";
  $("viewTimeNote").textContent = holidays.tomorrowOff === true ? "いまの設定：いつ開いても「今日」を表示します（今日が休みで投稿もないときは、次の登校日か投稿がある日まで進みます）。"
    : from <= 0 && to >= 1440 ? "いまの設定：いつ開いても「明日」を表示します。"
    : from === to ? "「から」と「まで」が同じです。違う時刻にしてください。"
    : wrap ? `いまの設定：${t(from)}〜翌${t(to)} は「明日」を見せる時間です。0:00をすぎると日付が変わるので、夕方に「明日」だった日が「今日」になり、同じ日が開きます。それ以外の時間（${t(to)}〜${t(from)}）は「今日」です。いま開くと「${now}」です。`
    : `いまの設定：${t(from)}〜${t(to)} は「明日」、それ以外は「今日」を開きます。いま開くと「${now}」です。`;
}
async function saveViewTime() {
  const from = $("tomorrowFrom").value, to = $("tomorrowTo").value;
  if (from && to && from === to) { toast("「から」と「まで」を、違う時刻にしてください"); drawViewTime(); return; }
  await saveHolidays({ tomorrowFrom: from || null, tomorrowTo: to || null, tomorrowOff: false }, "最初に開く日の時間を保存しました");
}
const insertMark = mark => {
  const t = field("body"), s = t.selectionStart ?? t.value.length, e = t.selectionEnd ?? s;
  const before = t.value.slice(0, s), after = t.value.slice(e), pre = before && !before.endsWith("\n") ? "\n" : "", post = after && !after.startsWith("\n") ? "\n" : "";
  t.value = before + pre + mark + post + after;
  t.focus(); const at = (before + pre + mark).length; t.setSelectionRange(at, at);
  t.dispatchEvent(new Event("input", { bubbles: true }));
};
$("insertFileMark").onclick = () => {
  // まだ本文に入れていない、いちばん若い番号のファイルを入れる（1つ目は【ファイル】、2つ目からは【ファイル2】…）
  const text = field("body").value, n = Math.max(fileItems.length, 1);
  for (let i = 1; i <= n; i++) {
    const mark = i === 1 ? FILE_MARK : `【ファイル${i}】`;
    if (!text.includes(mark) && !(i === 1 && text.includes("【ファイル1】"))) return insertMark(mark);
  }
  insertMark(FILE_MARK);
};
$("insertImageMark").onclick = () => insertMark(IMG_MARK);
$("tomorrowFrom").addEventListener("change", () => run(null, null, saveViewTime));
$("tomorrowTo").addEventListener("change", () => run(null, null, saveViewTime));
$("vtEvening").onclick = e => run(e.currentTarget, null, async () => { $("tomorrowFrom").value = "16:00"; $("tomorrowTo").value = "04:00"; await saveViewTime(); });
$("viewTimeReset").onclick = e => run(e.currentTarget, null, async () => { $("tomorrowFrom").value = ""; $("tomorrowTo").value = ""; await saveHolidays({ tomorrowFrom: null, tomorrowTo: null, tomorrowOff: false }, "いつでも「明日」を表示にしました"); });
$("vtToday").onclick = e => run(e.currentTarget, null, async () => { $("tomorrowFrom").value = ""; $("tomorrowTo").value = ""; await saveHolidays({ tomorrowFrom: null, tomorrowTo: null, tomorrowOff: true }, "ずっと「今日」を開く設定にしました"); });
$("weekly").addEventListener("change", () => run(null, null, async () => {
  const weekly = [...document.querySelectorAll("#weekly input:checked")].map(i => Number(i.value));
  await saveHolidays({ weekly }, "毎週の休みを保存しました");
}));

// 右側のまとめ：今日の件数、期限が近い宿題
const NEAR_DAYS = 7; // 「期限が近い」とみなす日数
function renderUpcoming() {
  const t = ymd(new Date());
  const today = posts.filter(p => t >= p.startDate && t <= p.endDate);
  const item = (p, date, cls) => h("button", { type: "button", class: "next", onclick: () => goToPost(p.id) },
    h("span", { class: "when " + cls, textContent: `${+date.slice(5,7)}/${+date.slice(8)}` }), h("span", { textContent: p.title }));
  const panel = (title, rows, empty) => h("section", { class: "panel" }, h("h2", { textContent: title }),
    rows.length ? rows : h("p", { class: "muted", textContent: empty }));
  const near = new Date(); near.setDate(near.getDate() + NEAR_DAYS); const nearKey = ymd(near);
  const works = posts.filter(p => p.category === "宿題" && p.endDate >= t && p.endDate <= nearKey).sort((a, b) => a.endDate.localeCompare(b.endDate)).slice(0, 4);
  $("upcoming").replaceChildren(
    h("section", { class: "panel" }, h("h2", { textContent: "今日" }), h("div", { class: "counts" },
      [["連絡事項", "連絡"], ["宿題", "宿題"], ["予定", "予定"]].map(([c, label]) => h("button", { type: "button", onclick: () => {
        moveTo(new Date());
        document.querySelector(`#posts .group[data-category="${c}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      } }, h("span", { textContent: label }), h("b", { textContent: String(today.filter(p => p.category === c).length) }))))),
    panel("期限が近い宿題", works.map(p => item(p, p.endDate, "c1")), `${NEAR_DAYS}日以内に期限の宿題はありません`));
}

// 生徒がまだ「確認した」を押していない確認必須の投稿
const confirms = new Map(); // postId -> { done, off }
function syncTodo() {
  if (isAdmin) return;
  const need = posts.filter(p => p.priority === "confirm" && p.endDate >= ymd(new Date()));
  confirms.forEach((v, id) => { if (!need.some(p => p.id === id)) { v.off(); confirms.delete(id); } });
  need.forEach(p => {
    if (confirms.has(p.id)) return;
    const entry = { done: null, off: () => {} };
    confirms.set(p.id, entry);
    entry.off = onSnapshot(doc(db, "posts", p.id, "reactions", user.uid), s => { entry.done = !!s.data()?.checked; drawTodo(); }, e => console.warn(e));
  });
  drawTodo();
}
function drawTodo() {
  const open = posts.filter(p => confirms.get(p.id)?.done === false);
  $("todo").hidden = !open.length;
  $("todo").replaceChildren(h("h2", { textContent: `確認してください（${open.length}件）` }),
    ...open.map(p => h("button", { type: "button", onclick: () => goToPost(p.id) }, h("span", { textContent: p.title }), h("b", { textContent: "読む" }))));
}

function renderTabs() {
  const today = posts.filter(onDate);
  $("tabs").replaceChildren(
    h("button", { type: "button", class: "tab", "aria-pressed": "true", onclick: () => scrollTo({ top: 0, behavior: "smooth" }) },
      h("span", { textContent: "すべて" }), h("small", { textContent: String(today.length) })),
    h("button", { type: "button", class: "tab cal-tab", onclick: openCalendar }, h("span", { textContent: "カレンダー" })));
}

/* 本文の装飾：**太字** [color=#xxx]…[/color] [size=1.2]…[/size] だけを解釈する */
// 改行はCSSに頼らず <br> にする（古いCSSが残っていても改行される）
// 投稿の本文だけ、https:// のリンクを押せるようにする（コメントでは押せない）
const URLS = /(https:\/\/[^\s<>"'　]+)/;
const linked = t => t.split(URLS).flatMap((s, i) => {
  if (!(i % 2)) return [s];
  const [, url, tail] = s.match(/^(.*?)([.,、。)）」』!?！？]*)$/);
  try { if (new URL(url).protocol !== "https:") return [s]; } catch { return [s]; }
  return [h("a", { href: url, target: "_blank", rel: "noopener noreferrer", textContent: url }), tail];
});
const lines = (text, links = false) => String(text).split(/\r\n|\r|\n|\u2028/).flatMap((t, i) => [...(i ? [h("br")] : []), ...(links ? linked(t) : [t])]);
const MARKS = /(\*\*|\[color=#(?:[0-9a-fA-F]{3}){1,2}\]|\[size=(?:0\.9|1\.1|1\.2)\]|\[\/color\]|\[\/size\])/;
// 本文の中の【ファイル】【画像】の場所に、添付ファイルと画像を入れる（最初の1つずつ。入れるものがなければ、印だけ消す）
const IMG_MARK = "【画像】";
const MARK_RE = /【(ファイル\d{0,2}|画像)】/;
const plain2 = t => String(t).replace(/【(ファイル\d{0,2}|画像)】/g, "");
// ins = { files: [要素…], image: 要素 }。【ファイル】＝1つ目、【ファイル2】＝2つ目…。印のないファイルは used に入らない
function bodyParts(text, ins) {
  const seg = String(text).split(new RegExp(MARK_RE.source)), used = { files: new Set(), image: false }, parts = [];
  const body = s => { s = s.replace(/^\n+|\n+$/g, ""); return s.trim() ? [h("div", { class: "body" }, formatted(s))] : []; };
  for (let i = 0; i < seg.length; i += 2) {
    if (i === 0) parts.push(...body(seg[0]));
    else {
      const m = seg[i - 1];
      if (m === "画像") { if (ins.image && !used.image) { parts.push(ins.image); used.image = true; } }
      else { const n = (+m.slice(4) || 1) - 1; if (ins.files?.[n] && !used.files.has(n)) { parts.push(ins.files[n]); used.files.add(n); } }
      parts.push(...body(seg[i]));
    }
  }
  const plainBody = () => [h("div", { class: "body" }, formatted(plain2(text)))];
  if (!used.files.size && !used.image) return { parts: plainBody(), used };
  return { parts: parts.length ? parts : plainBody(), used };
}
// 印のないファイルを、まとめて1つの枠に入れる
const attachGroup = list => list.length ? h("div", { class: "attach-group" }, ...list) : null;
function formatted(text) {
  const stack = [{ type: "root", out: [] }];
  const top = () => stack[stack.length - 1];
  // 閉じられていない記号は、そのまま文字として残す
  const unwind = () => { const n = stack.pop(); top().out.push(n.raw, ...n.out); };
  const close = () => {
    const n = stack.pop(), el = h(n.type === "**" ? "strong" : "span", {}, n.out);
    if (n.type === "color") { el.style.setProperty("--c", n.value); el.classList.add("tc"); }
    if (n.type === "size") el.style.fontSize = n.value + "em";
    top().out.push(el);
  };
  String(text || "").split(MARKS).forEach((part, i) => {
    if (!(i % 2)) { if (part) top().out.push(...lines(part, true)); return; }
    const open = part.match(/^\[(color|size)=([^\]]+)\]$/);
    if (open) { stack.push({ type: open[1], value: open[2], raw: part, out: [] }); return; }
    const type = part === "**" ? "**" : part.slice(2, -1);
    if (stack.some(n => n.type === type)) { while (top().type !== type) unwind(); close(); }
    else if (type === "**") stack.push({ type, raw: part, out: [] });
    else top().out.push(part);
  });
  while (stack.length > 1) unwind();
  return stack[0].out;
}
const FILE_MARK = "【ファイル】"; // 本文の中に書くと、添付ファイルがその場所に入る（2つ目からは【ファイル2】…）
const plain = text => plain2(String(text || "").replace(new RegExp(MARKS.source, "g"), "")).trim();

/* 投稿カード。入力中のコメントが消えないよう、カードは使い回す */
function renderPosts() {
  if (!appKey) return;
  renderTabs(); renderCalendar(); renderSearch(); renderUpcoming(); syncTodo();
  if (isAdmin) { fillRemPosts(); renderReminders(); }
  const loading = !postsLoaded || datePending;
  const visible = loading ? [] : posts.filter(onDate);
  const ids = new Set(visible.map(p => p.id));
  cards.forEach((c, id) => { if (!ids.has(id)) { c.subs.forEach(f => f()); c.el.remove(); cards.delete(id); } });
  const box = $("posts");
  box.querySelector(".empty")?.remove();
  const place = (parent, el, i) => { if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] || null); };
  let n = 0;
  for (const cat of CATS) {
    let g = groups.get(cat);
    if (!g) {
      const body = h("div", { class: "sheet" });
      g = { el: h("section", { class: "group" }, h("h2", { textContent: cat }), body), body };
      g.el.dataset.category = cat; groups.set(cat, g);
    }
    const mine = visible.filter(p => p.category === cat).sort((a, b) => (b.pinned === true) - (a.pinned === true));
    if (!mine.length) { g.el.remove(); continue; }
    place(box, g.el, n++);
    mine.forEach((p, i) => { const c = cards.get(p.id) || makeCard(p.id); drawPost(c, p); place(g.body, c.el, i); });
  }
  markReads(visible); drawA2hs(); drawPushAsk(); drawFilters(); drawWelcome();
  box.querySelector(".skeletons")?.remove();
  if (loading) box.append(h("div", { class: "skeletons", role: "status", "aria-label": "読み込み中" }, [0, 1, 2].map(() => h("div", { class: "skeleton" }, h("i"), h("i"), h("i")))));
  const next = posts.filter(p => p.startDate > ymd(current)).map(p => p.startDate).sort()[0];
  if (!visible.length && !loading) box.append(h("div", { class: "empty" }, ...[h("b", { textContent: "この日の投稿はありません" }), h("span", { textContent: next ? "次の投稿がある日に移動できます" : "ほかの日付を選ぶと確認できます" }),
      next && h("button", { type: "button", class: "btn secondary", textContent: `${+next.slice(5, 7)}月${+next.slice(8)}日へ`, onclick: () => moveTo(new Date(next + "T12:00:00")) })]));
}

function makeCard(id) {
  const c = { id, comments: [], reactions: [], reads: [], dones: [], subs: [], post: null };
  c.doneBox = h("div", { class: "row wrap done-row", hidden: true });
  c.main = h("div", { class: "post-main" });
  c.reactBox = h("div", { class: "row wrap" });
  c.commentList = h("div", { class: "comments" });
  const input = h("textarea", { rows: 1, maxLength: 300, required: true, placeholder: "コメントを入力", "aria-label": "コメント" });
  const send = h("button", { class: "btn primary", textContent: "送信" });
  c.form = h("form", { class: "comment-form", onsubmit: e => {
    e.preventDefault();
    run(send, null, async () => {
      const text = input.value.trim();
      if (!text) return;
      await addDoc(collection(db, "posts", id, "comments"), { uid: user.uid, text, createdAt: serverTimestamp() });
      input.value = ""; await tellAdmin("comment", id);
    });
  } }, input, send);
  c.commentBox = h("div", { class: "stack" }, c.commentList, c.form);
  c.status = h("details", { class: "status", hidden: true });
  c.readBox = h("details", { class: "readcount", hidden: true });
  c.el = h("article", { class: "post open" }, c.main, c.readBox, c.doneBox, c.reactBox, c.status, c.commentBox);
  // コメントは件数のボタンにして、押すと開く（一覧が長くなりすぎないように）
  c.talk = h("button", { type: "button", class: "talk-toggle", "aria-expanded": "false", onclick: () => { c.el.classList.toggle("talking"); labelTalk(c); } });
  c.commentBox.before(c.talk);
  c.el.dataset.id = id;
  const warn = e => console.warn(e);
  c.subs.push(onSnapshot(collection(db, "posts", id, "comments"), s => { c.comments = list(s).sort((a, b) => millis(a.createdAt) - millis(b.createdAt)); drawComments(c); }, warn));
  c.subs.push(onSnapshot(collection(db, "posts", id, "reactions"), s => { c.reactions = list(s); drawReactions(c); }, warn));
  // 「やった」を押した人の一覧は、管理者だけが読める。生徒は自分の分だけを読む（だれが押したかを、ほかの生徒に見せない）
  if (false) c.subs.push(onSnapshot(collection(db, "posts", id, "dones"), s => { c.dones = list(s); drawDone(c); }, warn));
  else c.subs.push(onSnapshot(doc(db, "posts", id, "dones", user.uid), s => { c.dones = s.exists() ? [{ id: s.id, ...s.data() }] : []; drawDone(c); }, warn));
  if (isAdmin) { let first = true; c.subs.push(onSnapshot(collection(db, "posts", id, "reads"), s => { if (!first) watchReads(s, id); first = false; c.reads = list(s); drawStatus(c); }, warn)); }
  cards.set(id, c);
  return c;
}

function labelTalk(c) {
  if (!c.talk) return;
  const count = c.comments.length, talking = c.el.classList.contains("talking");
  c.talk.hidden = c.post?.commentsEnabled === false;
  c.talk.textContent = talking ? "コメントを閉じる" : count ? `💬 コメント${count}件を見る` : "💬 コメントする";
  c.talk.setAttribute("aria-expanded", String(talking));
}

// 日付・ラベル・タグの行（一覧とプレビューで同じものを使う）
function postMeta(p, tag) {
  const md = v => `${+v.slice(5, 7)}月${+v.slice(8)}日`;
  const meta = h("div", { class: "meta" },
    h("span", { textContent: p.classTarget === "両方" ? "全体向け" : TARGET[p.classTarget] }),
    h("span", { class: p.startDate === p.endDate ? "" : "range", textContent: p.startDate === p.endDate ? md(p.startDate) : `${md(p.startDate)}〜${md(p.endDate)}` }));
  if (tag) {
    const chip = h("span", { class: "tag", textContent: tag.name });
    if (/^#[0-9a-fA-F]{6}$/.test(tag.color)) chip.style.setProperty("--tag", tag.color);
    meta.append(chip);
  }
  const t = ymd(new Date()), soon = new Date(); soon.setDate(soon.getDate() + 1);
  const label = (text, cls, ic) => h("span", { class: "label " + cls }, ic ? icon(ic) : null, text);
  const labels = [
    p.publishAt && p.publishAt > Date.now() && label(new Date(p.publishAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) + "に公開", "sched", "clock"),
    p.pinned === true && label("ピン留め", "pin", "pin"),
    p.priority === "important" && label("重要", "important"),
    p.priority === "confirm" && label("確認必須", "confirm"),
    p.category === "宿題" && p.endDate >= t && p.endDate <= ymd(soon) && label("期限間近", "due"),
    p.endDate < t && label("終了", "ended")
  ].filter(Boolean);
  meta.prepend(...labels);
  meta.append(h("span", { class: "posted", textContent: when(p.publishAt || p.createdAt) + " 投稿" + (p.updatedAt ? `／${when(p.updatedAt)} 更新` : "") }));
  return meta;
}

function drawPost(c, p) {
  const tag = tags.find(t => t.id === p.tagId);
  const sig = JSON.stringify([p.title, p.body, p.category, p.classTarget, p.startDate, p.endDate, p.imageVersion, p.fileVersion, p.fileList, p.filePos, p.reactionsEnabled, p.commentsEnabled, tag, laterIds.has(c.id), p.publishAt || 0, (p.publishAt || 0) > Date.now(), p.priority, p.pinned === true, p.updatedAt && millis(p.updatedAt), ymd(new Date())]);
  c.post = p;
  if (c.sig === sig) return;
  c.sig = sig;
  const meta = postMeta(p, tag);
  const head = h("div", { class: "post-head" }, h("h2", { textContent: p.title }));
  c.el.dataset.category = p.category;
  head.append(h("div", { class: "tools" },
    h("button", { type: "button", class: "link later" + (laterIds.has(c.id) ? " on" : ""), "aria-pressed": String(laterIds.has(c.id)), onclick: () => toggleLater(c.id) }, icon("bookmark", laterIds.has(c.id)), laterIds.has(c.id) ? "保存済み" : "保存"),
    ...(isAdmin ? [h("button", { type: "button", class: "link", textContent: "複製", onclick: () => openPost(null, c.post) }),
      h("button", { type: "button", class: "link", textContent: "編集", onclick: () => openPost(c.post) }),
      h("button", { type: "button", class: "link del", textContent: "削除", onclick: e => run(e.currentTarget, null, () => removePost(c.id)) })] : [])));
  // ファイル（PDFなど）の位置：投稿ごとに管理者が選べる（top＝タイトルのすぐ下／mid＝本文と画像のあいだ／bottom＝いちばん下）
  const atts = filesOf(p).map(f => attachment(f.name, f.size, () => downloadFile(f.id, f.name)));
  const img = p.imageVersion ? h("img", { class: "photo", alt: "投稿画像", hidden: true }) : null;
  const { parts, used } = bodyParts(p.body, { files: atts, image: img }), att = attachGroup(atts.filter((_, i) => !used.files.has(i))), pos = ["top", "mid"].includes(p.filePos) ? p.filePos : "bottom";
  c.main.replaceChildren(head, meta, ...(att && pos === "top" ? [att] : []), ...parts);
  if (p.priority === "confirm" && !isAdmin) c.main.append(h("p", { class: "muted", textContent: "読んだら「確認した」を押してください。管理者にあなたの名前が表示されます。" }));
  if (att && pos === "mid") c.main.append(att);
  if (img) {
    if (!used.image) c.main.append(img);
    getDoc(doc(db, "images", c.id)).then(s => {
      const data = s.data()?.data;
      if (data?.startsWith("data:image/jpeg;base64,")) { img.src = data; img.hidden = false; }
    }).catch(e => console.warn(e));
  }
  if (att && pos === "bottom") c.main.append(att);
  drawReactions(c); drawComments(c); drawDone(c);
}

/* ---------- ファイル添付（PDFなど・700KBまで。Firestoreに文字として保存する） ---------- */
const FILE_TYPES = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv" };
const MAX_FILE = 700 * 1024, MAX_FILES = 20, MAX_SAVE = 4 * 1024 * 1024; // 1回の保存で新しく送れる合計（Firestoreの1回の書き込み上限10MBに収めるため）
// 投稿の添付ファイル一覧。古い投稿（fileName だけ）は、投稿と同じIDのファイル1つとして扱う
const filesOf = p => Array.isArray(p.fileList) ? p.fileList : p.fileName ? [{ id: p.id, name: p.fileName, size: p.fileSize }] : [];
const kb = n => n >= 1024 * 1024 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB";
const attachment = (name, size, onclick) => h("button", { type: "button", class: "attach", onclick: onclick ? e => run(e.currentTarget, null, onclick) : undefined },
  icon("clip"), h("span", { textContent: name }), size ? h("small", { textContent: kb(size) }) : null);
const extOf = name => (name.split(".").pop() || "").toLowerCase();
function checkFile(file) {
  if (!FILE_TYPES[extOf(file.name)]) fail("このファイルは添付できません。PDF、Word、Excel、PowerPoint、テキストにしてください。");
  if (file.size > MAX_FILE) fail(`ファイルが大きすぎます（${kb(file.size)}）。700KB以下にするか、Googleドライブなどのリンクを本文に貼ってください。`);
}
async function readFile(file) {
  checkFile(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // 拡張子だけでなく、中身の先頭も確かめる（名前だけ変えた別の種類のファイルを防ぐ）
  const head = String.fromCharCode(...bytes.subarray(0, 4)), ext = extOf(file.name);
  const okHead = ext === "pdf" ? head === "%PDF" : ["docx", "xlsx", "pptx"].includes(ext) ? head === "PK\x03\x04" : !bytes.subarray(0, 2048).includes(0);
  if (!okHead) fail("このファイルは、中身が拡張子と合っていないため添付できません。");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { name: (file.name.length > 100 ? file.name.slice(0, 99 - extOf(file.name).length) + "." + extOf(file.name) : file.name), type: FILE_TYPES[extOf(file.name)], size: file.size, data: btoa(bin) };
}
async function downloadFile(id, name) {
  const s = await getDoc(doc(db, "files", id));
  if (!s.exists()) fail("ファイルが見つかりません。削除された可能性があります。");
  const { data } = s.data();
  // 許可した種類（PDF・Office・テキスト）以外は、保存されていても開かない
  const mime = FILE_TYPES[extOf(name)];
  if (!mime || typeof data !== "string") fail("このファイルは開けません。");
  const bin = atob(data), bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = h("a", { href: url, download: name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 100) });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// 宿題の「やった」：1人1ドキュメント。みんなに見えるのは人数だけ（名前は出さない）
function drawDone(c) {
  const p = c.post, on = p?.category === "宿題";
  c.doneBox.hidden = true; // 「やった」は使わなくなった（保存済みの記録は残す）
  return;
  if (!on) return;
  const mine = c.dones.some(d => d.id === user.uid), n = c.dones.length; // 生徒には人数を出さない（自分の分しか読めない）
  if (isAdmin) { c.doneBox.replaceChildren(h("span", { class: "done-count", textContent: `✅ やった ${n}人` })); return; }
  c.doneBox.replaceChildren(h("button", {
    type: "button", class: "reaction done", "aria-pressed": String(mine),
    onclick: e => run(e.currentTarget, null, async () => {
      const ref = doc(db, "posts", c.id, "dones", user.uid);
      if (mine) await deleteDoc(ref); else await setDoc(ref, { at: serverTimestamp() });
    })
  }, mine ? "✅ やった" : "☐ やった"));
}

function drawReactions(c) {
  drawStatus(c);
  c.reactBox.hidden = c.post?.reactionsEnabled === false;
  const mine = c.reactions.find(r => r.id === user.uid) || {};
  c.reactBox.replaceChildren(...REACTIONS.map(([type, label]) => h("button", {
    type: "button", class: "reaction", "aria-pressed": String(!!mine[type]),
    onclick: e => run(e.currentTarget, null, async () => {
      const on = !mine[type];
      await setDoc(doc(db, "posts", c.id, "reactions", user.uid), { [type]: on }, { merge: true });
      if (on) await tellAdmin("reaction", c.id);
    })
  }, `${label} ${c.reactions.filter(r => r[type] === true).length}`)));
}

function drawStatus(c) {
  const p = c.post;
  // 既読の人数（管理者だけ）。対象は、確認状況と同じく停止中・管理者を除いた生徒
  c.readBox.hidden = !isAdmin || !p;
  if (isAdmin && p) {
    const who = Object.values(members).filter(m => !suspendedIds.has(m.id) && !adminIds.has(m.id) && (p.classTarget === "両方" || m.classId === p.classTarget));
    const seen = new Set(c.reads.map(r => r.id));
    const unseen = who.filter(m => !seen.has(m.id));
    c.readBox.replaceChildren(h("summary", { textContent: `既読 ${who.length - unseen.length}／${who.length}人` }),
      h("p", { textContent: unseen.length ? "まだ読んでいない：" + unseen.map(m => `${m.name}（${TARGET[m.classId]}）`).join("、") : who.length ? "全員が読みました" : "対象の生徒はまだいません" }),
      ...(who.length - unseen.length ? [h("p", { textContent: "読んだ：" + who.filter(m => seen.has(m.id)).map(m => `${m.name}（${TARGET[m.classId]}）`).join("、") })] : []));
  }
  c.status.hidden = !(isAdmin && p?.priority === "confirm");
  if (c.status.hidden) return;
  const target = Object.values(members).filter(m => !suspendedIds.has(m.id) && !adminIds.has(m.id) && (p.classTarget === "両方" || m.classId === p.classTarget));
  const done = new Set(c.reactions.filter(r => r.checked === true).map(r => r.id));
  const rest = target.filter(m => !done.has(m.id));
  c.status.replaceChildren(h("summary", { textContent: `確認状況 ${target.length - rest.length}／${target.length}人` }),
    h("p", { textContent: rest.length ? "未確認：" + rest.map(m => `${m.name}（${TARGET[m.classId]}）`).join("、") : target.length ? "全員が確認しました" : "対象の生徒はまだいません" }));
}

const person = uid => uid === ADMIN_UID ? { name: "管理者", avatar: "👑" } : members[uid] || { name: "退会したユーザー", avatar: "👤" };

function drawComments(c) {
  labelTalk(c);
  c.commentBox.hidden = c.post?.commentsEnabled === false;
  c.commentList.replaceChildren(...c.comments.map(m => {
    const who = person(m.uid);
    return h("div", { class: "comment" },
      h("span", { class: "avatar small", textContent: who.avatar }),
      h("div", {}, h("strong", { textContent: who.name }), h("span", { class: "muted", textContent: "　" + when(m.createdAt) }), h("p", {}, lines(m.text))),
      isAdmin && h("button", { type: "button", class: "link", textContent: "削除", onclick: e => run(e.currentTarget, null, async () => {
        if (confirm("このコメントを削除しますか？")) { await deleteDoc(doc(db, "posts", c.id, "comments", m.id)); toast("コメントを削除しました"); }
      }) }));
  }));
}

async function removePost(id) {
  if (!confirm("この投稿を削除しますか？コメントとリアクションも消えます。")) return;
  const children = [];
  for (const sub of ["comments", "reactions", "reads", "dones"]) (await getDocs(collection(db, "posts", id, sub))).forEach(d => children.push(d.ref));
  for (let i = 0; i < children.length; i += 400) {
    const b = writeBatch(db); children.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit();
  }
  const b = writeBatch(db), old = posts.find(x => x.id === id), fids = new Set([id, ...(old ? filesOf(old).map(f => f.id) : [])]);
  b.delete(doc(db, "images", id)); fids.forEach(f => b.delete(doc(db, "files", f))); b.delete(doc(db, "posts", id)); await b.commit();
  toast("投稿を削除しました");
}

/* ---------- 投稿フォーム（新規・編集） ---------- */
const form = $("postForm"), field = n => form.elements[n];
let editing = null;
function openPost(p, seed) {
  editing = p || null; form.reset(); renderTags(); $("postError").textContent = "";
  $("postDialogTitle").textContent = p ? "投稿を編集" : "新規投稿";
  $("postSubmit").textContent = p ? "保存する" : "投稿する";
  for (const n of ["title","body","category","classTarget","startDate","endDate","tagId"]) if (p) field(n).value = p[n] || "";
  if (!p) field("startDate").value = field("endDate").value = ymd(current);
  field("priority").value = p?.priority || "normal";
  field("pinned").checked = p?.pinned === true;
  field("filePos").value = p?.filePos || seed?.filePos || "bottom";
  field("dueRemind").checked = p ? p.dueRemind === true : true;
  field("notify").checked = p ? p.notify !== false : true;
  if (seed && !p) { // 投稿のコピー：内容をそのまま、日付は1週間あとにして開く
    for (const n of ["title","body","category","classTarget","tagId"]) field(n).value = seed[n] || "";
    field("priority").value = seed.priority || "normal";
    const shift = v => { const d = new Date(v + "T12:00:00"); d.setDate(d.getDate() + 7); return ymd(d); };
    field("startDate").value = shift(seed.startDate); field("endDate").value = shift(seed.endDate);
    field("dueRemind").checked = seed.dueRemind === true; field("notify").checked = seed.notify !== false;
  }
  drawDueRow();
  field("publishAt").value = p?.publishAt ? localInput(p.publishAt).slice(0, 16) : "";
  $("closeAsk").hidden = true; $("draftBar").hidden = !!p; draftId = null; renderDrafts();
  field("reactionsEnabled").checked = p ? p.reactionsEnabled !== false : true;
  field("commentsEnabled").checked = p ? p.commentsEnabled !== false : true;
  $("removeImageRow").hidden = !p?.imageVersion;
  fileItems = p ? filesOf(p).map(f => ({ id: f.id, name: f.name, size: f.size })) : [];
  drawFileList();
  formStart = formState();
  newImage = oldImage = "";
  $("postDialog").showModal();
  drawPreview();
  if (p?.imageVersion) getDoc(doc(db, "images", p.id)).then(s => {
    const data = s.data()?.data;
    if (editing === p && data?.startsWith("data:image/jpeg;base64,")) { oldImage = data; drawPreview(); }
  }).catch(e => console.warn(e));
}
let formStart = "";
function drawDueRow() { $("dueRemindRow").hidden = field("category").value !== "宿題"; }
form.elements.category.addEventListener("change", drawDueRow);
let fileItems = []; // フォームの添付ファイル：{id,name,size}（もとからあるもの）か {file,name,size}（新しく選んだもの）
const formState = () => JSON.stringify([[...form.elements].filter(e => e.name && e.type !== "file").map(e => e.type === "checkbox" ? e.checked : e.value), fileItems.map(f => f.id || f.name + f.size)]);
function drawFileList() {
  $("fileList").replaceChildren(...fileItems.map((f, i) => h("li", {}, h("span", { class: "fn", textContent: `${i + 1}. ${f.name}` }), h("small", { textContent: kb(f.size) }),
    h("button", { type: "button", class: "link del", textContent: "外す", "aria-label": f.name + "を外す", onclick: () => { fileItems.splice(i, 1); drawFileList(); drawPreview(); } }))));
  $("fileList").hidden = !fileItems.length;
  $("fileAddLabel").textContent = fileItems.length ? `ファイルを追加（あと${MAX_FILES - fileItems.length}つ）` : "ファイルを追加（PDFなど）";
  $("fileAdd").hidden = fileItems.length >= MAX_FILES;
}
/* プレビュー：端末ごとの画面幅を持つ枠に、一覧と同じ形の投稿を描いて縮小表示する */
// [画面の幅, 投稿の列の幅, 左右の余白]
const DEVICES = { phone: [375, 347, 14], tablet: [820, 500, 12], pc: [1366, 720, 12] };
let device = DEVICES[store.get("previewDevice")] ? store.get("previewDevice") : "phone";
let newImage = "", oldImage = "";
function drawPreview() {
  const title = field("title").value.trim(), body = field("body").value;
  const box = $("previewBox"), frame = $("previewFrame"), page = frame.contentDocument;
  box.hidden = !title && !body;
  document.querySelectorAll("[data-device]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.device === device)));
  if (box.hidden || !page?.body) return;
  const start = field("startDate").value || ymd(current), end = field("endDate").value || start;
  const p = { category: field("category").value, classTarget: field("classTarget").value, startDate: start, endDate: end < start ? start : end,
    priority: field("priority").value, createdAt: editing?.createdAt || Date.now(), updatedAt: editing ? Date.now() : null };
  const main = h("div", { class: "post-main" },
    h("div", { class: "post-head" }, h("h2", { textContent: title || "（タイトル）" })),
    postMeta(p, tags.find(t => t.id === field("tagId").value)));
  const atts = fileItems.map(f => attachment(f.name, f.size)), pos = field("filePos").value;
  const image = newImage || (field("removeImage").checked ? "" : oldImage);
  const img = image ? h("img", { class: "photo", alt: "", src: image, onload: fitPreview }) : null;
  const { parts, used } = bodyParts(body, { files: atts, image: img }), att = attachGroup(atts.filter((_, i) => !used.files.has(i)));
  if (att && pos === "top") main.append(att);
  main.append(...parts);
  if (p.priority === "confirm") main.append(h("p", { class: "muted", textContent: "読んだら「確認した」を押してください。管理者にあなたの名前が表示されます。" }));
  if (att && pos === "mid") main.append(att);
  if (img && !used.image) main.append(img);
  if (att && pos === "bottom") main.append(att);
  const post = h("article", { class: "post open" }, main,
    (p.priority === "confirm" || field("reactionsEnabled").checked) && h("div", { class: "row wrap" }, REACTIONS.map(([, label]) => h("button", { type: "button", class: "reaction", textContent: label + " 0" }))),
    field("commentsEnabled").checked && h("button", { type: "button", class: "talk-toggle", textContent: "💬 コメントする" }),
    field("commentsEnabled").checked && h("div", { class: "stack" }, h("div", { class: "comment-form" },
      h("textarea", { rows: 1, placeholder: "コメントを入力" }), h("button", { type: "button", class: "btn primary", textContent: "送信" }))));
  const group = h("section", { class: "group" }, h("h2", { textContent: p.category }), h("div", { class: "sheet" }, post));
  group.dataset.category = p.category;
  page.documentElement.dataset.theme = document.documentElement.dataset.theme;
  page.documentElement.dataset.mode = document.documentElement.dataset.mode;
  page.body.replaceChildren(h("div", { id: "posts" }, group));
  fitPreview();
}
function fitPreview() {
  const frame = $("previewFrame"), root = frame.contentDocument?.getElementById("posts");
  if (!root || $("previewBox").hidden || !$("postDialog").open) return;
  const [screen, column, margin] = DEVICES[device], shown = column + margin * 2;
  root.style.width = column + "px"; root.style.margin = `0 ${margin}px`; root.style.padding = "10px 0";
  // 高さを小さくすると「横向きスマホ」の表示になるので、十分な高さを持たせる
  frame.style.width = screen + "px"; frame.style.height = "900px";
  const height = Math.ceil(root.getBoundingClientRect().height);
  frame.style.height = Math.max(900, height) + "px";
  const room = $("previewStage").clientWidth, scale = Math.min(1, room / shown);
  frame.style.transform = `scale(${scale})`;
  frame.style.left = Math.max(0, (room - shown * scale) / 2) + "px";
  $("previewStage").style.height = Math.ceil(height * scale) + "px";
}
document.querySelectorAll("[data-device]").forEach(b => b.onclick = () => { device = b.dataset.device; store.set("previewDevice", device); drawPreview(); });
$("previewFrame").addEventListener("load", drawPreview);
addEventListener("resize", fitPreview);
form.addEventListener("input", e => { if (e.target.name !== "image") drawPreview(); });
form.addEventListener("change", e => { if (e.target.name && e.target.name !== "image") drawPreview(); });
field("file").addEventListener("change", () => {
  const picked = [...field("file").files]; field("file").value = "";
  for (const f of picked) {
    if (fileItems.length >= MAX_FILES) { toast(`ファイルは1つの投稿に${MAX_FILES}つまでです`); break; }
    try { checkFile(f); } catch (e) { toast(e.userMessage || e.message); continue; }
    fileItems.push({ file: f, name: f.name, size: f.size });
  }
  drawFileList(); drawPreview();
});
field("image").addEventListener("change", () => {
  const file = field("image").files[0];
  newImage = "";
  if (!file) return drawPreview();
  const reader = new FileReader();
  reader.onload = () => { if (field("image").files[0] === file && /^data:image\/(jpeg|png|webp|gif);base64,/.test(String(reader.result))) { newImage = reader.result; drawPreview(); } };
  reader.readAsDataURL(file);
});
// 書きかけは確認してから閉じる
const mayDiscard = () => formState() === formStart || confirm("保存していない変更があります。閉じますか？");
const hasWriting = () => !editing && (field("title").value.trim() || field("body").value.trim()) && formState() !== formStart;
$("postClose").onclick = () => { if (hasWriting()) { $("closeAsk").hidden = false; return; } if (mayDiscard()) $("postDialog").close(); };
$("postDialog").addEventListener("cancel", e => { if (hasWriting()) { e.preventDefault(); $("closeAsk").hidden = false; } else if (!mayDiscard()) e.preventDefault(); });
// 開始日を後ろにずらしたら、終了日も合わせる
field("startDate").addEventListener("change", () => { if (field("endDate").value < field("startDate").value) field("endDate").value = field("startDate").value; });
$("newPost").onclick = $("fab").onclick = () => { closeMenu(); openPost(); };

// 画像は端末内で縮小してから保存する（位置情報などの付加情報も消える）
async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { fail("この画像は読み込めません。JPEGかPNGを選んでください。"); }
  for (const [max, q] of [[1600,.82],[1280,.75],[1024,.68],[800,.6]]) {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const cv = h("canvas", { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL("image/jpeg", q);
    if (url.length < 900000) return url;
  }
  fail("画像が大きすぎます。");
}

form.addEventListener("submit", e => {
  e.preventDefault();
  run($("postSubmit"), "postError", async () => {
    const data = {};
    for (const n of ["title","body","category","classTarget","startDate","endDate"]) data[n] = field(n).value.trim();
    if (!data.title || !data.body) fail("タイトルと本文を入力してください。");
    if (data.endDate < data.startDate) fail("終了日は開始日以降にしてください。");
    data.tagId = field("tagId").value || null;
    data.priority = field("priority").value;
    data.pinned = field("pinned").checked;
    data.filePos = field("filePos").value;
    data.dueRemind = data.category === "宿題" && field("dueRemind").checked;
    data.notify = field("notify").checked;
    if (editing && editing.endDate !== data.endDate) data.dueSent = false;
    const at = field("publishAt").value ? new Date(field("publishAt").value).getTime() : null;
    data.publishAt = at && at > Date.now() ? at : (editing?.publishAt && editing.publishAt > Date.now() ? null : editing?.publishAt || null);
    // 確認必須は「確認した」が押せないと成り立たない
    data.reactionsEnabled = data.priority === "confirm" || field("reactionsEnabled").checked;
    data.commentsEnabled = field("commentsEnabled").checked;
    const file = field("image").files[0];
    const image = file ? await shrink(file) : null;
    const ref = editing ? doc(db, "posts", editing.id) : doc(collection(db, "posts"));
    const b = writeBatch(db), oldFiles = editing ? filesOf(editing) : [], kept = new Set(fileItems.map(f => f.id).filter(Boolean));
    const fresh = fileItems.filter(f => f.file).reduce((t, f) => t + f.size, 0);
    if (fresh > MAX_SAVE) fail(`一度に追加できるファイルは合計${kb(MAX_SAVE)}までです（いま${kb(fresh)}）。いくつかを外して保存し、あとで編集して残りを追加してください。`);
    const list = [];
    for (const [i, f] of fileItems.entries()) {
      if (f.id) { list.push({ id: f.id, name: f.name, size: f.size }); continue; }
      const att = await readFile(f.file), id = `${ref.id}_${Date.now().toString(36)}${i}`;
      b.set(doc(db, "files", id), att); list.push({ id, name: att.name, size: att.size });
    }
    oldFiles.filter(f => !kept.has(f.id)).forEach(f => b.delete(doc(db, "files", f.id)));
    const sameList = JSON.stringify(list) === JSON.stringify(oldFiles);
    if (!sameList || (editing && !Array.isArray(editing.fileList) && list.length)) {
      Object.assign(data, { fileList: list, fileName: list[0]?.name ?? null, fileSize: list[0]?.size ?? null, fileVersion: list.length ? Date.now() : null });
    }
    if (image) { b.set(doc(db, "images", ref.id), { data: image }); data.imageVersion = Date.now(); }
    else if (editing && field("removeImage").checked) { b.delete(doc(db, "images", ref.id)); data.imageVersion = null; }
    if (editing) b.update(ref, { ...data, updatedAt: serverTimestamp() });
    else b.set(ref, { imageVersion: null, ...data, createdAt: serverTimestamp(), pushed: false });
    await b.commit();
    if (draftId) { deleteDoc(doc(db, "drafts", draftId)).catch(() => {}); draftId = null; }
    $("postDialog").close();
    // 保存した投稿が今の表示にないときは、その日付へ移動する
    if (!onDate(data)) moveTo(new Date(data.startDate + "T12:00:00"));
    toast(data.publishAt && data.publishAt > Date.now() ? "公開を予約しました" : editing ? "投稿を更新しました" : "投稿しました");
  });
});

// 選択範囲の前後と中にある同じ種類の装飾は、いったん外してから付け直す（重ねがけで記号が残らないように）
function restyle(open, close, kinds) {
  const t = field("body");
  let s = t.selectionStart, e = t.selectionEnd;
  if (s === e) return toast("先に本文の文字を選んでください");
  let before = t.value.slice(0, s), mid = t.value.slice(s, e), after = t.value.slice(e), m;
  const tag = new RegExp(`\\[(${kinds})=[^\\]]*\\]$`);
  while ((m = before.match(tag)) && after.startsWith(`[/${m[1]}]`)) { before = before.slice(0, m.index); after = after.slice(m[1].length + 3); }
  for (const kind of kinds.split("|")) {
    if ((mid.match(new RegExp(`\\[${kind}=`, "g")) || []).length !== (mid.match(new RegExp(`\\[/${kind}\\]`, "g")) || []).length)
      return toast("装飾の途中からは選べません。全体を選び直してください");
  }
  mid = mid.replace(new RegExp(`\\[(?:${kinds})=[^\\]]*\\]|\\[/(?:${kinds})\\]`, "g"), "");
  t.value = before + open + mid + close + after;
  t.focus(); t.setSelectionRange(before.length + open.length, before.length + open.length + mid.length);
  drawPreview();
}
$("fmtBold").onclick = () => {
  const t = field("body"), s = t.selectionStart, e = t.selectionEnd, v = t.value;
  if (s === e) return toast("先に本文の文字を選んでください");
  const on = v.slice(0, s).endsWith("**") && v.slice(e).startsWith("**");
  const mid = v.slice(s, e).replaceAll("**", ""), head = v.slice(0, on ? s - 2 : s), tail = v.slice(on ? e + 2 : e), mark = on ? "" : "**";
  t.value = head + mark + mid + mark + tail;
  t.focus(); t.setSelectionRange(head.length + mark.length, head.length + mark.length + mid.length); drawPreview();
};
$("fmtApply").onclick = () => {
  const size = $("fmtSize").value, color = `[color=${$("fmtColor").value}]`;
  restyle(size === "1" ? color : `[size=${size}]${color}`, size === "1" ? "[/color]" : "[/color][/size]", "color|size");
};
$("fmtClear").onclick = () => restyle("", "", "color|size");

/* ---------- 検索 ---------- */
// 全角半角・大文字小文字・ひらがなカタカナの違いは区別しない
const fold = v => String(v).normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
/* ---------- 賢い検索（端末の中だけで動く。入力した文字は外部に送りません） ---------- */
const SYN = [["宿題","課題","ワーク","プリント","しゅくだい","かだい"],["テスト","試験","考査","小テスト","しけん"],["予定","行事","イベント","よてい","ぎょうじ"],
  ["持ち物","持物","もちもの","準備","じゅんび"],["提出","出す","締切","〆切","期限","しめきり","ていしゅつ","きげん"],["連絡","お知らせ","連絡事項","れんらく","おしらせ"],
  ["休み","休校","休日","お休み","やすみ"],["体育","運動","ジャージ","体操服","たいいく"],["遠足","校外学習","見学","えんそく"],["保護者","保護者会","面談","三者面談","ほごしゃ","めんだん"],
  ["給食","お弁当","弁当","昼食","きゅうしょく","べんとう"],["部活","クラブ","ぶかつ"],["時間割","授業","じかんわり","じゅぎょう"],["音楽","合唱","おんがく","がっしょう"],
  ["数学","算数","すうがく"],["英語","english","えいご"],["国語","漢字","こくご","かんじ"],["理科","実験","りか","じっけん"],["社会","地理","歴史","しゃかい","れきし"]].map(g => g.map(w => fold(w)));
const synOf = w => { const set = new Set([w]); for (const g of SYN) if (g.some(x => x === w || (w.length >= 2 && (x.includes(w) || w.includes(x))))) g.forEach(x => set.add(x)); return [...set]; };
const bigrams = t => { const r = new Set(); for (let i = 0; i < t.length - 1; i++) r.add(t.slice(i, i + 2)); return r; };
const dayKey = k => { const d = new Date(); d.setDate(d.getDate() + k); return ymd(d); };
function weekRange(offset) { const d = new Date(); const mon = (d.getDay() + 6) % 7; d.setDate(d.getDate() - mon + offset * 7); const a = ymd(d); d.setDate(d.getDate() + 6); return [a, ymd(d)]; }
function smartParse(text) {
  let t = fold(text), range = null, label = "";
  const set = (r, l) => { range = r; label = l; };
  const rules = [[/一昨日|おととい/, () => set([dayKey(-2), dayKey(-2)], "一昨日")], [/明後日|あさって/, () => set([dayKey(2), dayKey(2)], "明後日")],
    [/昨日|きのう/, () => set([dayKey(-1), dayKey(-1)], "昨日")], [/明日|あした|あす/, () => set([dayKey(1), dayKey(1)], "明日")],
    [/今日|きょう|本日/, () => set([dayKey(0), dayKey(0)], "今日")], [/来週|らいしゅう/, () => set(weekRange(1), "来週")], [/今週|こんしゅう/, () => set(weekRange(0), "今週")],
    [/先週|せんしゅう/, () => set(weekRange(-1), "先週")]];
  for (const [re, fn] of rules) if (re.test(t)) { fn(); t = t.replace(re, " "); }
  const mon = (off, l) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + off); const a = ymd(d); d.setMonth(d.getMonth() + 1); d.setDate(0); set([a, ymd(d)], l); };
  const flags = {};
  const more = [[/先月|せんげつ/, () => mon(-1, "先月")], [/来月|らいげつ/, () => mon(1, "来月")], [/今月|こんげつ/, () => mon(0, "今月")],
    [/(\d{1,2})日後/, m => set([dayKey(+m[1]), dayKey(+m[1])], m[1] + "日後")], [/(\d{1,2})日前/, m => set([dayKey(-m[1]), dayKey(-m[1])], m[1] + "日前")],
    [/未読|まだ読んでない|よんでない/, () => { flags.unread = true; }], [/ふぁいる|ファイル|pdf|添付|ぴーでぃーえふ/, () => { flags.file = true; }], [/画像|写真|しゃしん|がぞう/, () => { flags.image = true; }]];
  for (const [re, fn] of more) { const m = t.match(re); if (m) { fn(m); t = t.replace(re, " "); } }
  const wd = t.match(/([日月火水木金土])曜日?/);
  if (wd) { const k = ((("日月火水木金土".indexOf(wd[1])) - new Date().getDay()) + 7) % 7; set([dayKey(k), dayKey(k)], wd[1] + "曜日"); t = t.replace(wd[0], " "); }
  const md = t.match(/(\d{1,2})[\/月](\d{1,2})日?/);
  if (md && +md[1] >= 1 && +md[1] <= 12 && +md[2] >= 1 && +md[2] <= 31) {
    const key = `${new Date().getFullYear()}-${pad2(+md[1])}-${pad2(+md[2])}`; set([key, key], `${+md[1]}/${+md[2]}`); t = t.replace(md[0], " ");
  }
  const words = t.split(/[\s、。，．,.！!？?]+/).map(w => w.replace(/^[のはがをにでと]+|[のはがをにでと]+$/g, "")).filter(w => w.length > 0);
  return { words, range, label, flags };
}
function smartScore(p, words) {
  const tag = fold(tags.find(x => x.id === p.tagId)?.name || "");
  const F = [[fold(p.title), 5], [tag, 3], [fold(p.category), 2], [fold(plain(p.body)), 1]];
  let total = 0;
  for (const w of words) {
    let best = 0;
    for (const v of synOf(w)) for (const [text, wt] of F) {
      if (!text) continue;
      if (text.includes(v)) best = Math.max(best, wt * (v === w ? 1 : 0.8) + (text.startsWith(v) ? 0.5 : 0));
    }
    if (!best && w.length >= 3) {
      const wb = bigrams(w);
      for (const [text, wt] of F) {
        if (!text) continue; const tb = bigrams(text); let hit = 0; wb.forEach(g => { if (tb.has(g)) hit++; });
        const ratio = hit / wb.size;
        if (ratio >= 0.7) best = Math.max(best, wt * ratio * 0.5);
      }
    }
    if (!best) return 0; // 全部のことばに当てはまる投稿だけ
    total += best;
  }
  return total;
}
// 見つかったことばを目立たせる（全角半角・ひらがなカタカナの違いは同じものとして探す）
function marked(text, words) {
  const f = fold(text);
  if (f.length !== text.length || !words.length) return [text];
  const vs = [...new Set(words.flatMap(synOf))].filter(Boolean).sort((a, b) => b.length - a.length);
  const out = []; let i = 0;
  while (i < text.length) {
    const hit = vs.find(v => f.startsWith(v, i));
    if (hit) { out.push(h("mark", { textContent: text.slice(i, i + hit.length) })); i += hit.length; }
    else { let j = i + 1; while (j < text.length && !vs.some(v => f.startsWith(v, j))) j++; out.push(text.slice(i, j)); i = j; }
  }
  return out;
}
function snippet(body, words) {
  const text = body.replace(/\s+/g, " "), f = fold(text);
  let at = -1;
  for (const v of [...new Set(words.flatMap(synOf))]) { const k = f.indexOf(v); if (k >= 0 && (at < 0 || k < at)) at = k; }
  if (at < 0) return text.slice(0, 80);
  const from = Math.max(0, at - 20);
  return (from ? "…" : "") + text.slice(from, from + 90);
}
const recentSearches = () => { try { return JSON.parse(store.get("search:recent") || "[]").slice(0, 6); } catch { return []; } };
function rememberSearch(raw) {
  raw = raw.trim(); if (raw.length < 2) return;
  store.set("search:recent", JSON.stringify([raw, ...recentSearches().filter(x => x !== raw)].slice(0, 6)));
}
const SEARCH_TIPS = ["明日の宿題", "今週のテスト", "持ち物", "未読", "ファイルあり", "来週の予定"];
function renderSearch() {
  if (!$("searchDialog").open) return;
  const tagSel = $("searchTag"), keepTag = tagSel.value;
  const tagSig = JSON.stringify(tags.map(t => [t.id, t.name]));
  if (tagSel.dataset.sig !== tagSig) { tagSel.dataset.sig = tagSig; tagSel.replaceChildren(h("option", { value: "", textContent: "すべてのタグ" }), ...tags.map(t => h("option", { value: t.id, textContent: t.name }))); tagSel.value = tags.some(t => t.id === keepTag) ? keepTag : ""; }
  const raw = $("searchText").value, cat = $("searchCategory").value, tagId = tagSel.value;
  const q = smartParse(raw), fl = q.flags || {};
  if (fl.unread) loadReadDone();
  const filtered = !!(q.words.length || q.range || cat || tagId || fl.unread || fl.file || fl.image);
  let hits = [];
  if (filtered) {
    hits = posts.filter(p => (!cat || p.category === cat) && (!tagId || p.tagId === tagId)
        && (!q.range || (p.startDate <= q.range[1] && p.endDate >= q.range[0]))
        && (!fl.unread || isAdmin || !readDone.has(p.id)) && (!fl.file || filesOf(p).length) && (!fl.image || p.imageVersion))
      .map(p => ({ p, score: q.words.length ? smartScore(p, q.words) : 1 })).filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || b.p.startDate.localeCompare(a.p.startDate)).map(x => x.p);
  }
  const md = v => `${+v.slice(5, 7)}/${+v.slice(8)}`;
  const heard = [q.range && "日付：" + q.label, fl.unread && "未読だけ", fl.file && "ファイルあり", fl.image && "画像あり", q.words.length && "ことば：" + q.words.join("・")].filter(Boolean).join("　");
  $("searchCount").textContent = !filtered ? "ことばを入れてください（例：明日の宿題・先月のテスト・未読・ファイルあり）" : hits.length ? `${hits.length}件見つかりました` + (heard ? `（${heard}）` : "") + (hits.length > 50 ? "　上の50件を表示" : "") : "見つかりませんでした" + (heard ? `（${heard}）` : "") + "。ことばを減らすか、ひらがなで試してください";
  if (!filtered) {
    const chips = [...recentSearches().map(x => ["最近", x]), ...SEARCH_TIPS.filter(x => !recentSearches().includes(x)).map(x => ["例", x])].slice(0, 8);
    $("searchResults").replaceChildren(h("div", { class: "search-tips" }, ...chips.map(([k, x]) => h("button", { type: "button", class: "chip", title: k, textContent: x, onclick: () => { $("searchText").value = x; renderSearch(); $("searchText").focus(); } }))));
    return;
  }
  $("searchResults").replaceChildren(...hits.slice(0, 50).map(p => h("button", { type: "button", class: "cal-item", onclick: () => { rememberSearch(raw); $("searchDialog").close(); goToPost(p.id); } },
    h("small", { class: catClass(p.category), textContent: `${p.category}　${p.startDate.slice(0, 4)}/${md(p.startDate)}${p.endDate !== p.startDate ? "〜" + md(p.endDate) : ""}` }),
    h("strong", {}, ...marked(p.title, q.words)), h("span", {}, ...marked(snippet(plain(p.body), q.words), q.words)))));
}
$("searchButton").onclick = () => { closeMenu(); $("searchDialog").showModal(); renderSearch(); $("searchText").select(); };
$("searchText").addEventListener("input", renderSearch);
$("searchCategory").addEventListener("change", renderSearch);
$("searchTag").addEventListener("change", renderSearch);

/* ---------- 通知 ---------- */
let notices = [], seenIds = null;
const readKey = () => "read_" + user.uid;
function readState() {
  try { return JSON.parse(store.get(readKey())) || { all: joinedAt(), ids: [] }; } catch { return { all: joinedAt(), ids: [] }; }
}
// この端末でこのアカウントを使い始めた時刻。これより前の通知は出さない（新しく登録した人に、昔の通知が溜まらないように）。
// すでに使っている人（既読の記録がある）は、これまでどおり全部見られる
const sinceMem = {};
function joinedAt() {
  const k = "since_" + user.uid;
  let v = +store.get(k) || sinceMem[k];
  if (!v) { v = store.get(readKey()) ? 1 : Date.now(); sinceMem[k] = v; store.set(k, String(v)); }
  return v;
}
const excerpt = (text, max = 140) => { const v = plain(text).trim(); return v.length > max ? v.slice(0, max) + "…" : v; };
// 管理者あてのコメント通知に出す本文（投稿ごとに一度だけ読む）
const commentCache = new Map();
function commentText(n) {
  const key = `${n.postId}/${n.uid}/${millis(n.createdAt)}`;
  if (!commentCache.has(key)) {
    commentCache.set(key, "");
    getDocs(collection(db, "posts", n.postId, "comments")).then(s => {
      const at = millis(n.createdAt);
      const mine = s.docs.map(d => d.data()).filter(c => c.uid === n.uid)
        .sort((x, y) => Math.abs(millis(x.createdAt) - at) - Math.abs(millis(y.createdAt) - at))[0];
      if (mine) { commentCache.set(key, mine.text); renderNotices(); }
    }).catch(e => console.warn(e));
  }
  return commentCache.get(key);
}
// ホーム画面のアイコンに、未読の数を出す（対応している端末だけ。出さない設定もできる）
let lastUnread = 0;
function setBadge(n) {
  lastUnread = n;
  const on = store.get("badge:off") !== "1";
  try { if ("setAppBadge" in navigator) { if (on && n > 0) navigator.setAppBadge(n); else navigator.clearAppBadge(); } } catch { /* 対応していない */ }
  // 閉じている間に通知が来たときの数え始め（-1 は「出さない」）
  try { caches.open("badge").then(c => c.put("count", new Response(on ? String(n) : "-1"))).catch(() => {}); } catch { /* なし */ }
}
$("badgeToggle").checked = store.get("badge:off") !== "1";
$("badgeToggle").onchange = () => { store.set("badge:off", $("badgeToggle").checked ? "" : "1"); setBadge(lastUnread); };
function renderNotices() {
  if (isAdmin) {
    const label = { request: "参加申請", comment: "コメント", reaction: "リアクション" };
    notices = inbox.map(n => {
      const title = posts.find(p => p.id === n.postId)?.title;
      const asked = requests.find(r => r.id === n.uid);
      const text = n.type === "request" ? (asked ? `${asked.name}さん（${asked.classId}）` : "ダッシュボードで確認してください")
        : [`${person(n.uid).name}さん${title ? `　「${title}」` : ""}`, n.type === "comment" ? excerpt(commentText(n)) : ""].filter(Boolean).join("\n");
      return { id: n.id, title: label[n.type] || "通知", text, at: millis(n.createdAt), postId: n.postId, type: n.type, unread: !n.read };
    });
  } else {
    const r = readState(), since = joinedAt();
    const detail = p => excerpt(`${p.category}${p.endDate !== p.startDate ? `（〜${+p.endDate.slice(5, 7)}/${+p.endDate.slice(8)}）` : ""}\n${plain(p.body)}`);
    notices = [
      ...posts.map(p => ({ id: "p_" + p.id, title: "新しい投稿：" + p.title, text: detail(p), at: millis(p.publishAt || p.createdAt), postId: p.id })),
      ...posts.filter(p => p.updatedAt).map(p => ({ id: `u_${p.id}_${millis(p.updatedAt)}`, title: "更新：" + p.title, text: detail(p), at: millis(p.updatedAt), postId: p.id })),
      ...announcements.map(a => {
        // 関連する投稿があれば、タップでそこへ移動する
        const linked = a.postId && posts.find(p => p.id === a.postId);
        return { id: "a_" + a.id, title: "リマインダー：" + a.title, postId: linked ? linked.id : "", at: millis(a.publishAt),
          text: [excerpt(a.body || linked?.body), linked ? `▶ タップで「${linked.title}」を開く` : ""].filter(Boolean).join("\n") };
      })
    ].filter(n => n.at >= since).map(n => ({ ...n, unread: n.at > r.all && !r.ids.includes(n.id) }));
  }
  notices.sort((a, b) => b.at - a.at); notices = notices.slice(0, 50);
  const unread = notices.filter(n => n.unread).length;
  $("readAll").disabled = !unread; $("readAll").hidden = !notices.length;
  syncPushButtons(); setBadge(unread);
  $("badge").hidden = !unread; $("badge").textContent = unread > 99 ? "99+" : unread;
  $("noticeList").replaceChildren(...(notices.length ? notices.map(n => h("button", { type: "button", class: "notice" + (n.unread ? " unread" : ""), onclick: () => openNotice(n) },
    h("b", { textContent: n.title }), h("span", {}, lines(n.text)), h("span", { class: "muted", textContent: when(n.at) })))
    : [h("p", { class: "muted", textContent: "通知はありません" })]));
  // 開いている間に増えた分だけ知らせる（最初の読み込みでは鳴らさない）
  const fresh = seenIds ? notices.filter(n => n.unread && !seenIds.has(n.id) && n.at > startedAt) : [];
  if (notices.length || seenIds) { seenIds = new Set([...(seenIds || []), ...notices.map(n => n.id)]); }
  if (fresh.length) { toast(fresh[0].title); beep(); }
}
const startedAt = Date.now() - 60000;
async function openNotice(n) {
  $("notices").hidden = true; $("bell").setAttribute("aria-expanded", "false");
  if (n.unread) {
    if (isAdmin) await updateDoc(doc(db, "adminInbox", n.id), { read: true }).catch(e => console.warn(e));
    else { const r = readState(); r.ids = [...r.ids, n.id].slice(-300); store.set(readKey(), JSON.stringify(r)); renderNotices(); }
  }
  if (n.type === "request") $("openDashboard").click();
  else if (n.postId) goToPost(n.postId);
}
function goToPost(id) {
  // 読み込み前なら、読み込めてから開く
  if (!postsLoaded) { wantedPost = id; return; }
  hiddenAt = 0;
  const p = posts.find(x => x.id === id);
  if (!p) return toast("この投稿は削除されました");
  datePending = false;
  if (!onDate(p)) { current = new Date(p.startDate + "T12:00:00"); updateDate(); }
  renderPosts();
  const card = cards.get(id), el = card?.el;
  if (!el) return;
  card.el.classList.add("talking"); labelTalk(card);
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 2200);
}
$("bell").onclick = () => {
  $("notices").hidden = !$("notices").hidden;
  $("bell").setAttribute("aria-expanded", String(!$("notices").hidden));
};
$("readAll").onclick = e => run(e.currentTarget, null, async () => {
  if (isAdmin) {
    const unread = inbox.filter(n => !n.read);
    for (let i = 0; i < unread.length; i += 400) { const b = writeBatch(db); unread.slice(i, i + 400).forEach(n => b.update(doc(db, "adminInbox", n.id), { read: true })); await b.commit(); }
  } else { store.set(readKey(), JSON.stringify({ all: Date.now(), ids: [] })); renderNotices(); }
  toast("通知をすべて既読にしました");
});
document.addEventListener("click", e => {
  if (!e.target.closest("#notices, #bell")) { $("notices").hidden = true; $("bell").setAttribute("aria-expanded", "false"); }
});

let audio;
function beep() {
  if (store.get("sound") === "off") return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.12, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .22);
    o.start(t); o.stop(t + .24);
  } catch (e) { console.warn(e); }
}

/* 閉じていても届く通知 */
let pushError = "";
const pushSupported = () => "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
// 通知がもうオンの端末では、ベルの中の「通知を許可」を出さない
function syncPushButtons() {
  const on = pushSupported() && Notification.permission === "granted";
  document.querySelectorAll("#notices [data-enable-push]").forEach(b => { b.hidden = on; });
}
async function registerPush(ask) {
  if (!pushSupported()) {
    if (ask) toast("この端末では使えません。iPhoneは「ホーム画面に追加」してから開いてください");
    return;
  }
  if (ask && Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission !== "granted") {
    if (ask) toast("ブラウザの設定で通知を許可してください");
    return;
  }
  if (!VAPID_KEY) { if (ask) toast("通知の設定がまだ完了していません（管理者向け：VAPID_KEY）"); return; }
  try {
    const { getMessaging, getToken } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging.js");
    const reg = await navigator.serviceWorker.register("firebase-messaging-sw.js");
    await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(fb), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
    await setDoc(doc(db, "pushTokens", token), { uid: user.uid, updatedAt: serverTimestamp(), quiet: store.get("quiet") || "" });
    store.set("pushToken", token); pushError = ""; syncPushButtons();
    if (ask) toast("この端末で通知を受け取ります");
  } catch (e) { console.warn(e); pushError = `${e.code || e.name}: ${e.message}`; if (ask) toast("通知を設定できませんでした"); }
}
/* 夜は通知を止める（時刻は日本時間。送る側の Apps Script が見て、止める時間なら送らない） */
for (const id of ["quietFrom", "quietTo"]) $(id).replaceChildren(...Array.from({ length: 24 }, (_, i) => h("option", { value: String(i), textContent: String(i) })));
function showQuiet() {
  const [from, to] = (store.get("quiet") || "22-7").split("-");
  $("quietOn").checked = !!store.get("quiet");
  $("quietFrom").value = from; $("quietTo").value = to;
  $("quietTimes").hidden = !$("quietOn").checked;
}
function saveQuiet() {
  const value = $("quietOn").checked && $("quietFrom").value !== $("quietTo").value ? `${$("quietFrom").value}-${$("quietTo").value}` : "";
  store.set("quiet", value); $("quietTimes").hidden = !$("quietOn").checked;
  const token = store.get("pushToken");
  if (!token) return toast(value ? "通知を受け取る設定をすると、この時間は止まります" : "保存しました");
  run(null, null, async () => { await setDoc(doc(db, "pushTokens", token), { uid: user.uid, updatedAt: serverTimestamp(), quiet: value }); toast(value ? `${value.replace("-", "時〜")}時は通知を止めます` : $("quietOn").checked ? "始まりと終わりが同じ時刻のときは、止めません" : "通知を止めない設定にしました"); });
}
["quietOn", "quietFrom", "quietTo"].forEach(id => $(id).onchange = saveQuiet);
showQuiet();
function showPushStatus() {
  const perm = "Notification" in window ? Notification.permission : "none";
  const rows = [
    [pushSupported(), "このブラウザは通知に対応"],
    [perm === "granted", "通知が許可されている" + (perm === "denied" ? "（ブロック中：アドレス欄の左のアイコンから許可）" : "")],
    [!!store.get("pushToken") && !pushError, "この端末が登録されている"]
  ];
  $("pushStatus").replaceChildren(...rows.map(([ok, text]) => h("p", { textContent: (ok ? "✅ " : "❌ ") + text })),
    ...(pushError ? [h("p", { class: "error", textContent: "エラー：" + pushError })] : []));
}
$("openPushCheck").onclick = () => { $("notices").hidden = true; showPushStatus(); $("pushDialog").showModal(); };
$("pushRetry").onclick = e => run(e.currentTarget, null, async () => { await registerPush(true); showPushStatus(); });
$("pushLocal").onclick = e => run(e.currentTarget, null, async () => {
  if (!pushSupported() || Notification.permission !== "granted") return toast("先に通知を許可してください");
  await navigator.serviceWorker.register("firebase-messaging-sw.js");
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification("テスト通知", { body: "これが見えれば、端末の設定は大丈夫です", icon: "icon-192.png" });
  toast("テスト通知を出しました");
});
document.querySelectorAll("[data-enable-push]").forEach(b => b.onclick = () => run(b, null, () => registerPush(true)));
navigator.serviceWorker?.addEventListener("message", e => { if (e.data?.postId) goToPost(e.data.postId); });

/* ---------- プロフィールとメニュー ---------- */
let picked = "👤";
function drawAvatars() {
  $("avatarGrid").replaceChildren(...AVATARS.map(a => h("button", { type: "button", role: "radio", "aria-checked": String(a === picked), textContent: a, onclick: () => { picked = a; drawAvatars(); } })));
}
function closeMenu() { $("side").classList.remove("open"); $("scrim").hidden = true; }
$("menuButton").onclick = () => { $("side").classList.add("open"); $("scrim").hidden = false; };
$("scrim").onclick = closeMenu;
/* ---------- この端末にログインを残す ---------- */
const canStore = (() => { try { localStorage.setItem("probe", "1"); localStorage.removeItem("probe"); return !!window.indexedDB; } catch { return false; } })();
if (!canStore) $("storageNote").hidden = false;
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let installEvent = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvent = e; $("installApp").hidden = false; drawA2hs(); });
$("installApp").onclick = async () => {
  if (!installEvent) return;
  installEvent.prompt(); await installEvent.userChoice;
  installEvent = null; $("installApp").hidden = true; drawA2hs();
};
// ホーム画面に追加する案内（スマホで、まだ追加していない人だけ。「あとで」は14日お休み）
function a2hsContent() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /Line\/|Instagram|FBAN|FBAV/.test(ua);
  const steps = inApp ? ["いま開いているのはアプリの中のブラウザです。右上のメニューから「ブラウザで開く」を選び、"
        + (ios ? "Safari" : "Chrome") + " で開き直してください。"]
    : ios ? ["Safari で開いている画面の下（または上）の共有ボタン □↑ を押す", "メニューを下にスクロールして「ホーム画面に追加」を押す", "右上の「追加」を押す。ホーム画面のアイコンから開けます"]
    : installEvent ? ["下の「ホーム画面に追加」ボタンを押して、表示された画面で「インストール」を押す"]
    : ["Chrome の右上のメニュー（︙）を押す", "「ホーム画面に追加」または「アプリをインストール」を押す", "「追加」を押す。ホーム画面のアイコンから開けます"];
  return { steps, inApp, ios };
}
function drawA2hs() {
  const box = $("a2hs");
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const snooze = +store.get("a2hsSnooze") || 0;
  box.hidden = onbOpen || standalone() || !(ios || android) || store.get("a2hsOff") === "1" || Date.now() < snooze || !user;
  if (box.hidden) return;
  const { steps, inApp } = a2hsContent();
  $("a2hsSteps").replaceChildren(...steps.map(t => h("li", { textContent: t })));
  $("a2hsInstall").hidden = !installEvent || inApp;
}
$("a2hsInstall").onclick = () => $("installApp").click();
$("a2hsLater").onclick = () => { store.set("a2hsSnooze", String(Date.now() + 14 * 864e5)); $("a2hs").hidden = true; };
$("a2hsNever").onclick = () => { store.set("a2hsOff", "1"); $("a2hs").hidden = true; };
/* 名前だけで参加した人が、あとからGoogleアカウントに引き継ぐ（IDはそのまま。投稿やリアクションも残る） */
function showLink() { $("linkBox").hidden = !user?.isAnonymous; $("linkError").textContent = ""; }
$("linkGoogle").onclick = e => run(e.currentTarget, "linkError", async () => {
  try { await linkWithPopup(auth.currentUser, new GoogleAuthProvider()); }
  catch (err) {
    if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(err.code)) return;
    if (["auth/credential-already-in-use", "auth/email-already-in-use"].includes(err.code)) fail("このGoogleアカウントは、すでに別のアカウントで使われています。別のGoogleアカウントを選んでください。");
    throw err;
  }
  await auth.currentUser.getIdToken(true);
  const cu = auth.currentUser, email = cu.email || cu.providerData.find(x => x.email)?.email || "";
  try { await updateDoc(doc(db, "memberPrivate", cu.uid), { loginId: email }); } catch (err) { console.warn(err); }
  showLink(); showKeepStatus();
  toast("Googleアカウントに引き継ぎました。次からはGoogleで入れます");
});
function showKeepStatus() {
  $("keepStatus").textContent = !canStore ? "このブラウザは情報を保存できない設定です。閉じるとログインし直しになります。"
    : user.isAnonymous ? "この端末のこのブラウザに保存されています。ログアウトやサイトのデータ削除をすると、申請し直しになります。"
    : "この端末に保存されています。ログアウトするまで続きます。";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  $("installHelp").textContent = standalone() ? "ホーム画面（アプリ）から開いています。"
    : ios ? `iPhone・iPadは、しばらく開かないと保存した情報が消えることがあります。共有ボタンから「ホーム画面に追加」すると消えにくくなります。ただしアイコンから開くと、もう一度ログインが必要です${user.isAnonymous ? "（名前で参加した人は、再申請と承認が必要です）" : ""}。`
    : "ホーム画面に追加（アプリとしてインストール）すると、開きやすく、情報も消えにくくなります。";
}

document.querySelectorAll("[data-profile]").forEach(b => b.onclick = () => {
  closeMenu();
  showKeepStatus(); showLink(); showQuiet();
  $("profileForm").hidden = isOwner;
  picked = me.avatar; drawAvatars(); $("profileName").value = me.name;
  $("soundToggle").checked = store.get("sound") !== "off";
  $("profileDialog").showModal();
});
$("profileForm").addEventListener("submit", e => {
  e.preventDefault();
  run(e.submitter, "profileError", async () => {
    const name = $("profileName").value.trim();
    if (!name) fail("名前を入力してください。");
    await updateDoc(doc(db, "members", user.uid), { name, avatar: picked });
    store.set("sound", $("soundToggle").checked ? "on" : "off");
    $("profileDialog").close(); toast("プロフィールを更新しました");
  });
});
document.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { closeMenu(); $(b.dataset.open).showModal(); });
// 管理者ダッシュボードの全画面（選んだ状態はこの端末に覚える）
const setDashFull = on => { $("dashboard").classList.toggle("full", on); $("dashFull").setAttribute("aria-pressed", String(on)); $("dashFull").textContent = on ? "全画面をやめる" : "全画面にする"; store.set("dash:full", on ? "1" : ""); };
$("dashFull").onclick = () => setDashFull(!$("dashboard").classList.contains("full"));
setDashFull(store.get("dash:full") === "1");
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());

const hasDraft = () => [...document.querySelectorAll("#posts textarea")].some(i => i.value);
// 開きっぱなしで日付が変わったら、表示する日も進める（自分で選んだ日は動かさない）
let todayKey = ymd(new Date()), hiddenAt = 0;
function rollDay() {
  const now = ymd(new Date());
  if (now === todayKey) return;
  const follow = (ymd(current) === todayKey || ymd(current) === autoKey) && !hasDraft();
  todayKey = now;
  if (view !== "app" || datePending) return;
  follow ? showDefault() : updateDate();
  renderPosts();
}
// 30分以上たってから開き直したら「最初に開いたとき」と同じ日にする（入力中は動かさない）
function reopen() {
  const away = hiddenAt && Date.now() - hiddenAt > 30 * 60000;
  hiddenAt = 0;
  if (!away || view !== "app" || datePending || document.querySelector("dialog[open]")) return;
  if (hasDraft()) return;
  showDefault(); renderPosts();
}
setInterval(() => { rollDay(); retime(); }, 30000);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else { rollDay(); reopen(); }
});
// メニューを開いたまま画面が広がったら閉じる（暗い膜が残らないように）
matchMedia("(max-width:768px),(max-height:500px) and (max-width:1000px)").addEventListener?.("change", closeMenu);
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });

/* ---------- 管理者 ---------- */
let requests = [], appeals = [], suspendedIds = new Set(), privates = {};
// オンライン状況：開いている間2分ごとに「いま開いている」と記録する（管理者だけが読める）
// 在席の記録：開いていて・つながっていて・最近操作があるときだけ「オンライン」。
// 状態が変わったときに1回、オンラインの間は1分に1回だけ書く（サーバーへの書き込みを増やさない）
const HEARTBEAT = 60000, IDLE = 5 * 60000, ONLINE_WINDOW = 150000;
function startPresence() {
  // 「この端末は動いている」という合図を、6時間に1回だけ記録する（記録が止まっていないかを、監視で確かめるため）
  try { if (Date.now() - (+store.get("hbAt") || 0) > 6 * 36e5) { store.set("hbAt", String(Date.now())); audit("hb", "info", "起動"); } } catch { /* 合図が送れなくても、動作には影響しない */ }
  let sent = null, sentAt = 0, active = Date.now();
  const want = () => !document.hidden && navigator.onLine !== false && Date.now() - active < IDLE;
  const sync = force => {
    if (!user) return;
    const on = want(), now = Date.now();
    if (!force && on === sent && (!on || now - sentAt < HEARTBEAT)) return;
    if (on === sent && now - sentAt < 5000) return;
    sent = on; sentAt = now;
    setDoc(doc(db, "presence", user.uid), { at: serverTimestamp(), online: on }).catch(e => console.warn(e));
  };
  const touch = () => { const idle = Date.now() - active >= IDLE; active = Date.now(); if (idle || sent === false) sync(false); };
  const onVisible = () => { if (!document.hidden) active = Date.now(); sync(true); };
  const leave = () => { sent = false; sentAt = Date.now(); setDoc(doc(db, "presence", user.uid), { at: serverTimestamp(), online: false }).catch(() => {}); };
  const net = () => sync(true);
  const timer = setInterval(() => sync(false), 30000);
  const events = ["pointerdown", "keydown", "scroll", "touchstart"];
  events.forEach(e => addEventListener(e, touch, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("pagehide", leave); addEventListener("online", net); addEventListener("offline", net);
  appSubs.push(() => { clearInterval(timer); events.forEach(e => removeEventListener(e, touch, true)); document.removeEventListener("visibilitychange", onVisible); removeEventListener("pagehide", leave); removeEventListener("online", net); removeEventListener("offline", net); });
  sync(true);
}
const isOnline = id => { const p = presence[id]; return !!p && p.online === true && Date.now() - millis(p.at) < ONLINE_WINDOW; };

function renderMonitors() {
  $("monitorBox").hidden = !isOwner;
  if (!isOwner) return;
  $("monitorList").replaceChildren(...(monitors.length ? monitors.map(m => h("div", { class: "item" },
    h("div", {}, h("b", { textContent: m.note || "（メモなし）" }), h("div", { class: "muted small", textContent: "UID：" + m.id })),
    button("取り消す", "danger", async () => { await deleteDoc(doc(db, "monitors", m.id)); audit("admin", "warn", "監視専用アカウントの許可を取り消した"); toast("取り消しました"); }, "この監視アカウントの許可を取り消しますか？")))
    : none("許可している監視アカウントはありません")));
}
$("monitorAdd").onclick = e => run(e.currentTarget, "dashError", async () => {
  if (!isOwner) fail("オーナーだけが変更できます。");
  const id = $("monitorUid").value.trim();
  if (!/^[A-Za-z0-9]{20,40}$/.test(id)) fail("UIDの形が正しくありません（監視ページに表示される文字を、そのまま貼ってください）。");
  if (id === user.uid) fail("自分自身は追加できません。");
  await setDoc(doc(db, "monitors", id), { at: serverTimestamp(), note: $("monitorNote").value.trim().slice(0, 40) });
  audit("admin", "warn", "監視専用アカウントを許可した"); $("monitorUid").value = ""; $("monitorNote").value = ""; toast("許可しました");
});
const ajOn = a => a?.enabled === true && (a.until == null || a.until > Date.now());
function renderAutoJoin() {
  $("autoJoinBox").hidden = !isOwner;
  if (!isOwner) return;
  const on = ajOn(autoJoin);
  $("autoJoinState").textContent = on ? (autoJoin.until ? `オンです（${mdhm(autoJoin.until)} まで）。いまは、招待コードを入れた人がすぐ使えます。` : "オンです（手動で切るまで）。いまは、招待コードを入れた人がすぐ使えます。") : "オフです。参加するには、これまでどおり承認が必要です。";
  $("autoJoinState").classList.toggle("warn", on);
  $("ajOn").hidden = on; $("ajFor").closest("label").hidden = on; $("ajOff").hidden = !on;
}
$("ajOn").onclick = e => run(e.currentTarget, "dashError", async () => {
  if (!isOwner) fail("オーナーだけが変更できます。");
  const ms = Number($("ajFor").value), forever = ms === 0;
  if (!confirm(forever ? "期限をつけずに、招待コードを知っている人が承認なしですぐ参加できるようにします。オフにするまで続き、招待コードが外に出ると誰でも入れます。オンにしますか？" : "招待コードを知っている人が、承認なしですぐ参加できるようになります。オンにしますか？")) return;
  await setDoc(doc(db, "config", "autoJoin"), { enabled: true, until: forever ? null : Date.now() + ms, at: serverTimestamp() });
  audit("admin", "warn", forever ? "招待コードだけの参加（承認なし）を無期限でオンにした" : "招待コードだけの参加（承認なし）をオンにした"); toast("オンにしました");
});
$("ajOff").onclick = e => run(e.currentTarget, "dashError", async () => {
  await setDoc(doc(db, "config", "autoJoin"), { enabled: false, until: null, at: serverTimestamp() });
  audit("admin", "info", "招待コードだけの参加（承認なし）をオフにした"); toast("オフにしました");
});

// 使われ方のまとめ（人数だけ。名前は出さない）
function renderStats() {
  const pane = $("statsList"); if (!pane || !isAdmin) return;
  const pupils = Object.values(members).filter(m => !adminIds.has(m.id) && !suspendedIds.has(m.id));
  const cnt = c => pupils.filter(m => m.classId === c).length;
  const week = Date.now() - 7 * 86400000;
  const active = pupils.filter(m => presence[m.id]?.at && millis(presence[m.id].at) >= week).length;
  const pushOn = pupils.filter(m => tokenUids.has(m.id)).length;
  const pct = (a, b) => b ? `（${Math.round(a / b * 100)}%）` : "";
  const recent = allPosts.filter(p => millis(p.createdAt) >= week);
  const by = c => recent.filter(p => p.category === c).length;
  const rows = [
    ["生徒の人数", `${pupils.length}人（7-1組 ${cnt("7-1")}人・7-2組 ${cnt("7-2")}人）`],
    ["この7日間に使った人", `${active}人${pct(active, pupils.length)}`],
    ["通知を許可している人", `${pushOn}人${pct(pushOn, pupils.length)}`],
    ["この7日間の新しい投稿", `${recent.length}件（予定 ${by("予定")}・宿題 ${by("宿題")}・連絡事項 ${by("連絡事項")}）`],
    ["予約中の投稿", `${allPosts.filter(p => p.publishAt && p.publishAt > Date.now()).length}件`],
    ["App Check（いま開いているこの端末）", acStatus === "off" ? "使っていません（キーが空です）" : acStatus === "ok" ? "トークンを取得できました" : acStatus === "checking" ? "確認中…" : "取得できません（" + acStatus.slice(3) + "）"]];
  const noPush = pupils.filter(m => !tokenUids.has(m.id)).map(m => m.name);
  if (pupils.length) rows.splice(3, 0, ["通知をまだ許可していない人", noPush.length ? noPush.join("、") : "全員が許可しています"]);
  pane.replaceChildren(...rows.map(([k, v]) => h("div", { class: "item" }, h("b", { textContent: k }), h("span", { textContent: v }))));
}

/* ---------- 季節の演出（管理者の画面）：いつ・何が出るか、今日はどうなっているか ---------- */
function drawOnbAdmin() {
  if (!$("onbPushCfg")) return;
  $("onbPushCfg").checked = onbCfg.push !== false; $("onbA2hsCfg").checked = onbCfg.a2hs !== false;
  $("onbRevNote").textContent = `いまの案内の版：${Number(onbCfg.rev) || 1}（端末ごとに、この版を1回だけ表示します）`;
}
function saveOnb(extra = {}) { return run(null, "dashError", async () => { await setDoc(doc(db, "settings", "onboarding"), { push: $("onbPushCfg").checked, a2hs: $("onbA2hsCfg").checked, rev: Number(onbCfg.rev) || 1, ...extra }); toast("保存しました"); }); }
function drawSeasons() {
  const box = $("seasonList"); if (!box) return;
  const api = window.shiraganeSeason;
  $("seasonAll").checked = !seasonCfg.off;
  if (!api) { box.replaceChildren(h("p", { class: "muted", textContent: "読み込み中です。" })); return; }
  const md = a => `${a[0]}/${a[1]}`;
  const list = api.status();
  $("seasonNow").textContent = !seasonCfg.off ? (list.find(x => x.now && x.allowed) ? `いま「${list.find(x => x.now && x.allowed).name}」の演出が出ています。` : "いまは演出の時期ではありません。") : "すべての演出を止めています。";
  box.replaceChildren(...list.map(x => {
    const cb = h("input", { type: "checkbox", checked: x.allowed, "aria-label": `${x.name}を使う`, onchange: () => run(null, "dashError", async () => { await setDoc(doc(db, "settings", "seasons"), { off: !!seasonCfg.off, disabled: { ...(seasonCfg.disabled || {}), [x.id]: !cb.checked } }); toast(cb.checked ? `${x.name}をオンにしました` : `${x.name}をオフにしました`); }) });
    const when = x.now ? "いま" : `次は ${x.next.getFullYear()}/${x.next.getMonth() + 1}/${x.next.getDate()} から`;
    return h("div", { class: "item season-row" },
      h("label", { class: "check" }, cb, h("b", { textContent: x.name })),
      h("span", { class: "muted", textContent: `${md(x.from)}${x.from[0] === x.to[0] && x.from[1] === x.to[1] ? "" : "〜" + md(x.to)}　${when}${x.allowed ? "" : "（オフ）"}` }),
      h("span", { textContent: `動き：${x.effect}` }), h("span", { textContent: `あいさつ：${x.greeting}` }),
      h("a", { class: "link", href: `?season=${x.id}`, target: "_blank", rel: "noopener", textContent: "この演出を試す（自分だけ）" }));
  }));
}
window.addEventListener("season-status", () => { if (isAdmin) drawSeasons(); });

/* ---------- 管理者通知：だれがオンライン／オフラインになった、既読をつけた（この端末で、管理者の画面が開いているあいだ） ---------- */
const ALERT_KINDS = [["online", "オンラインになった"], ["offline", "オフラインになった"], ["read", "投稿を既読にした"]];
let alertFeed = [], alertReady = { presence: false }, alertCfg = {}; // alertCfg：閉じているときも通知する設定（settings/adminAlerts）
const alertPrefs = () => { try { return { on: false, online: true, offline: true, read: true, ...JSON.parse(store.get("alerts:" + user.uid) || "{}") }; } catch { return { on: false, online: true, offline: true, read: true }; } };
const saveAlertPrefs = p => store.set("alerts:" + user.uid, JSON.stringify(p));
function alertEvent(kind, uid, text) {
  const pr = alertPrefs();
  if (!pr.on || !pr[kind] || uid === user.uid) return;
  alertFeed.unshift({ at: Date.now(), kind, text }); alertFeed.length = Math.min(alertFeed.length, 50);
  drawAlerts();
  toast(text);
  if (document.hidden && "Notification" in window && Notification.permission === "granted") { try { new Notification("管理者通知", { body: text, icon: "icon-192.png", tag: "alert-" + kind }); } catch { /* 通知が出せなくても、画面の中には出ている */ } }
}
const memberName = id => { const m = members[id]; return m ? m.name : "不明な人"; };
function watchPresence(s) {
  if (!alertReady.presence) { alertReady.presence = true; return; }
  if (s.metadata.fromCache && s.metadata.hasPendingWrites) return;
  s.docChanges().forEach(c => {
    if (c.type === "removed" || c.doc.metadata.hasPendingWrites) return;
    const now = c.doc.data().online === true, old = c.type === "modified" ? presence[c.doc.id]?.online === true : false;
    if (now === old) return;
    alertEvent(now ? "online" : "offline", c.doc.id, `${memberName(c.doc.id)}さんが${now ? "オンラインになりました" : "オフラインになりました"}`);
  });
}
// 画面に出ている投稿ごとの既読の記録を見て、あとから増えた分を知らせる（全投稿をまとめて読むと、読み取り回数が増えすぎるため）
function watchReads(s, pid) {
  s.docChanges().forEach(c => {
    if (c.type !== "added" || c.doc.metadata.hasPendingWrites) return;
    const p = allPosts.find(x => x.id === pid);
    alertEvent("read", c.doc.id, `${memberName(c.doc.id)}さんが「${(p?.title || "投稿").slice(0, 30)}」を既読にしました`);
  });
}
function drawAlerts() {
  const box = $("alertFeed"); if (!box) return;
  const pr = alertPrefs();
  $("alertOn").checked = pr.on;
  ALERT_KINDS.forEach(([k]) => { $("alert_" + k).checked = pr[k]; $("alert_" + k).disabled = !pr.on; });
  $("bgOn").checked = alertCfg.on === true;
  ["online", "offline", "read"].forEach(k => { $("bg_" + k).checked = alertCfg[k] !== false; $("bg_" + k).disabled = alertCfg.on !== true; });
  box.replaceChildren(...(alertFeed.length ? alertFeed.map(a => h("li", {}, h("small", { textContent: new Date(a.at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) }), h("span", { textContent: a.text }))) : [h("li", { class: "muted", textContent: pr.on ? "まだありません。だれかが動くと、ここに出ます。" : "オフです。" })]));
}
function initAlerts() {
  $("alertOn").onchange = async () => {
    const pr = alertPrefs(); pr.on = $("alertOn").checked; saveAlertPrefs(pr);
    if (pr.on && "Notification" in window && Notification.permission === "default") { try { await Notification.requestPermission(); } catch { /* 許可されなくても、画面の中には出る */ } }
    drawAlerts();
  };
  ALERT_KINDS.forEach(([k]) => { $("alert_" + k).onchange = () => { const pr = alertPrefs(); pr[k] = $("alert_" + k).checked; saveAlertPrefs(pr); }; });
  $("alertClear").onclick = () => { alertFeed = []; drawAlerts(); };
  const saveBg = () => run(null, null, async () => {
    const on = $("bgOn").checked;
    await setDoc(doc(db, "settings", "adminAlerts"), { on, online: $("bg_online").checked, offline: $("bg_offline").checked, read: $("bg_read").checked });
    audit("admin", "info", "閉じているときの管理者通知を" + (on ? "オン" : "オフ") + "にしました");
  });
  ["bgOn", "bg_online", "bg_offline", "bg_read"].forEach(id => { $(id).onchange = saveBg; });
  drawAlerts();
}

/* ---------- 使用量（Apps Scriptが adminInfo/usage に書く） ---------- */
const USAGE_LIMITS = [["reads", "読み取り", 50000], ["writes", "書き込み", 20000], ["deletes", "削除", 20000]];
let usageDoc = null;
function drawUsage() {
  const box = $("usageBox"); if (!box) return;
  const u = usageDoc;
  if (!u) { box.replaceChildren(h("p", { class: "muted", textContent: "まだ記録がありません。Apps Script の更新と設定のあと、5〜30分で出ます。" })); $("usageNote").textContent = ""; return; }
  box.replaceChildren(...USAGE_LIMITS.map(([k, label, max]) => {
    const n = Number(u[k] || 0), pct = Math.round(n / max * 100);
    const bar = h("progress", { max, value: Math.min(n, max), class: pct >= 80 ? "hot" : "" });
    return h("div", { class: "usage-row" }, h("b", {}, h("span", { textContent: label }), h("span", { textContent: `${n.toLocaleString("ja-JP")} / ${max.toLocaleString("ja-JP")}（${pct}%）` })), bar);
  }));
  $("usageNote").textContent = u.err ? "取得できませんでした：" + String(u.err).slice(0, 160) + "　→ Google Cloud の「IAM」で、Apps Script のサービスアカウントに「モニタリング閲覧者」の役割を付けてください。" : `${when(u.at)} に更新`;
}

/* ---------- バックアップ ---------- */
const BACKUP_COLS = ["posts", "announcements", "tags", "periods", "bars", "countdowns", "settings", "members"], BACKUP_BIG = ["files", "images"];
const toPlain = v => v && typeof v.toMillis === "function" ? { __ts: v.toMillis() } : Array.isArray(v) ? v.map(toPlain) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toPlain(x)])) : v;
const fromPlain = v => Array.isArray(v) ? v.map(fromPlain) : v && typeof v === "object" ? (typeof v.__ts === "number" && Object.keys(v).length === 1 ? Timestamp.fromMillis(v.__ts) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromPlain(x)]))) : v;
let backupData = null;
async function exportBackup() {
  const cols = [...BACKUP_COLS, ...($("backupFiles").checked ? BACKUP_BIG : [])], out = { app: "shiragane", version: APP_V, at: Date.now(), collections: {} };
  for (const c of cols) { const s = await getDocs(collection(db, c)); out.collections[c] = Object.fromEntries(s.docs.map(d => [d.id, toPlain(d.data())])); }
  const text = JSON.stringify(out), a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: `shiragane-backup-${new Date().toLocaleDateString("sv-SE").replaceAll("-", "")}-${new Date().toTimeString().slice(0, 5).replace(":", "")}.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  const n = Object.values(out.collections).reduce((t, o) => t + Object.keys(o).length, 0);
  $("backupExportNote").textContent = `${n}件を書き出しました（${kb(text.length)}）`;
  audit("admin", "info", `バックアップを書き出し（${n}件）`);
}
function readBackupFile(file) {
  backupData = null; $("backupRestore").disabled = true; $("backupResult").textContent = "";
  if (!file) { $("backupInfo").textContent = "ファイルを選ぶと、中身がここに出ます。"; return; }
  if (file.size > 40 * 1024 * 1024) { $("backupInfo").textContent = "ファイルが大きすぎます。"; return; }
  file.text().then(t => {
    const d = JSON.parse(t);
    if (d.app !== "shiragane" || !d.collections || typeof d.collections !== "object") throw new Error("形式がちがいます");
    backupData = d;
    const names = { posts: "投稿", announcements: "リマインダー", tags: "タグ", periods: "期間", bars: "お知らせバー", countdowns: "カウントダウン", settings: "設定", files: "ファイル", images: "画像" };
    $("backupInfo").textContent = `${new Date(d.at).toLocaleString("ja-JP")} のバックアップ（v${d.version}）：` + Object.entries(names).filter(([k]) => d.collections[k]).map(([k, n]) => `${n}${Object.keys(d.collections[k]).length}件`).join("、");
    $("backupRestore").disabled = false;
  }).catch(() => { $("backupInfo").textContent = "このファイルは読み込めません。書き出したバックアップを選んでください。"; });
}
async function restoreBackup() {
  if (!backupData) return;
  const overwrite = document.querySelector("[name=backupMode]:checked").value === "all";
  if (!confirm(overwrite ? "いまのデータを、バックアップの内容で上書きします。よろしいですか？" : "消えているものだけを、バックアップから戻します。よろしいですか？")) return;
  let ok = 0, skipped = 0, bad = 0, why = "";
  for (const [c, docs] of Object.entries(backupData.collections)) {
    if (![...BACKUP_COLS, ...BACKUP_BIG].includes(c) || c === "members") continue;
    const have = new Set((await getDocs(collection(db, c))).docs.map(d => d.id));
    for (const [id, data] of Object.entries(docs)) {
      if (!overwrite && have.has(id)) { skipped++; continue; }
      try { await setDoc(doc(db, c, id), fromPlain(data)); ok++; } catch (e) { bad++; why = why || friendly(e); }
    }
  }
  $("backupResult").textContent = `戻したもの${ok}件、変えなかったもの${skipped}件` + (bad ? `、戻せなかったもの${bad}件（${why}）` : "");
  audit("admin", "warn", `バックアップから復元（${ok}件）`);
}

function startAdmin() {
  alertFeed = []; alertReady = { presence: false }; initAlerts();
  drawOnbAdmin(); $("onbPushCfg").onchange = $("onbA2hsCfg").onchange = () => saveOnb(); $("onbAgain").onclick = () => confirm("まだ案内を見ていない人も、見た人も、全員の端末にもう一度、最初の案内を表示します。よろしいですか？") && saveOnb({ rev: (Number(onbCfg.rev) || 1) + 1 });
  drawSeasons(); $("seasonAll").onchange = () => run(null, "dashError", async () => { await setDoc(doc(db, "settings", "seasons"), { off: !$("seasonAll").checked, disabled: seasonCfg.disabled || {} }); toast($("seasonAll").checked ? "季節の演出をオンにしました" : "季節の演出をすべて止めました"); });
  usageDoc = null; drawUsage();
  appSubs.push(onSnapshot(doc(db, "adminInfo", "usage"), s => { usageDoc = s.data() || null; drawUsage(); }, () => {}));
  $("backupExport").onclick = e => run(e.currentTarget, null, exportBackup);
  $("backupFile").onchange = e => readBackupFile(e.target.files[0]);
  $("backupRestore").onclick = e => run(e.currentTarget, null, restoreBackup);
  listen(collection(db, "presence"), s => { watchPresence(s); presence = Object.fromEntries(list(s).map(p => [p.id, p])); renderDashboard(); });
  const tick = setInterval(() => { if ($("dashboard").open) { renderDashboard(); renderAutoJoin(); renderStats(); } }, 30000);
  appSubs.push(() => clearInterval(tick));
  listen(collection(db, "requests"), s => { requests = list(s); renderDashboard(); renderNotices(); });
  listen(collection(db, "appeals"), s => { appeals = list(s).sort((a, b) => millis(b.createdAt) - millis(a.createdAt)); renderDashboard(); });
  listen(collection(db, "admins"), s => { adminIds = new Set(s.docs.map(d => d.id)); renderDashboard(); cards.forEach(drawStatus); });
  listen(collection(db, "suspended"), s => { suspendedIds = new Set(s.docs.map(d => d.id)); renderDashboard(); cards.forEach(drawStatus); });
  listen(collection(db, "memberPrivate"), s => { privates = Object.fromEntries(list(s).map(m => [m.id, m])); renderDashboard(); });
  if (isOwner) listen(collection(db, "monitors"), s => { monitors = list(s); renderMonitors(); });
  if (isOwner) listen(doc(db, "config", "autoJoin"), s => { autoJoin = s.data() || {}; renderAutoJoin(); });
  listen(collection(db, "pushTokens"), s => { tokenUids = new Set(list(s).map(t => t.uid)); renderStats(); });
  listen(doc(db, "config", "invite"), s => { $("inviteCode").value = s.data()?.code || ""; });
  listen(collection(db, "adminInbox"), s => { inbox = list(s); renderNotices(); });
  appSubs.push(() => { logUnsub?.(); logUnsub = null; canLog = false; logs = []; viewerIds = new Set(); });
  if (isOwner) { setLogAccess(true); listen(collection(db, "securityViewers"), s => { viewerIds = new Set(s.docs.map(d => d.id)); renderDashboard(); }); }
  else listen(doc(db, "securityViewers", user.uid), s => setLogAccess(s.exists()));
  listen(collection(db, "announcements"), s => { reminders = list(s).sort((a, b) => millis(a.publishAt) - millis(b.publishAt)); renderReminders(); publishDue(); });
  const timer = setInterval(publishDue, 30000);
  appSubs.push(() => clearInterval(timer));
}
// 時刻が来たリマインダーを公開する（サイトを閉じている間は push/Code.gs が行う）
function publishDue() {
  reminders.filter(r => !r.published && millis(r.publishAt) <= Date.now())
    .forEach(r => updateDoc(doc(db, "announcements", r.id), { published: true }).catch(e => console.warn(e)));
}

const drawn = new Map();
function changed(key, data) {
  const sig = JSON.stringify(data);
  if (drawn.get(key) === sig) return false;
  drawn.set(key, sig); return true;
}
function showPane(name) {
  document.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  document.querySelector(`.dash-tabs [data-tab="${name}"]`)?.scrollIntoView?.({ inline: "center", block: "nearest" });
  document.querySelectorAll("[data-pane]").forEach(p => p.hidden = p.dataset.pane !== name);
  $("dashError").textContent = ""; $("dashboard").scrollTop = 0;
}
document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => showPane(b.dataset.tab));
$("onlyOnline").onchange = () => renderDashboard();

const button = (label, cls, fn, ask) => h("button", { type: "button", class: "btn small " + cls, textContent: label,
  onclick: e => run(e.currentTarget, "dashError", async () => { if (ask && !confirm(ask)) return; await fn(); }) });
const none = text => [h("p", { class: "muted", textContent: text })];

function renderDashboard() {
  renderStats();
  $("count-apply").textContent = requests.length || "";
  $("count-users").textContent = appeals.length || "";
  if (changed("requests", requests)) $("requestList").replaceChildren(...(requests.length ? requests.map(r => h("div", { class: "item" },
    h("strong", { textContent: `${r.avatar} ${r.name}（${TARGET[r.classId] || r.classId}）` }),
    h("span", { class: "muted", textContent: r.loginId || `名前だけで参加・確認番号 ${checkCode(r.id)}` }),
    h("div", { class: "row" },
      button("承認", "primary", async () => {
        const b = writeBatch(db);
        b.set(doc(db, "members", r.id), { name: r.name, classId: r.classId, avatar: r.avatar, pushed: false });
        b.set(doc(db, "memberPrivate", r.id), { loginId: r.loginId, approvedAt: serverTimestamp() });
        b.delete(doc(db, "requests", r.id));
        await b.commit(); toast("承認しました"); audit("admin", "info", `参加を承認：${r.name}`);
      }),
      button("拒否", "danger", async () => { await deleteDoc(doc(db, "requests", r.id)); toast("拒否しました"); audit("admin", "info", `参加を拒否：${r.name}`); }, `${r.name}さんの申請を拒否しますか？`)))) : none("申請はありません")));

  // 管理者は先頭に並べ、クラスでは分けない。ほかの人はクラス順
  const everyone = Object.values(members).sort((a, b) => (adminIds.has(b.id) - adminIds.has(a.id)) || (adminIds.has(a.id) ? 0 : a.classId.localeCompare(b.classId)) || a.name.localeCompare(b.name, "ja"));
  const online = everyone.filter(m => isOnline(m.id)), only = $("onlyOnline").checked;
  const people = only ? online : everyone;
  $("onlineSummary").textContent = `オンライン ${online.length}人 ／ 全員 ${everyone.length}人`;
  if (changed("members", [people, [...suspendedIds], privates, [...adminIds], [...viewerIds], online.map(m => m.id), only, everyone.length, Object.values(presence).map(p => millis(p.at))])) $("memberList").replaceChildren(...(people.length ? people.map(m => {
    const stopped = suspendedIds.has(m.id), boss = adminIds.has(m.id), named = !privates[m.id]?.loginId;
    // 管理者の任命と解除は、最初の管理者だけ
    const role = isOwner && (boss
      ? button("管理者から外す", "secondary", async () => { await deleteDoc(doc(db, "admins", m.id)); await deleteDoc(doc(db, "securityViewers", m.id)).catch(() => {}); toast("管理者から外しました"); audit("admin", "warn", `管理者から外した：${m.name}`); }, `${m.name}さんを管理者から外しますか？`)
      : !named && !stopped && button("管理者にする", "secondary", async () => { await setDoc(doc(db, "admins", m.id), { addedAt: serverTimestamp() }); toast("管理者にしました"); audit("admin", "warn", `管理者にした：${m.name}`); },
          `${m.name}さんを管理者にしますか？\n投稿の作成・削除、参加の承認、ユーザーの停止ができるようになります。信頼できる人だけにしてください。`));
    const viewer = isOwner && boss && button(viewerIds.has(m.id) ? "監視ログを見せない" : "監視ログを見せる", "secondary", async () => {
      if (viewerIds.has(m.id)) { await deleteDoc(doc(db, "securityViewers", m.id)); toast("監視ログを見せないようにしました"); audit("admin", "warn", `監視ログの閲覧を外した：${m.name}`); }
      else { await setDoc(doc(db, "securityViewers", m.id), { at: serverTimestamp() }); toast("監視ログを見せるようにしました"); audit("admin", "warn", `監視ログの閲覧を許可した：${m.name}`); }
    }, viewerIds.has(m.id) ? "" : `${m.name}さんに監視ログを見せますか？\n不審な動きや、誰がいつ何をしたかの記録を見られるようになります。信頼できる人だけにしてください。`);
    const stat = isOnline(m.id) ? h("span", { class: "presence on", textContent: "オンライン" })
      : h("span", { class: "presence", textContent: presence[m.id] ? "オフライン・最後に開いた " + when(presence[m.id].at) : "オフライン・まだ記録なし" });
    const sel = h("div", { class: "segment mini", role: "group", "aria-label": "クラス" }, ["7-1", "7-2"].map(c => h("button", { type: "button", "aria-pressed": String(m.classId === c),
      onclick: e => { if (m.classId !== c) run(e.currentTarget, "dashError", async () => { await updateDoc(doc(db, "members", m.id), { classId: c }); toast(`${m.name}さんを${c}組にしました`); audit("admin", "info", `クラスを変更：${m.name} → ${c}`); }); } },
      `${c}組`)));
    return h("div", { class: "item" },
      h("strong", { textContent: `${m.avatar} ${m.name}${boss ? "" : `（${m.classId}組）`}${boss ? "　［管理者］" : ""}${viewerIds.has(m.id) && boss ? "　［監視ログ閲覧可］" : ""}${stopped ? "　［停止中］" : ""}` }),
      stat,
      h("span", { class: "muted", textContent: privates[m.id] ? privates[m.id].loginId || `名前だけで参加・確認番号 ${checkCode(m.id)}` : "" }),
      // 管理者のアカウントを操作できるのは、最初の管理者だけ
      (isOwner || !boss) && h("div", { class: "row wrap" }, !boss && sel, role, viewer,
        button(stopped ? "再開" : "停止", stopped ? "secondary" : "danger", async () => {
          const ref = doc(db, "suspended", m.id);
          await (stopped ? deleteDoc(ref) : setDoc(ref, { at: serverTimestamp() }));
          toast(stopped ? "再開しました" : "停止しました"); audit("admin", "info", `${stopped ? "再開" : "停止"}：${m.name}`);
        }, `${m.name}さんを${stopped ? "再開" : "停止"}しますか？`),
        button("削除", "danger", async () => {
          const b = writeBatch(db);
          ["members","memberPrivate","suspended","appeals","presence", ...(isOwner ? ["admins"] : [])].forEach(c => b.delete(doc(db, c, m.id)));
          await b.commit(); toast("削除しました"); audit("admin", "warn", `ユーザーを削除：${m.name}`);
        }, `${m.name}さんを削除しますか？（招待コードを知っていると再申請できます）`)));
  }) : none("承認済みユーザーはいません")));

  if (changed("appeals", [appeals, appeals.map(a => [members[a.id]?.name, privates[a.id]?.loginId])])) $("appealList").replaceChildren(...(appeals.length ? appeals.map(a => h("div", { class: "item" },
    h("strong", { textContent: `${members[a.id]?.name || "不明"}（${privates[a.id]?.loginId || "確認番号 " + checkCode(a.id)}）` }),
    h("span", { class: "muted", textContent: when(a.createdAt) }),
    h("p", {}, lines(a.reason)),
    h("div", {}, button("履歴から削除", "danger", () => deleteDoc(doc(db, "appeals", a.id)), "この申し立てを削除しますか？")))) : none("異議申し立てはありません")));
}

function renderTags() {
  const sel = field("tagId"), keep = sel.value;
  sel.replaceChildren(h("option", { value: "", textContent: "タグなし" }), ...tags.map(t => h("option", { value: t.id, textContent: t.name })));
  sel.value = tags.some(t => t.id === keep) ? keep : "";
  if (!isAdmin) return;
  const box = $("tagList");
  tagRows.forEach((r, id) => { if (!tags.some(t => t.id === id)) { r.el.remove(); tagRows.delete(id); } });
  tags.forEach(t => {
    let r = tagRows.get(t.id);
    if (!r) {
      const name = h("input", { maxLength: 20, "aria-label": "タグ名" }), color = h("input", { type: "color", "aria-label": "色" });
      const el = h("div", { class: "item" }, h("div", { class: "row wrap" }, name, color,
        button("保存", "secondary", async () => { if (!name.value.trim()) fail("タグ名を入力してください。"); await updateDoc(doc(db, "tags", t.id), { name: name.value.trim(), color: color.value }); toast("タグを保存しました"); }),
        button("削除", "danger", () => deleteDoc(doc(db, "tags", t.id)), "このタグを削除しますか？")));
      r = { el, name, color, saved: {} }; tagRows.set(t.id, r); box.append(el);
    }
    // サーバー側の値が変わったときだけ反映する
    if (r.saved.name !== t.name) r.name.value = t.name;
    if (r.saved.color !== t.color) r.color.value = t.color;
    r.saved = { name: t.name, color: t.color };
  });
}
const tagRows = new Map();

// リマインダーに関連付ける投稿の選択肢（新しい順）
function fillRemPosts() {
  const select = $("remPost"), keep = select.value;
  const words = fold($("remPostSearch").value).split(/\s+/).filter(Boolean);
  const sorted = [...posts].sort((a, b) => b.startDate.localeCompare(a.startDate))
    .filter(p => p.id === keep || words.every(w => fold([p.title, plain(p.body), p.category].join(" ")).includes(w)));
  select.replaceChildren(h("option", { value: "", textContent: "なし" }),
    ...sorted.map(p => h("option", { value: p.id, textContent: `${+p.startDate.slice(5, 7)}/${+p.startDate.slice(8)}【${p.category}】${p.title}` })));
  select.value = sorted.some(p => p.id === keep) ? keep : "";
}
$("remPostSearch").addEventListener("input", fillRemPosts);
$("remPost").addEventListener("change", () => {
  const p = posts.find(x => x.id === $("remPost").value);
  if (!p) return;
  if (!$("remTitle").value.trim()) $("remTitle").value = p.title;
  if (p.classTarget !== "両方") $("remTarget").value = p.classTarget;
});
function renderReminders() {
  $("reminderList").replaceChildren(...(reminders.length ? reminders.map(r => h("div", { class: "item" },
    h("strong", { textContent: r.title }), r.body && h("p", { class: "muted" }, lines(r.body)),
    r.postId && h("span", { class: "muted", textContent: `関連：${posts.find(p => p.id === r.postId)?.title || "削除された投稿"}` }),
    h("span", { class: "muted", textContent: `${when(r.publishAt)}・${TARGET[r.classTarget]}・${r.published ? "通知済み" : "予約中"}` }),
    h("div", {}, button("削除", "danger", () => deleteDoc(doc(db, "announcements", r.id)), "このリマインダーを削除しますか？")))) : none("リマインダーはありません")));
}

function openDashboard(pane) { closeMenu(); if (!$("dashboard").open) $("dashboard").showModal(); showPane(pane); }
$("openDashboard").onclick = () => openDashboard("apply");
$("openReminder").onclick = () => openDashboard("rem");
$("inviteRandom").onclick = () => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  $("inviteCode").value = Array.from(crypto.getRandomValues(new Uint8Array(10)), n => abc[n % abc.length]).join("");
};
const adminForm = (id, fn) => $(id).addEventListener("submit", e => { e.preventDefault(); run(e.submitter, "dashError", () => fn(e.target)); });
adminForm("inviteForm", async () => {
  const code = normCode($("inviteCode").value);
  if (code.length < 10) fail("招待コードは10文字以上にしてください。「自動で作る」が安全です。");
  if (new Set(code).size < 6) fail("同じ文字ばかりの招待コードは使えません。「自動で作る」が安全です。");
  await setDoc(doc(db, "config", "invite"), { code }); toast("招待コードを保存しました"); audit("admin", "warn", "招待コードを変更した");
});
adminForm("tagForm", async f => {
  const name = $("newTagName").value.trim();
  if (!name) fail("タグ名を入力してください。");
  await addDoc(collection(db, "tags"), { name, color: $("tagColor").value }); f.reset(); toast("タグを追加しました");
});
adminForm("reminderForm", async f => {
  const title = $("remTitle").value.trim(), publishAt = new Date($("remAt").value);
  if (!title || Number.isNaN(publishAt.getTime())) fail("タイトルと通知日時を入力してください。");
  if (publishAt.getTime() < Date.now()) fail("通知日時は今より後にしてください。");
  const postId = $("remPost").value, linked = posts.find(p => p.id === postId);
  // 対象の人が見られない投稿は関連付けない（タップしても開けないため）
  if (linked && linked.classTarget !== "両方" && linked.classTarget !== $("remTarget").value) fail(`この投稿は${linked.classTarget}組向けです。リマインダーの対象も${linked.classTarget}組にしてください。`);
  await addDoc(collection(db, "announcements"), { title, body: $("remBody").value.trim(), classTarget: $("remTarget").value, postId, publishAt, published: false, pushed: false });
  f.reset(); toast("リマインダーを予約しました");
});

/* ================= v42：期間・お知らせバー・カウントダウン・通知の案内・更新チェック ================= */
const HEX = /^#[0-9a-fA-F]{6}$/;
const pad2 = n => String(n).padStart(2, "0");
const localInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
const mdhm = ms => new Date(ms).toLocaleString("ja-JP", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });
const lum = hex => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const editButtons = (label, on, off, del, edit, extra) => h("div", { class: "row wrap" }, edit && button("編集", "secondary", edit), extra, button(label, "secondary", on), del && button("削除", "danger", del, "削除しますか？"));

/* ---- 期間（夏休み・テスト期間など） ---- */
let periodEditing = null;
function renderPeriodAdmin() {
  if (!isAdmin) return;
  $("count-period").textContent = periods.length || "";
  const today = ymd(new Date());
  const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
  if (!changed("periods", [sorted, today])) return;
  $("periodList").replaceChildren(...(sorted.length ? sorted.map(p => h("div", { class: "item" },
    h("strong", { textContent: p.name }),
    h("span", { class: "muted", textContent: `${p.start.replace(/-/g, "/")} 〜 ${p.end.replace(/-/g, "/")}・${p.end < today ? "終了" : p.start > today ? "これから" : "いま"}` }),
    h("div", { class: "row wrap" }, button("編集", "secondary", () => { startPeriodEdit(p); }), button("削除", "danger", () => deleteDoc(doc(db, "periods", p.id)), `「${p.name}」を削除しますか？`)))) : none("期間はありません")));
}
function startPeriodEdit(p) {
  periodEditing = p || null;
  $("perName").value = p?.name || ""; $("perStart").value = p?.start || ""; $("perEnd").value = p?.end || ""; $("perColor").value = HEX.test(p?.color || "") ? p.color : "#0a84ff";
  $("perSubmit").textContent = p ? "保存" : "追加"; $("perCancel").hidden = !p; $("periodHeading").textContent = p ? "期間を編集" : "期間";
  if (p) $("perName").focus();
}
$("perCancel").onclick = () => startPeriodEdit(null);
adminForm("periodForm", async f => {
  const name = $("perName").value.trim(), start = $("perStart").value, end = $("perEnd").value;
  if (!name || !start || !end) fail("名前と、開始日・終了日を入力してください。");
  if (end < start) fail("終了日は開始日以降にしてください。");
  const data = { name, start, end, color: $("perColor").value };
  if (periodEditing) await updateDoc(doc(db, "periods", periodEditing.id), data);
  else await addDoc(collection(db, "periods"), { ...data, createdAt: serverTimestamp() });
  toast(periodEditing ? "期間を保存しました" : "期間を追加しました"); startPeriodEdit(null);
});

/* ---- お知らせバー ---- */
const BAR_FS = { s: ".8rem", m: ".92rem", l: "1.1rem" };
const barActive = (b, now = Date.now()) => b.enabled !== false && (!b.startAt || now >= b.startAt) && (!b.endAt || now < b.endAt);
function barEl(b) {
  const text = h("span", { class: "abar-text", textContent: b.text });
  const el = h("div", { class: "abar", role: "status" }, h("div", { class: "abar-track" }, text));
  if (HEX.test(b.bg)) el.style.setProperty("--bg", b.bg);
  if (HEX.test(b.fg)) el.style.setProperty("--fg", b.fg);
  el.style.setProperty("--fs", BAR_FS[b.size] || BAR_FS.m);
  el.dataset.speed = String(Math.min(10, Math.max(1, +b.speed || 5)));
  return el;
}
// 収まるときはそのまま、収まらないときだけ横に流す（同じ文字を2つ並べて、つなぎ目なく回す）
function fitBar(el) {
  const track = el.querySelector(".abar-track"), text = track.firstElementChild;
  track.classList.remove("run"); el.classList.remove("wrap"); [...track.children].slice(1).forEach(c => c.remove());
  if (!el.clientWidth) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.classList.add("wrap"); return; }
  const style = getComputedStyle(el), inner = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  if (text.scrollWidth - 40 <= inner) return;
  const copy = text.cloneNode(true); copy.setAttribute("aria-hidden", "true"); track.append(copy);
  const pxPerSec = 24 + Number(el.dataset.speed) * 14;
  track.style.setProperty("--dur", (text.offsetWidth / pxPerSec).toFixed(2) + "s"); track.classList.add("run");
}
let barSig = "";
function renderBars(force) {
  if (!appKey) return;
  const now = Date.now(), active = bars.filter(b => barActive(b, now)).sort((a, b) => (a.startAt || 0) - (b.startAt || 0));
  const sig = JSON.stringify(active);
  if (!force && sig === barSig) return;
  barSig = sig;
  $("bars").replaceChildren(...active.map(barEl));
  requestAnimationFrame(() => $("bars").querySelectorAll(".abar").forEach(fitBar));
}
addEventListener("resize", () => document.querySelectorAll(".abar").forEach(fitBar));
let barEditing = null;
const barStatus = b => b.enabled === false ? "非表示" : b.endAt && Date.now() >= b.endAt ? "終了" : b.startAt && Date.now() < b.startAt ? "予約中" : "表示中";
function renderBarAdmin() {
  if (!isAdmin) return;
  $("count-bar").textContent = bars.filter(b => barActive(b)).length || "";
  const sorted = [...bars].sort((a, b) => (b.startAt || 0) - (a.startAt || 0));
  if (!changed("barList", [sorted, Math.floor(Date.now() / 30000)])) return;
  $("barList").replaceChildren(...(sorted.length ? sorted.map(b => h("div", { class: "item" },
    h("strong", { textContent: b.text.slice(0, 60) }),
    h("span", { class: "muted", textContent: `${barStatus(b)}・${b.startAt ? mdhm(b.startAt) : "すぐ"} 〜 ${b.endAt ? mdhm(b.endAt) : "ずっと"}` }),
    h("div", { class: "row wrap" }, button("編集", "secondary", () => startBarEdit(b)),
      button(b.enabled === false ? "表示する" : "非表示にする", "secondary", () => updateDoc(doc(db, "bars", b.id), { enabled: b.enabled === false })),
      button("削除", "danger", () => deleteDoc(doc(db, "bars", b.id)), "このお知らせバーを削除しますか？")))) : none("お知らせバーはありません")));
}
function barForm() {
  const ms = id => $(id).value ? new Date($(id).value).getTime() : null;
  return { text: $("barText").value.trim(), startAt: ms("barStart"), endAt: ms("barEnd"), bg: $("barBg").value, fg: $("barFg").value, size: $("barSize").value, speed: +$("barSpeed").value, enabled: $("barOn").checked };
}
function drawBarPreview() {
  const b = barForm(), ratio = contrast(b.bg, b.fg);
  $("barPreview").replaceChildren(...(b.text ? [barEl(b)] : []));
  requestAnimationFrame(() => $("barPreview").querySelectorAll(".abar").forEach(fitBar));
  $("barWarn").textContent = ratio < 3 ? `背景と文字の色が近くて読みにくいです（コントラスト ${ratio.toFixed(1)}。3以上にしてください）` : "";
}
function startBarEdit(b) {
  barEditing = b || null;
  $("barText").value = b?.text || ""; $("barStart").value = b?.startAt ? localInput(b.startAt).slice(0, 16) : ""; $("barEnd").value = b?.endAt ? localInput(b.endAt).slice(0, 16) : "";
  $("barBg").value = HEX.test(b?.bg || "") ? b.bg : "#0a84ff"; $("barFg").value = HEX.test(b?.fg || "") ? b.fg : "#ffffff";
  $("barSize").value = b?.size || "m"; $("barSpeed").value = String(b?.speed || 5); $("barOn").checked = b ? b.enabled !== false : true;
  $("barSubmit").textContent = b ? "保存" : "追加"; $("barCancel").hidden = !b; $("barHeading").textContent = b ? "お知らせバーを編集" : "お知らせバー";
  drawBarPreview();
}
$("barCancel").onclick = () => startBarEdit(null);
$("barForm").addEventListener("input", drawBarPreview);
adminForm("barForm", async () => {
  const b = barForm();
  if (!b.text) fail("文章を入力してください。");
  if (b.startAt && b.endAt && b.endAt <= b.startAt) fail("終わる日時は、始まる日時より後にしてください。");
  if (contrast(b.bg, b.fg) < 3) fail("背景と文字の色が近くて読みにくいです。色を変えてください。");
  if (barEditing) await updateDoc(doc(db, "bars", barEditing.id), b);
  else await addDoc(collection(db, "bars"), { ...b, createdAt: serverTimestamp() });
  toast(barEditing ? "お知らせバーを保存しました" : "お知らせバーを追加しました"); startBarEdit(null);
});

/* ---- カウントダウン（秒まで） ---- */
const CD_EMOJI = ["⏳", "📝", "🎓", "🏃", "🎉", "🏫", "📚", "🌸", "☀️", "❄️", "🎌", "⭐"];
$("cdEmoji").replaceChildren(...CD_EMOJI.map(e => h("option", { value: e, textContent: e })));
const DAY = 86400000;
const dataTag = (el, k, v) => { el.dataset[k] = v; return el; };
function cdVisible(c, now = Date.now()) {
  if (c.enabled === false || !c.at) return false;
  const diff = c.at - now;
  if (diff > 0) return !c.showFrom || diff <= c.showFrom * DAY;
  if (c.after === "keep") return true;
  if (c.after === "day") return ymd(new Date(c.at)) === ymd(new Date(now));
  return false;
}
function cdCard(c) {
  const el = h("article", { class: "cd cd-" + (["fill", "soft", "line"].includes(c.style) ? c.style : "fill"), role: "timer", "aria-label": c.title });
  if (HEX.test(c.color)) el.style.setProperty("--cc", c.color);
  const units = c.unit === "d" ? ["d"] : c.unit === "dhm" ? ["d", "h", "m"] : ["d", "h", "m", "s"];
  const names = { d: "日", h: "時間", m: "分", s: "秒" };
  el.append(h("div", { class: "cd-head" }, h("span", { class: "cd-emoji", "aria-hidden": "true", textContent: c.emoji || "⏳" }),
    h("strong", { textContent: c.title }), h("small", { class: "cd-date", textContent: mdhm(c.at) })),
    h("div", { class: "cd-tiles" }, units.map(u => h("div", { class: "tile" }, dataTag(h("b", { textContent: "0" }), "u", u), h("span", { textContent: names[u] })))),
    dataTag(h("p", { class: "cd-note", hidden: true }), "note", "1"));
  el.__cd = c; updateCd(el); return el;
}
function updateCd(el) {
  const c = el.__cd, now = Date.now(), diff = c.at - now, past = diff <= 0, t = Math.abs(diff);
  const v = { d: Math.floor(t / DAY), h: Math.floor(t % DAY / 3600000), m: Math.floor(t % 3600000 / 60000), s: Math.floor(t % 60000 / 1000) };
  // 日だけ・分まで、の表示のときは、表示しない単位を切り捨てる（あと0日と出さないよう、日だけは切り上げる）
  if (c.unit === "d" && !past) v.d = Math.ceil(t / DAY);
  el.querySelectorAll("[data-u]").forEach(b => { const u = b.dataset.u, text = u === "d" ? String(v[u]) : pad2(v[u]); if (b.textContent !== text) b.textContent = text; });
  const note = el.querySelector("[data-note]");
  const msg = past ? (c.after === "keep" ? "経過" : "今日！") : "";
  if (note.textContent !== msg) { note.textContent = msg; note.hidden = !msg; }
  el.classList.toggle("past", past);
}
let cdSig = "";
function renderCountdowns(force) {
  if (!appKey) return;
  const now = Date.now(), vis = countdowns.filter(c => cdVisible(c, now)).sort((a, b) => (a.order ?? 10) - (b.order ?? 10) || a.at - b.at);
  const sig = JSON.stringify(vis);
  if (!force && sig === cdSig) return;
  cdSig = sig; $("countdowns").replaceChildren(...vis.map(cdCard));
}
let cdEditing = null;
function renderCountdownAdmin() {
  if (!isAdmin) return;
  $("count-cd").textContent = countdowns.filter(c => cdVisible(c)).length || "";
  const sorted = [...countdowns].sort((a, b) => (a.order ?? 10) - (b.order ?? 10) || a.at - b.at);
  if (!changed("cdList", [sorted, Math.floor(Date.now() / 30000)])) return;
  $("cdList").replaceChildren(...(sorted.length ? sorted.map(c => h("div", { class: "item" },
    h("strong", { textContent: `${c.emoji || "⏳"} ${c.title}` }),
    h("span", { class: "muted", textContent: `${mdhm(c.at)}・${TARGET[c.classTarget] || "全体"}・${c.enabled === false ? "非表示" : cdVisible(c) ? "表示中" : c.at < Date.now() ? "終了" : "まだ表示しない"}` }),
    h("div", { class: "row wrap" }, button("編集", "secondary", () => startCdEdit(c)),
      button(c.enabled === false ? "表示する" : "非表示にする", "secondary", () => updateDoc(doc(db, "countdowns", c.id), { enabled: c.enabled === false })),
      button("複製", "secondary", () => addDoc(collection(db, "countdowns"), { ...cdFields(c), title: (c.title + "（コピー）").slice(0, 40), made: Date.now(), createdAt: serverTimestamp() })),
      button("削除", "danger", () => deleteDoc(doc(db, "countdowns", c.id)), `「${c.title}」を削除しますか？`)))) : none("カウントダウンはありません")));
}
const cdFields = c => ({ title: c.title, at: c.at, emoji: c.emoji, color: c.color, style: c.style, unit: c.unit, showFrom: c.showFrom, after: c.after, classTarget: c.classTarget, order: c.order, enabled: c.enabled !== false });
function cdForm() {
  const at = $("cdAt").value ? new Date($("cdAt").value).getTime() : NaN;
  return { title: $("cdTitle").value.trim(), at, emoji: $("cdEmoji").value, color: $("cdColor").value, style: $("cdStyle").value, unit: $("cdUnit").value,
    showFrom: Math.max(0, Math.min(3650, Math.floor(+$("cdFrom").value || 0))), after: $("cdAfter").value, classTarget: $("cdTarget").value,
    order: Math.max(0, Math.min(999, Math.floor(+$("cdOrder").value || 0))), enabled: $("cdOn").checked };
}
function drawCdPreview() {
  const c = cdForm();
  $("cdPreview").replaceChildren(...(c.title && Number.isFinite(c.at) ? [cdCard(c)] : []));
}
function startCdEdit(c) {
  cdEditing = c || null;
  $("cdTitle").value = c?.title || ""; $("cdAt").value = c?.at ? localInput(c.at) : ""; $("cdEmoji").value = c?.emoji || "⏳"; $("cdColor").value = HEX.test(c?.color || "") ? c.color : "#0a84ff";
  $("cdStyle").value = c?.style || "fill"; $("cdUnit").value = c?.unit || "dhms"; $("cdFrom").value = String(c?.showFrom ?? 0); $("cdAfter").value = c?.after || "hide";
  $("cdTarget").value = c?.classTarget || "両方"; $("cdOrder").value = String(c?.order ?? 10); $("cdOn").checked = c ? c.enabled !== false : true;
  $("cdSubmit").textContent = c ? "保存" : "追加"; $("cdCancel").hidden = !c; $("cdHeading").textContent = c ? "カウントダウンを編集" : "カウントダウン";
  drawCdPreview();
}
$("cdCancel").onclick = () => startCdEdit(null);
$("cdForm").addEventListener("input", drawCdPreview);
adminForm("cdForm", async () => {
  const c = cdForm();
  if (!c.title) fail("タイトルを入力してください。");
  if (!Number.isFinite(c.at)) fail("日時を入力してください。");
  if (!cdEditing && c.at <= Date.now()) fail("日時は今より後にしてください。");
  if (cdEditing) await updateDoc(doc(db, "countdowns", cdEditing.id), c);
  else await addDoc(collection(db, "countdowns"), { ...c, made: Date.now(), createdAt: serverTimestamp() });
  toast(cdEditing ? "カウントダウンを保存しました" : "カウントダウンを追加しました"); startCdEdit(null);
});

// 1秒ごと：カウントダウンの数字、お知らせバーの表示・非表示の切り替わり（開いている間だけ）
setInterval(() => {
  if (document.hidden || !appKey) return;
  document.querySelectorAll(".cd").forEach(updateCd);
  renderBars(false); renderCountdowns(false);
}, 1000);

/* ---- 通知を許可する案内（ホーム画面の案内の次に出す） ---- */
// 通知がオフの人には、サイトを開いたときに、最大2回だけ案内を出す（1回の訪問で1度。「閉じる」で消える）
// 最初の全画面の案内：①通知 ②ホーム画面に追加。管理者の設定（settings/onboarding）で変えられる。端末ごとに1回
let onbCfg = {}, onbSteps = [], onbWaitUntil = 0;
const isMobileUa = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function drawOnbPush() {
  if (onbOpen || !user || view !== "app") return;
  const rev = Number(onbCfg.rev) || 1, seen = Number(store.get("onbRev")) || (store.get("onbPush") ? 1 : 0);
  if (seen >= rev) return;
  if (pushSupported() && Notification.permission === "granted") { store.set("onbRev", String(rev)); return; } // 通知がオンの人には出さない
  // 季節のあいさつがあるときは、それが先（終わるまで待つ。最長20秒）
  if (window.shiraganeSeason?.pending?.() && Date.now() < (onbWaitUntil ||= Date.now() + 20000)) { setTimeout(drawOnbPush, 20500 - (Date.now() - (onbWaitUntil - 20000))); return; }
  onbSteps = [];
  if (onbCfg.push !== false && pushSupported()) onbSteps.push("push");
  if (onbCfg.a2hs !== false && isMobileUa() && !standalone()) onbSteps.push("a2hs");
  if (!onbSteps.length) { store.set("onbRev", String(rev)); return; }
  onbOpen = pushAskShown = true; $("a2hs").hidden = true; $("pushAsk").hidden = true;
  document.documentElement.classList.add("onb-open"); $("onbPush").hidden = false; drawOnbStep();
}
function drawOnbStep() {
  const step = onbSteps[0], push = step === "push", denied = pushSupported() && Notification.permission === "denied";
  $("onbPush").dataset.step = step;
  $("onbPushTitle").textContent = push ? "通知をオンにしましょう" : "ホーム画面に追加しましょう";
  $("onbPushText").textContent = push ? "「明日が期限の宿題」「テストの日程」「新しい連絡」を、サイトを閉じていても受け取れます。" : "アプリのようにすぐ開けます。iPhoneは、通知を受け取るためにも必要です。";
  const c = push ? null : a2hsContent();
  $("onbPushSteps").hidden = push; if (!push) $("onbPushSteps").replaceChildren(...c.steps.map(t => h("li", { textContent: t })));
  $("onbPushOn").textContent = push ? (denied ? "直し方を見る" : "オンにする") : (installEvent && !c.inApp ? "ホーム画面に追加" : "わかった");
  $("onbPushLater").textContent = push ? "あとで" : "あとで追加する";
  $("onbBell").hidden = !push; $("onbPhone").hidden = push;
}
function nextOnb() {
  onbSteps.shift();
  if (onbSteps.length) { drawOnbStep(); return; }
  store.set("onbRev", String(Number(onbCfg.rev) || 1)); onbOpen = false; $("onbPush").hidden = true; document.documentElement.classList.remove("onb-open"); drawA2hs(); drawPushAsk();
  if (!store.get("tourSeen")) setTimeout(startTour, 600);
}
$("onbPushOn").onclick = e => {
  if (onbSteps[0] === "push") {
    if (Notification.permission === "denied") { $("pushFixDialog").showModal(); return; }
    run(e.currentTarget, null, async () => { await registerPush(true); nextOnb(); });
  } else { if (installEvent) $("installApp").click(); nextOnb(); }
};
$("onbPushLater").onclick = nextOnb;
window.addEventListener("season-done", () => drawPushAsk());
function drawPushAsk() {
  drawOnbPush();
  $("pushBar").hidden = true;
  const ready = !!user && view === "app" && $("a2hs").hidden && !onbOpen && pushSupported();
  const perm = ready ? Notification.permission : "";
  if (perm === "granted") pushAskOpen = false;
  if (onbOpen) return;
  if (!pushAskOpen && ready && !pushAskShown && (perm === "default" || perm === "denied") && (+store.get("pushAskN") || 0) < 2) {
    pushAskShown = pushAskOpen = true; store.set("pushAskN", String((+store.get("pushAskN") || 0) + 1));
  }
  $("pushAsk").hidden = !pushAskOpen;
  $("pushAskText").textContent = perm === "denied" ? "ブラウザで通知がブロックされています。設定で、このサイトの通知を「許可」に変えてください。" : "宿題や予定の連絡を、見逃さないようにオンにしてください。";
  $("pushAskOn").textContent = perm === "denied" ? "直し方" : "オンにする";
}
$("pushAskOn").onclick = e => { if (pushSupported() && Notification.permission === "denied") { $("pushFixDialog").showModal(); return; } run(e.currentTarget, null, async () => { await registerPush(true); drawPushAsk(); }); };
$("pushAskLater").onclick = () => { pushAskOpen = false; $("pushAsk").hidden = true; };

/* ---- 新しい版が出たことを知らせる（勝手に再読み込みはしない。書きかけを消さないため） ---- */
const APP_V = 86;
async function checkVersion() {
  try {
    const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return;
    const j = await r.json();
    $("updateBar").hidden = !(Number(j.v) > APP_V);
  } catch { /* 通信できないときは何もしない */ }
}
$("updateNow").onclick = () => location.reload();
setTimeout(checkVersion, 4000);
setInterval(checkVersion, 10 * 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });

/* ---------- v42：予約投稿・下書き・保存・書き出し・問い合わせ・使い方 ---------- */
function dueOnly() { const now = Date.now(); return allPosts.filter(p => isAdmin || !p.publishAt || p.publishAt <= now); }
setInterval(() => {
  if (!appKey || !allPosts.length) return;
  if (dueOnly().length !== posts.length) { posts = dueOnly(); renderPosts(); renderNotices(); }
}, 10000);

// ---- 下書き（管理者だけ。画像とファイルは保存しない）
const DRAFT_KEYS = ["title", "body", "category", "classTarget", "startDate", "endDate", "tagId", "priority"];
function draftData() {
  const d = { uid: user.uid, updatedAt: serverTimestamp() };
  for (const n of DRAFT_KEYS) d[n] = n === "tagId" ? (field(n).value || null) : String(field(n).value || "").slice(0, n === "body" ? 5000 : 200);
  d.pinned = field("pinned").checked; d.reactionsEnabled = field("reactionsEnabled").checked; d.commentsEnabled = field("commentsEnabled").checked;
  d.publishAt = field("publishAt").value ? new Date(field("publishAt").value).getTime() : null;
  return d;
}
async function saveDraft() {
  if (editing) return false;
  if (!field("title").value.trim() && !field("body").value.trim()) fail("タイトルか本文を入力してください。");
  const ref = draftId ? doc(db, "drafts", draftId) : doc(collection(db, "drafts"));
  await setDoc(ref, draftData()); draftId = ref.id; formStart = formState(); return true;
}
$("draftSave").onclick = e => run(e.currentTarget, "postError", async () => { await saveDraft(); toast("下書きに保存しました"); });
$("askSave").onclick = e => run(e.currentTarget, "postError", async () => { await saveDraft(); $("closeAsk").hidden = true; $("postDialog").close(); toast("下書きに保存しました"); });
$("askDiscard").onclick = () => { $("closeAsk").hidden = true; formStart = formState(); $("postDialog").close(); };
$("askKeep").onclick = () => { $("closeAsk").hidden = true; };
$("draftOpen").onclick = () => { renderDrafts(); $("draftDialog").showModal(); };
function loadDraft(d) {
  for (const n of DRAFT_KEYS) field(n).value = d[n] || (n === "tagId" ? "" : field(n).value);
  field("pinned").checked = d.pinned === true;
  field("reactionsEnabled").checked = d.reactionsEnabled !== false; field("commentsEnabled").checked = d.commentsEnabled !== false;
  field("publishAt").value = d.publishAt ? localInput(d.publishAt).slice(0, 16) : "";
  draftId = d.id; drawDueRow(); drawPreview();
}
function renderDrafts() {
  $("draftCount").textContent = drafts.length ? `（${drafts.length}）` : "";
  if (!isAdmin) return;
  $("draftList").replaceChildren(...(drafts.length ? drafts.map(d => h("div", { class: "item" },
    h("div", {}, h("b", { textContent: d.title || "（タイトルなし）" }), h("div", { class: "muted", textContent: `${d.category || ""}　${when(d.updatedAt)} に保存` })),
    h("div", { class: "row wrap" },
      button("続きを書く", "primary", async () => {
        $("draftDialog").close();
        if (!$("postDialog").open) openPost();
        loadDraft(d);
      }),
      button("削除", "danger", async () => { await deleteDoc(doc(db, "drafts", d.id)); if (draftId === d.id) draftId = null; }, "この下書きを削除しますか？"))))
    : none("下書きはありません")));
}

// ---- 保存
async function toggleLater(id) {
  const next = new Set(laterIds);
  if (next.has(id)) next.delete(id); else { if (next.size >= 100) { toast("保存は100件までです"); return; } next.add(id); }
  try { await setDoc(doc(db, "laterLists", user.uid), { ids: [...next], at: serverTimestamp() }); toast(next.has(id) ? "保存しました" : "保存を外しました"); }
  catch (e) { console.warn(e); toast("保存できませんでした"); }
}
function renderLater() {
  const items = posts.filter(p => laterIds.has(p.id));
  drawFilters();
  $("laterList").replaceChildren(...(items.length ? items.map(p => h("button", { type: "button", class: "cal-item", onclick: () => { $("laterDialog").close(); goToPost(p.id); } },
    h("b", { textContent: p.title }), h("span", { class: "muted", textContent: `${p.category}　${+p.startDate.slice(5, 7)}/${+p.startDate.slice(8)}` })))
    : none("まだありません")));
}
$("laterOpen").onclick = () => { renderLater(); $("laterDialog").showModal(); };

function drawFilters() {
  // 保存した投稿の数を、上のバーの🔖に小さく出す
  $("laterCount").textContent = laterIds.size > 99 ? "99+" : String(laterIds.size);
  $("laterCount").hidden = !laterIds.size;
}
// ---- カレンダー書き出し（.ics）
const icsEsc = t => String(t || "").replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, m => "\\" + m);
function icsFold(line) {
  const enc = new TextEncoder(); let out = "", cur = "", bytes = 0;
  for (const ch of line) { const n = enc.encode(ch).length; if (bytes + n > 73) { out += cur + "\r\n "; cur = ""; bytes = 1; } cur += ch; bytes += n; }
  return out + cur;
}
const compact = s => s.replace(/-/g, "");
const nextDay = s => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + 1); return ymd(d); };
function buildIcs(kind) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//shiragane//class-site//JA", "CALSCALE:GREGORIAN", "X-WR-CALNAME:白金の丘中 第7学年"];
  let n = 0;
  for (const p of posts) {
    if (p.publishAt && p.publishAt > Date.now()) continue;
    let s, e, title;
    if (p.category === "予定") { s = p.startDate; e = nextDay(p.endDate); title = p.title; }
    else if (p.category === "宿題" && kind !== "plan") { s = p.endDate; e = nextDay(p.endDate); title = "【宿題】" + p.title; }
    else if (p.category === "連絡事項" && kind === "all") { s = p.startDate; e = nextDay(p.endDate); title = "【連絡】" + p.title; }
    else continue;
    n++;
    lines.push("BEGIN:VEVENT", `UID:${p.id}@shiragane`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(s)}`, `DTEND;VALUE=DATE:${compact(e)}`,
      `SUMMARY:${icsEsc(title)}`, `DESCRIPTION:${icsEsc(plain(p.body).slice(0, 500))}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return { text: lines.map(icsFold).join("\r\n") + "\r\n", n };
}
$("icsExport").onclick = () => {
  const { text, n } = buildIcs($("icsKind").value);
  if (!n) { toast("書き出せる投稿がありません"); return; }
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" })), download: "shiragane-" + ymd(new Date()) + ".ics" });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`${n}件を書き出しました`);
};

// ---- 使い方・はじめての方へ
$("openHelp").onclick = () => { closeMenu(); $("helpDialog").showModal(); };
/* ---- 実際の画面を指しながら説明する使い方 ---- */
const TOUR = [
  ["#prevDay", "ここで前の日へ。右の › で次の日へ動きます。日付をタップすると、カレンダーから選べます。"],
  ["#tabs", "「予定」「宿題」「連絡事項」で、見たい種類だけに絞れます。"],
  ["#posts", "その日の投稿が、ここに並びます。タップで開き、「保存」でとっておけます。"],
  ["#searchButton", "探したいときはここ。「明日の宿題」「先月のテスト」のように、ふつうの言葉で探せます。"],
  ["#laterOpen", "「保存」した投稿は、ここにまとまります。"],
  ["#bell", "新しい投稿やリマインダーは、ここに通知として届きます。"],
  ["#menuButton", "メニューです。カレンダー、設定、使い方、お問い合わせはここから。"]
];
let tourEl = null;
function endTour() { tourEl?.remove(); tourEl = null; document.documentElement.classList.remove("onb-open"); store.set("tourSeen", "1"); }
function startTour() {
  endTour();
  const steps = TOUR.map(([sel, text]) => ({ el: document.querySelector(sel), text })).filter(x => x.el && x.el.getClientRects().length);
  if (!steps.length) return;
  let i = 0;
  const spot = h("div", { class: "tour-spot" }), card = h("div", { class: "tour-card", role: "dialog", "aria-label": "使い方の案内" });
  tourEl = h("div", { class: "tour" }, spot, card); document.body.append(tourEl);
  const show = () => {
    const { el, text } = steps[i];
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(spot.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
    const below = r.top + r.height / 2 < innerHeight / 2;
    card.replaceChildren(h("p", {}, h("span", { class: "tour-arrow", textContent: below ? "↑" : "↓" }), text),
      h("div", { class: "row between" }, h("span", { class: "muted", textContent: `${i + 1} / ${steps.length}` }),
        h("span", { class: "row" }, h("button", { type: "button", class: "link", textContent: "やめる", onclick: endTour }),
          h("button", { type: "button", class: "btn primary small", textContent: i === steps.length - 1 ? "おわり" : "次へ", onclick: () => { if (++i >= steps.length) endTour(); else show(); } }))));
    const w = Math.min(340, innerWidth - 24);
    Object.assign(card.style, { width: w + "px", left: Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + "px", top: below ? Math.min(innerHeight - 150, r.bottom + 16) + "px" : "auto", bottom: below ? "auto" : Math.max(12, innerHeight - r.top + 16) + "px" });
  };
  show(); addEventListener("resize", endTour, { once: true });
}
$("openTour")?.addEventListener("click", () => { $("helpDialog").close(); startTour(); });

$("welcomeOpen").onclick = () => { $("helpDialog").showModal(); };
const welcomeKey = () => "welcome:" + (user?.uid || "");
$("welcomeClose").onclick = () => { store.set(welcomeKey(), "1"); drawWelcome(); };
function drawWelcome() {
  $("welcome").hidden = !(user && view === "app" && !isAdmin && joinedAt() > 1 && store.get(welcomeKey()) !== "1");
}

// ---- 問い合わせ
$("openContact").onclick = () => { closeMenu(); $("contactError").textContent = ""; $("contactDialog").showModal(); };
$("contactForm").addEventListener("submit", e => {
  e.preventDefault();
  run(e.submitter || $("contactForm").querySelector("button.primary"), "contactError", async () => {
    const msg = $("contactMsg").value.trim();
    if (!msg) fail("内容を入力してください。");
    const last = +store.get("contactAt") || 0;
    if (Date.now() - last < 60000) fail("続けて送れません。1分ほど待ってください。");
    const n = (+store.get("contactN") || 0) + 1;
    const info = $("contactInfo").checked ? `${navigator.userAgent.slice(0, 150)} / v${APP_V}` : "";
    await setDoc(doc(db, "contacts", `${user.uid}_${n % 20}`), { uid: user.uid, name: me.name.slice(0, 30), kind: $("contactKind").value, msg: msg.slice(0, 500), info: info.slice(0, 200), at: serverTimestamp(), pushed: false, resolved: false });
    store.set("contactN", String(n)); store.set("contactAt", String(Date.now()));
    $("contactMsg").value = ""; $("contactDialog").close(); toast("送信しました。ありがとうございます");
  });
});
const KIND = { bug: "不具合", question: "質問", idea: "要望", other: "その他" };
function renderContacts() {
  if (!isAdmin) return;
  const open = contacts.filter(c => !c.resolved).length;
  $("count-contact").textContent = open || "";
  if (!changed("contacts", contacts)) return;
  $("contactList").replaceChildren(...(contacts.length ? contacts.map(c => h("div", { class: "item" + (c.resolved ? " done" : "") },
    h("div", {}, h("b", { textContent: `【${KIND[c.kind] || "その他"}】${c.name || ""}` }), h("div", { class: "muted", textContent: when(c.at) + (c.resolved ? "　対応済み" : "") }),
      h("p", { textContent: c.msg }), c.info ? h("div", { class: "muted small", textContent: c.info }) : ""),
    h("div", { class: "row wrap" },
      button(c.resolved ? "未対応に戻す" : "対応済みにする", "secondary", () => updateDoc(doc(db, "contacts", c.id), { resolved: !c.resolved })),
      ...(isOwner ? [button("削除", "danger", () => deleteDoc(doc(db, "contacts", c.id)), "この問い合わせを削除しますか？")] : []))))
    : none("問い合わせはありません")));
}
