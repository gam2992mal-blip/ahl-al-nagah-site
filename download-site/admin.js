import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

const PROJECT_ID = "gen-lang-client-0023277448";
const DATABASE_ID = "ai-studio-android-f29b0204-1a27-48c1-b08d-e9dd2fbb1518";
const ADMIN_EMAIL = "gam2992mal@gmail.com";
const DRIVE_ID_PATTERN = /^[A-Za-z0-9_-]{10,}$/;

// Public Firebase client configuration from app/google-services.json (secured by Auth + Firestore Rules).
const firebaseConfig = {
  apiKey: "AIzaSyAIQLXEW3Nx-7jAvFbF2rewzSp2owgODa0",
  authDomain: `${PROJECT_ID}.firebaseapp.com`,
  projectId: PROJECT_ID,
  appId: "1:860387964883:android:9b6c96728b039295d8a126",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, DATABASE_ID);
const releaseRef = doc(db, "app_releases", "current");

const el = (id) => document.getElementById(id);

let currentScreenshots = [];
let currentDownloadCount = 0;

function isSafeHttpsUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function normalizeExternalApkUrl(raw) {
  if (!isSafeHttpsUrl(raw)) return "";
  const parsed = new URL(raw.trim());
  const host = parsed.hostname.toLowerCase();

  if (host === "drive.google.com") {
    if (parsed.pathname.includes("/folders/")) return "";
    const fileMatch = parsed.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
    const id = (fileMatch ? fileMatch[1] : "") || parsed.searchParams.get("id") || "";
    if (!DRIVE_ID_PATTERN.test(id)) return "";
    return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  }

  if (host === "drive.usercontent.google.com") {
    const id = parsed.searchParams.get("id") || "";
    if (!DRIVE_ID_PATTERN.test(id)) return "";
    return parsed.toString();
  }

  return parsed.toString();
}

function showMsg(id, text) {
  const node = el(id);
  if (!node) return;
  node.textContent = text;
  node.classList.remove("hidden");
}

function hideMsg(id) {
  const node = el(id);
  if (node) node.classList.add("hidden");
}

function updateUrlPreview() {
  const raw = el("input-apk-url").value.trim();
  const preview = el("normalized-url-preview");
  const testBtn = el("test-apk-link");

  if (!raw) {
    preview.textContent = "اتركه فارغًا أو أدخل رابط ملف Google Drive عام يبدأ بـ https://.";
    testBtn.classList.add("hidden");
    testBtn.removeAttribute("href");
    return;
  }

  const normalized = normalizeExternalApkUrl(raw);
  if (!normalized) {
    preview.textContent = "⚠️ الرابط غير صالح (يجب أن يبدأ بـ https:// وأن يكون رابط ملف Google Drive وليس مجلدًا).";
    testBtn.classList.add("hidden");
    testBtn.removeAttribute("href");
    return;
  }

  preview.textContent = `الرابط المباشر المعتمد: ${normalized}`;
  testBtn.href = normalized;
  testBtn.classList.remove("hidden");
}

function renderScreenshots() {
  const list = el("admin-screenshots-list");
  list.textContent = "";

  if (!currentScreenshots.length) {
    const empty = document.createElement("p");
    empty.className = "muted-small";
    empty.textContent = "لا توجد صور مضافة حاليًا. يمكنك إضافة روابط HTTPS لصور واجهات التطبيق.";
    list.appendChild(empty);
    return;
  }

  currentScreenshots.forEach((url, index) => {
    const item = document.createElement("div");
    item.className = "admin-screen-item";

    const img = document.createElement("img");
    img.src = url;
    img.alt = `صورة رقم ${index + 1}`;
    img.loading = "lazy";

    const urlSpan = document.createElement("span");
    urlSpan.className = "screen-url";
    urlSpan.textContent = url;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "danger-btn";
    removeBtn.textContent = "حذف";
    removeBtn.onclick = () => {
      currentScreenshots = currentScreenshots.filter((_, i) => i !== index);
      renderScreenshots();
    };

    item.appendChild(img);
    item.appendChild(urlSpan);
    item.appendChild(removeBtn);
    list.appendChild(item);
  });
}

function updateStats(enabled, versionName, count) {
  el("stat-downloads").textContent = String(count);
  el("stat-status").textContent = enabled ? "مفعّل" : "متوقف مؤقتًا";
  el("stat-version").textContent = versionName || "1.0";
}

