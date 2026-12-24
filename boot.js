// 本体（app.js）が動かないときでも、状況を伝えるための小さな仕組み
(() => {
  // 表示モード（自動／ライト／ダーク）は、画面が出る前に決める（ちらつき防止）
  try {
    const m = localStorage.getItem("mode");
    const dark = m === "dark" || (m !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.mode = dark ? "dark" : "light";
  } catch { /* 既定のライトで表示 */ }

  // iPhone・iPad（iPadOSは「Mac」を名乗るので、タッチの数でも見分ける）：Liquid Glass 風の見た目にする
  try {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) document.documentElement.classList.add("lg");
  } catch { /* 判定できなければ、ふつうの見た目 */ }

  // ほかのサイトの枠の中では表示しない（クリックを横取りされないように）
  if (window.top !== window.self) { document.documentElement.hidden = true; return; }
  const $ = id => document.getElementById(id);
  const fail = message => {
    if (message) $("bootMessage").textContent = message;
    $("bootError").hidden = false;
  };
  $("bootRetry").addEventListener("click", () => location.reload());
  if (!window.HTMLDialogElement) fail("このブラウザは古いため使えません。ブラウザかOSを更新してください。");
  // 本体の読み込み自体に失敗した場合
  window.addEventListener("error", e => { if (e.target && e.target.tagName === "SCRIPT") fail(); }, true);
  // 「読み込み中」が長く続いたら、やり直しボタンを出す
  let waited = 0;
  setInterval(() => {
    const loading = !$("gate").hidden && !document.querySelector('[data-view="loading"]').hidden;
    waited = loading ? waited + 1 : 0;
    if (waited >= 12) fail();
  }, 1000);
  const online = () => { $("offline").hidden = navigator.onLine !== false; };
  addEventListener("online", online); addEventListener("offline", online); online();
})();
