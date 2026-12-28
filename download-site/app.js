"use strict";

const PROJECT_ID = "gen-lang-client-0023277448";
const DATABASE_ID = "ai-studio-android-f29b0204-1a27-48c1-b08d-e9dd2fbb1518";
const RELEASE_DOC_URL =
  `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/app_releases/current`;
const SITE_CONFIG_URL = "config.json";
const DRIVE_ID_PATTERN = /^[A-Za-z0-9_-]{10,}$/;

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

/**
 * Validates an external HTTPS APK link and converts standard public Google Drive
 * share/view links into direct download URLs. Rejects folder links and invalid IDs.
 */
function normalizeExternalApkUrl(raw) {
  if (!isSafeHttpsUrl(raw)) return "";
  const parsed = new URL(raw.trim());
  const host = parsed.hostname.toLowerCase();

  if (host === "drive.google.com") {
    if (parsed.pathname.includes("/folders/")) return "";

    const fileMatch = parsed.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
    const idFromPath = fileMatch ? fileMatch[1] : "";
    const idFromQuery = parsed.searchParams.get("id") || "";
    const fileId = idFromPath || idFromQuery;

    if (!DRIVE_ID_PATTERN.test(fileId)) return "";
    return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  }

  if (host === "drive.usercontent.google.com") {
    const fileId = parsed.searchParams.get("id") || "";
    if (!DRIVE_ID_PATTERN.test(fileId)) return "";
    return parsed.toString();
  }

  return parsed.toString();
}

function readStringField(fields, key, fallback = "") {
  return fields && fields[key] && typeof fields[key].stringValue === "string"
    ? fields[key].stringValue
    : fallback;
}

function readIntField(fields, key, fallback = 0) {
  const raw = fields && fields[key] ? fields[key].integerValue : undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function readBoolField(fields, key, fallback = false) {
  return fields && fields[key] && typeof fields[key].booleanValue === "boolean"
    ? fields[key].booleanValue
    : fallback;
}

function readTimestampMs(fields, key) {
  const raw = fields && fields[key] && fields[key].timestampValue;
  if (typeof raw !== "string") return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function readStringArrayField(fields, key) {
  const values = fields && fields[key] && fields[key].arrayValue && fields[key].arrayValue.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => (v && typeof v.stringValue === "string" ? v.stringValue : ""))
    .filter((u) => isSafeHttpsUrl(u));
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function hideLoading() {
  const loading = document.getElementById("download-loading");
  if (loading) loading.classList.add("hidden");
}

function enableDownloadButton(url, fileName, currentCount, trackInFirestore) {
  hideLoading();
  const btn = document.getElementById("download-btn");
  const unavailable = document.getElementById("download-unavailable");
  if (unavailable) unavailable.classList.add("hidden");
  if (!btn || !url) return;

  btn.href = url;
  btn.target = "_blank";
  btn.rel = "noopener noreferrer";
  try {
    const isSameOrigin = new URL(url).origin === window.location.origin;
    if (isSameOrigin && fileName) {
      btn.setAttribute("download", fileName.trim());
    } else {
      btn.removeAttribute("download");
    }
  } catch {
    btn.removeAttribute("download");
  }
  btn.classList.remove("hidden");

  if (trackInFirestore) {
    let countState = currentCount;
    btn.onclick = () => {
      const expectedNext = countState + 1;
      setText("meta-downloads", String(expectedNext));
      incrementDownloadCount(countState);
      countState = expectedNext;
    };
  } else {
    btn.onclick = null;
  }
}

function showUnavailable(reason) {
  hideLoading();
  const btn = document.getElementById("download-btn");
  const box = document.getElementById("download-unavailable");
  if (btn) {
    btn.classList.add("hidden");
    btn.removeAttribute("href");
  }
  if (reason) setText("unavailable-reason", reason);
  if (box) box.classList.remove("hidden");
}

function renderScreenshots(urls) {
  const gallery = document.getElementById("screenshots-gallery");
  const fallback = document.getElementById("screenshots-fallback");
  if (!gallery || !fallback) return;

  gallery.textContent = "";
  if (!urls.length) {
    fallback.classList.remove("hidden");
    return;
  }

  fallback.classList.add("hidden");
  urls.forEach((url, index) => {
    const img = document.createElement("img");
    img.src = url;
    img.alt = `لقطة شاشة رقم ${index + 1} من تطبيق أهل النجاح`;
    img.loading = "lazy";
    gallery.appendChild(img);
  });
}

async function incrementDownloadCount(currentCount) {
  const nextCount = String(currentCount + 1);
  const patchUrl = `${RELEASE_DOC_URL}?updateMask.fieldPaths=downloadCount`;
  try {
    const res = await fetch(patchUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          downloadCount: { integerValue: nextCount },
        },
      }),
      keepalive: true,
    });
    if (res.ok) {
      setText("meta-downloads", nextCount);
    }
  } catch {
    // Do not block the user's download if counter telemetry fails offline.
  }
}

