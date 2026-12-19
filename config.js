export const firebaseConfig = {
  apiKey: "AIzaSyAQw-WFtdHAR1J8EBBsoZ3rz-Odf-ML7C4",
  authDomain: "school-site-46d30.firebaseapp.com",
  projectId: "school-site-46d30",
  storageBucket: "school-site-46d30.firebasestorage.app",
  messagingSenderId: "696826968148",
  appId: "1:696826968148:web:8c21b26318c21e186a95c1"
};
// firestore.rules の管理者IDと同じ値にする
export const ADMIN_UID = "7zm3I0O0VJV9GnSBEKmPXjbHKkq2";
// Firebaseコンソール → プロジェクトの設定 → Cloud Messaging → ウェブプッシュ証明書 の「鍵ペア」
export const VAPID_KEY =　"BL8w83DZLi4IdtEB2AuOd-1hnH-F72hoqqqLTUy9D3HddA-LVKGyYLSxMGYVTNjGGYBQuXzpdypSn7IV5EcTtG4";
// App Check（任意）：Firebaseコンソール → App Check → Fraud Defense（reCAPTCHA Enterprise）の「ウェブサイトキー」を入れると有効になる。空のままなら何も起きない
export const APPCHECK_SITE_KEY　=　"6LfbJ0cuAAAAAFCt3h1HVf0mbxfaqNb25AEhdUgH";