async function loadConfigDefaults() {
  try {
    const res = await fetch("config.json", { cache: "no-store" });
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

async function loadReleaseData() {
  hideMsg("save-error");
  hideMsg("save-success");

  const defaults = await loadConfigDefaults();
  let data = {
    versionName: defaults.versionName || "1.0",
    versionCode: Number(defaults.versionCode) || 1,
    fileSizeLabel: defaults.fileSizeLabel || "",
    releaseDateLabel: defaults.releaseDateLabel || "",
    appDescription: defaults.appDescription || "",
    releaseNotes: defaults.releaseNotes || "",
    apkUrl: defaults.apkUrl || "",
    downloadsEnabled: Boolean(defaults.downloadsEnabled),
    downloadCount: 0,
    screenshots: [],
  };

  try {
    const snap = await getDoc(releaseRef);
    if (snap.exists()) {
      const fsData = snap.data();
      currentDownloadCount = Number.isInteger(fsData.downloadCount) && fsData.downloadCount >= 0
        ? fsData.downloadCount
        : 0;
      data = {
        ...data,
        versionName: fsData.versionName || data.versionName,
        versionCode: Number.isInteger(fsData.versionCode) && fsData.versionCode >= 1 ? fsData.versionCode : data.versionCode,
        fileSizeLabel: fsData.fileSizeLabel || data.fileSizeLabel,
        releaseDateLabel: fsData.releaseDateLabel || data.releaseDateLabel,
        appDescription: fsData.appDescription || data.appDescription,
        releaseNotes: fsData.releaseNotes || data.releaseNotes,
        apkUrl: fsData.apkUrl || data.apkUrl,
        downloadsEnabled: typeof fsData.downloadsEnabled === "boolean" ? fsData.downloadsEnabled : data.downloadsEnabled,
        downloadCount: currentDownloadCount,
        screenshots: Array.isArray(fsData.screenshots)
          ? fsData.screenshots.filter((u) => isSafeHttpsUrl(u))
          : [],
      };
    }
  } catch (err) {
    showMsg("save-error", `تعذّر تحميل البيانات الحالية من قاعدة البيانات: ${err.message || err}`);
  }

  el("input-enabled").checked = Boolean(data.downloadsEnabled);
  el("input-apk-url").value = data.apkUrl;
  el("input-version-name").value = data.versionName;
  el("input-version-code").value = String(data.versionCode);
  el("input-file-size").value = data.fileSizeLabel;
  el("input-release-date").value = data.releaseDateLabel;
  el("input-app-desc").value = data.appDescription;
  el("input-release-notes").value = data.releaseNotes;

  currentScreenshots = data.screenshots.slice(0, 12);
  currentDownloadCount = data.downloadCount;

  updateStats(data.downloadsEnabled, data.versionName, currentDownloadCount);
  updateUrlPreview();
  renderScreenshots();
}

el("input-apk-url").addEventListener("input", updateUrlPreview);

el("add-screenshot-btn").addEventListener("click", () => {
  hideMsg("save-error");
  const url = el("input-new-screenshot").value.trim();
  if (!isSafeHttpsUrl(url)) {
    showMsg("save-error", "يرجى إدخال رابط صورة صالح يبدأ بـ https://.");
    return;
  }
  if (currentScreenshots.length >= 12) {
    showMsg("save-error", "الحد الأقصى للصور هو 12 صورة.");
    return;
  }
  currentScreenshots.push(url);
  el("input-new-screenshot").value = "";
  renderScreenshots();
});

el("release-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  hideMsg("save-success");
  hideMsg("save-error");

  const rawUrl = el("input-apk-url").value.trim();
  const normalizedUrl = rawUrl ? normalizeExternalApkUrl(rawUrl) : "";
  const enabled = el("input-enabled").checked;

  if (rawUrl && !normalizedUrl) {
    showMsg("save-error", "رابط APK غير صالح. تأكد أنه رابط ملف عام على Google Drive يبدأ بـ https:// وليس رابط مجلد.");
    return;
  }
  if (enabled && !normalizedUrl) {
    showMsg("save-error", "لا يمكن تفعيل التحميل بدون رابط APK صالح.");
    return;
  }

  const versionName = el("input-version-name").value.trim();
  const versionCode = Number.parseInt(el("input-version-code").value, 10);
  if (!versionName || !Number.isInteger(versionCode) || versionCode < 1) {
    showMsg("save-error", "يرجى إدخال رقم إصدار صالح وكود بناء أكبر من أو يساوي 1.");
    return;
  }

  const payload = {
    versionName: versionName.slice(0, 40),
    versionCode,
    fileSizeLabel: el("input-file-size").value.trim().slice(0, 40),
    releaseDateLabel: el("input-release-date").value.trim().slice(0, 40),
    appDescription: el("input-app-desc").value.trim().slice(0, 3000),
    releaseNotes: el("input-release-notes").value.trim().slice(0, 3000),
    apkUrl: normalizedUrl,
    downloadsEnabled: enabled,
    downloadCount: currentDownloadCount,
    screenshots: currentScreenshots.slice(0, 12),
    updatedAt: serverTimestamp(),
  };

  const saveBtn = el("save-release-btn");
  saveBtn.disabled = true;
  try {
    await setDoc(releaseRef, payload);
    el("input-apk-url").value = normalizedUrl;
    updateUrlPreview();
    updateStats(enabled, payload.versionName, currentDownloadCount);
    showMsg("save-success", "تم حفظ التعديلات ونشرها بنجاح على الموقع والتطبيق.");
  } catch (err) {
    showMsg("save-error", `تعذّر حفظ التعديلات: ${err.message || err}`);
  } finally {
    saveBtn.disabled = false;
  }
});

el("google-signin-btn").addEventListener("click", async () => {
  hideMsg("auth-error");
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(auth, provider);
  } catch (err) {
    showMsg("auth-error", `فشل تسجيل الدخول: ${err.message || err}`);
  }
});

el("sign-out-btn").addEventListener("click", async () => {
  await signOut(auth);
});

onAuthStateChanged(auth, async (user) => {
  const authSection = el("auth-section");
  const adminPanel = el("admin-panel");
  const signOutBtn = el("sign-out-btn");

  if (!user) {
    authSection.classList.remove("hidden");
    adminPanel.classList.add("hidden");
    signOutBtn.classList.add("hidden");
    hideMsg("auth-error");
    return;
  }

  signOutBtn.classList.remove("hidden");

  if (!user.email || user.email.toLowerCase() !== ADMIN_EMAIL || !user.emailVerified) {
    authSection.classList.remove("hidden");
    adminPanel.classList.add("hidden");
    showMsg("auth-error", "هذا الحساب غير مصرح له بإدارة الموقع. يرجى الدخول بحساب الإدارة الرسمي.");
    return;
  }

  hideMsg("auth-error");
  authSection.classList.add("hidden");
  adminPanel.classList.remove("hidden");
  await loadReleaseData();
});