async function loadSiteConfig() {
  try {
    const res = await fetch(SITE_CONFIG_URL, { cache: "no-store" });
    if (!res.ok) return {};
    const data = await res.json();
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function applyMetadata(state) {
  if (state.siteName) {
    setText("brand-name", state.siteName);
    setText("hero-title", state.siteName);
    setText("details-name", state.siteName);
  }
  if (state.tagline) setText("hero-tagline", state.tagline);
  if (state.appDescription) setText("app-description", state.appDescription);
  if (state.releaseNotes) setText("release-notes-text", state.releaseNotes);
  if (state.apkFileName) setText("details-filename", state.apkFileName);
  if (state.downloadSource) setText("details-source", state.downloadSource);

  const ver = state.versionName || "1.0";
  const code = state.versionCode || 1;
  const size = state.fileSizeLabel || "—";
  const date = state.releaseDateLabel || "—";

  setText("meta-version", ver);
  setText("details-version", `${ver} (كود البناء ${code})`);
  setText("meta-size", size);
  setText("details-size", size);
  setText("meta-date", date);
  setText("details-date", date);
  setText("details-android", `هواتف أندرويد (${state.minAndroidLabel || "Android 7.0+"}) فأحدث`);
  setText("meta-downloads", String(state.downloadCount || 0));
}

async function initDownloadSite() {
  const cfg = await loadSiteConfig();
  const configUpdatedMs = typeof cfg.configUpdatedAt === "string" ? (Date.parse(cfg.configUpdatedAt) || 0) : 0;

  const state = {
    siteName: typeof cfg.siteName === "string" ? cfg.siteName.trim() : "أهل النجاح",
    tagline: typeof cfg.tagline === "string" ? cfg.tagline.trim() : "كل ما تحتاجه في مكان واحد",
    downloadSource: typeof cfg.downloadSource === "string" && cfg.downloadSource.trim() ? cfg.downloadSource.trim() : "Google Drive",
    apkUrl: typeof cfg.apkUrl === "string" ? cfg.apkUrl.trim() : "",
    apkFileName: typeof cfg.apkFileName === "string" && cfg.apkFileName.trim() ? cfg.apkFileName.trim() : "ahl-elnagah.apk",
    downloadsEnabled: cfg.downloadsEnabled === true,
    versionName: typeof cfg.versionName === "string" && cfg.versionName.trim() ? cfg.versionName.trim() : "1.0",
    versionCode: Number.isInteger(cfg.versionCode) && cfg.versionCode > 0 ? cfg.versionCode : 1,
    minAndroidLabel: typeof cfg.minAndroidLabel === "string" && cfg.minAndroidLabel.trim() ? cfg.minAndroidLabel.trim() : "Android 7.0+",
    fileSizeLabel: typeof cfg.fileSizeLabel === "string" ? cfg.fileSizeLabel.trim() : "",
    releaseDateLabel: typeof cfg.releaseDateLabel === "string" ? cfg.releaseDateLabel.trim() : "",
    appDescription: typeof cfg.appDescription === "string" ? cfg.appDescription.trim() : "",
    releaseNotes: typeof cfg.releaseNotes === "string" ? cfg.releaseNotes.trim() : "",
    downloadCount: 0,
    screenshots: [],
    hasFirestoreDoc: false,
  };

  applyMetadata(state);

  if (cfg.useFirestoreOverrides !== false) {
    try {
      const res = await fetch(RELEASE_DOC_URL, { cache: "no-store" });
      if (res.ok) {
        const doc = await res.json();
        const fields = doc.fields || {};
        state.hasFirestoreDoc = true;

        // Always keep live download count from Firestore.
        state.downloadCount = readIntField(fields, "downloadCount", 0);

        const fsScreens = readStringArrayField(fields, "screenshots");
        if (fsScreens.length) state.screenshots = fsScreens;

        // Only override config.json release/URL settings if Firestore was updated more recently.
        const fsUpdatedMs = readTimestampMs(fields, "updatedAt");
        const firestoreIsNewer = !state.apkUrl || fsUpdatedMs > configUpdatedMs;

        if (firestoreIsNewer) {
          const fsVersion = readStringField(fields, "versionName", "");
          const fsCode = readIntField(fields, "versionCode", state.versionCode);
          const fsSize = readStringField(fields, "fileSizeLabel", "");
          const fsDate = readStringField(fields, "releaseDateLabel", "");
          const fsNotes = readStringField(fields, "releaseNotes", "");
          const fsDesc = readStringField(fields, "appDescription", "");
          const fsUrl = readStringField(fields, "apkUrl", "").trim();
          const fsEnabled = readBoolField(fields, "downloadsEnabled", state.downloadsEnabled);

          if (fsVersion.trim()) state.versionName = fsVersion.trim();
          if (fsCode > 0) state.versionCode = fsCode;
          if (fsSize.trim()) state.fileSizeLabel = fsSize.trim();
          if (fsDate.trim()) state.releaseDateLabel = fsDate.trim();
          if (fsNotes.trim()) state.releaseNotes = fsNotes.trim();
          if (fsDesc.trim()) state.appDescription = fsDesc.trim();

          if (fsUrl) {
            state.apkUrl = fsUrl;
            state.downloadsEnabled = fsEnabled;
          } else {
            state.downloadsEnabled = fsEnabled && Boolean(state.apkUrl);
          }
        }

        applyMetadata(state);
        renderScreenshots(state.screenshots);
      }
    } catch {
      // Offline or Firestore unreachable — fall back cleanly to config.json only.
    }
  }

  const normalizedUrl = normalizeExternalApkUrl(state.apkUrl);
  const hasRawUrl = Boolean(state.apkUrl);

  if (state.downloadsEnabled && normalizedUrl) {
    enableDownloadButton(normalizedUrl, state.apkFileName, state.downloadCount, state.hasFirestoreDoc);
  } else if (!state.downloadsEnabled && normalizedUrl) {
    showUnavailable("تم إيقاف التحميل مؤقتًا من الإدارة لتحديث الملف أو الصيانة. يرجى المحاولة لاحقًا.");
  } else if (hasRawUrl && !normalizedUrl) {
    showUnavailable("رابط APK المدخل غير صالح للتحميل المباشر (تأكد أنه رابط ملف عام على Google Drive وليس رابط مجلد، ويبدأ بـ https://).");
  } else {
    showUnavailable("لم يتم إضافة رابط ملف APK على Google Drive بعد من إعدادات الموقع (config.json) أو من لوحة الإدارة.");
  }
}

document.addEventListener("DOMContentLoaded", initDownloadSite);
