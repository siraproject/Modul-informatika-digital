/* ==========================================================================
   Modul Digital Informatika — Aplikasi Web Statis Modular
   ========================================================================== */

(function () {
  "use strict";

  const SECTION_TONES = ["tone-ice", "tone-water", "tone-mist", "tone-linen"];
  const COMPACT_COL_NAMES = new Set([
    "pkn",
    "elmn",
    "jp",
    "no",
    "jan",
    "feb",
    "mar",
    "apr",
    "mei",
    "jun",
    "pekan",
    "efektif",
    "non-kbm",
    "total pekan",
    "interval",
    "kode rpm",
    "kode lkpd",
  ]);

  const STORAGE_PROGRESS_KEY = "modul-informatika-progress-v1";
  const STORAGE_SYNC_URL_KEY = "modul-informatika-sync-url-v1";
  const DEFAULT_SYNC_URL = "https://modul-informatika-digital-default-rtdb.asia-southeast1.firebasedatabase.app/modul-progress.json";

  const state = {
    catalog: null,
    activeGradeId: "kelas-7",
    gradeCache: {},
    data: null,
    route: { type: "home", id: null, tab: "rpm" },
    lastAdminOrigin: null,
    searchItems: [],
    selectedSearchIdx: 0,
    collapsedChapters: new Set(),
    progress: { "kelas-7": [], "kelas-8": [], "kelas-9": [], updatedAt: 0 },
    syncUrl: "",
    syncState: "local", // "local" | "connected" | "syncing" | "error"
  };

  const el = {
    sidebar: document.getElementById("sidebar"),
    sidebarBackdrop: document.getElementById("sidebarBackdrop"),
    openSidebarBtn: document.getElementById("openSidebarBtn"),
    closeSidebarBtn: document.getElementById("closeSidebarBtn"),
    gradeSwitcher: document.getElementById("gradeSwitcher"),
    sidebarNav: document.getElementById("sidebarNav"),
    sidebarFooterMeta: document.getElementById("sidebarFooterMeta"),
    topbarBreadcrumb: document.getElementById("topbarBreadcrumb"),
    contentArea: document.getElementById("contentArea"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    sidebarSearchBtn: document.getElementById("sidebarSearchBtn"),
    topbarSearchBtn: document.getElementById("topbarSearchBtn"),
    searchModal: document.getElementById("searchModal"),
    searchModalBackdrop: document.getElementById("searchModalBackdrop"),
    searchInput: document.getElementById("searchInput"),
    searchResults: document.getElementById("searchResults"),
    closeSearchBtn: document.getElementById("closeSearchBtn"),
    scrollTopBtn: document.getElementById("scrollTopBtn"),
    syncBtn: document.getElementById("syncBtn"),
    syncDot: document.getElementById("syncDot"),
    syncModal: document.getElementById("syncModal"),
    syncModalBackdrop: document.getElementById("syncModalBackdrop"),
    closeSyncBtn: document.getElementById("closeSyncBtn"),
    syncUrlInput: document.getElementById("syncUrlInput"),
    syncStatusMsg: document.getElementById("syncStatusMsg"),
    saveSyncUrlBtn: document.getElementById("saveSyncUrlBtn"),
    syncNowBtn: document.getElementById("syncNowBtn"),
    clearSyncUrlBtn: document.getElementById("clearSyncUrlBtn"),
  };

  /* ------------------------------------------------------------------------
     Bunyi Notifikasi Singkat (Web Audio API — lembut & bekerja offline)
     ------------------------------------------------------------------------ */
  let audioCtx = null;
  function getAudioContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playMenuSound() {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = [660, 880]; // E5 -> A5 chime singkat lembut
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + i * 0.045);
        gain.gain.setValueAtTime(0.001, now + i * 0.045);
        gain.gain.exponentialRampToValueAtTime(0.065, now + i * 0.045 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.045 + 0.13);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.045);
        osc.stop(now + i * 0.045 + 0.14);
      });
    } catch (e) {}
  }

  function playDoneSound(isNowDone) {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = isNowDone ? [587.33, 783.99, 1046.5] : [523.25, 440];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.05);
        gain.gain.setValueAtTime(0.001, now + i * 0.05);
        gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.05 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.05 + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.05);
        osc.stop(now + i * 0.05 + 0.15);
      });
    } catch (e) {}
  }

  /* ------------------------------------------------------------------------
     Progres Mengajar & Sinkronisasi Online (Laptop <-> HP)
     ------------------------------------------------------------------------ */
  function loadLocalProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_PROGRESS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state.progress = {
            "kelas-7": Array.isArray(parsed["kelas-7"]) ? parsed["kelas-7"] : [],
            "kelas-8": Array.isArray(parsed["kelas-8"]) ? parsed["kelas-8"] : [],
            "kelas-9": Array.isArray(parsed["kelas-9"]) ? parsed["kelas-9"] : [],
            updatedAt: Number(parsed.updatedAt) || 0,
          };
        }
      }
      const savedUrl = localStorage.getItem(STORAGE_SYNC_URL_KEY);
      if (savedUrl && savedUrl.includes("console.firebase.google.com")) {
        state.syncUrl = DEFAULT_SYNC_URL;
        localStorage.setItem(STORAGE_SYNC_URL_KEY, DEFAULT_SYNC_URL);
      } else {
        state.syncUrl = savedUrl !== null ? savedUrl.trim() : DEFAULT_SYNC_URL;
      }
      updateSyncIndicator(state.syncUrl ? "connected" : "local");
    } catch (e) {}
  }

  function saveLocalProgress() {
    try {
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(state.progress));
    } catch (e) {}
  }

  function isMeetingDone(meetingId, gradeId = state.activeGradeId) {
    const arr = state.progress[gradeId] || [];
    return arr.includes(meetingId);
  }

  function getGradeProgressStats(gradeId = state.activeGradeId) {
    const total = state.data ? state.data.meetings.length : 0;
    const validIds = new Set(state.data ? state.data.meetings.map((m) => m.id) : []);
    const doneCount = (state.progress[gradeId] || []).filter((id) => validIds.has(id)).length;
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
    return { doneCount, total, pct };
  }

  function toggleMeetingDone(meetingId) {
    const gid = state.activeGradeId;
    const list = new Set(state.progress[gid] || []);
    let isNowDone = false;
    if (list.has(meetingId)) {
      list.delete(meetingId);
      isNowDone = false;
    } else {
      list.add(meetingId);
      isNowDone = true;
    }
    state.progress[gid] = Array.from(list);
    state.progress.updatedAt = Date.now();
    saveLocalProgress();
    playDoneSound(isNowDone);
    renderSidebarNav();
    pushProgressOnline();
    return isNowDone;
  }

  function updateSyncIndicator(status) {
    state.syncState = status;
    if (!el.syncDot) return;
    el.syncDot.className = "sync-dot" + (status === "connected" ? " connected" : status === "syncing" ? " syncing" : "");
  }

  async function pullProgressOnline(showFeedback = false) {
    if (!state.syncUrl) return;
    updateSyncIndicator("syncing");
    try {
      const res = await fetch(state.syncUrl, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const remote = await res.json();
      if (remote && typeof remote === "object") {
        const remoteTs = Number(remote.updatedAt) || 0;
        if (remoteTs >= (state.progress.updatedAt || 0)) {
          state.progress = {
            "kelas-7": Array.isArray(remote["kelas-7"]) ? remote["kelas-7"] : [],
            "kelas-8": Array.isArray(remote["kelas-8"]) ? remote["kelas-8"] : [],
            "kelas-9": Array.isArray(remote["kelas-9"]) ? remote["kelas-9"] : [],
            updatedAt: remoteTs,
          };
          saveLocalProgress();
          if (state.data) {
            renderSidebarNav();
            renderCurrentView();
          }
        } else if (state.progress.updatedAt > 0) {
          await pushProgressOnline();
        }
      }
      updateSyncIndicator("connected");
      if (showFeedback && el.syncStatusMsg) {
        el.syncStatusMsg.className = "sync-status-msg ok";
        el.syncStatusMsg.textContent = "Sinkronisasi online berhasil!";
      }
    } catch (err) {
      updateSyncIndicator("error");
      if (showFeedback && el.syncStatusMsg) {
        el.syncStatusMsg.className = "sync-status-msg err";
        el.syncStatusMsg.textContent = `Gagal menyinkronkan: ${err.message}`;
      }
    }
  }

  async function pushProgressOnline() {
    if (!state.syncUrl) return;
    updateSyncIndicator("syncing");
    try {
      const res = await fetch(state.syncUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.progress),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      updateSyncIndicator("connected");
    } catch (e) {
      updateSyncIndicator("error");
    }
  }

  function openSyncModal() {
    el.syncUrlInput.value = state.syncUrl;
    el.syncStatusMsg.className = "sync-status-msg";
    el.syncStatusMsg.textContent = state.syncUrl
      ? "Status: Terhubung ke sinkronisasi online."
      : "Status: Tersimpan lokal di perangkat ini. Masukkan URL untuk sinkronisasi online.";
    el.syncModal.hidden = false;
    setTimeout(() => el.syncUrlInput.focus(), 10);
  }

  function closeSyncModal() {
    el.syncModal.hidden = true;
  }

  /* ------------------------------------------------------------------------
     Utilitas
     ------------------------------------------------------------------------ */
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function highlightMatch(text, query) {
    if (!query) return esc(text);
    const safe = esc(text);
    const q = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${q})`, "gi"), "<mark>$1</mark>");
  }

  function closeSidebar() {
    el.sidebar.classList.remove("open");
    el.sidebarBackdrop.classList.remove("open");
    document.body.style.overflow = "";
  }

  function openSidebar() {
    el.sidebar.classList.add("open");
    el.sidebarBackdrop.classList.add("open");
    document.body.style.overflow = "hidden";
    playMenuSound();
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  let toastTimer = null;
  function showToast(msg) {
    let toast = document.getElementById("appToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "appToast";
      toast.className = "toast-notice";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 2400);
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    // Fallback agar tetap bekerja di HTTP lokal / browser lama
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }

  function extractRpmContext(meeting) {
    const blocks = (meeting.rpm && meeting.rpm.blocks) || [];
    let tp = "";
    let pemahaman = "";
    let lintas = [];
    let inLintas = false;

    for (const b of blocks) {
      if (b.type === "kv") {
        const lbl = (b.label || "").toLowerCase();
        if (lbl.includes("tujuan pembelajaran")) tp = b.text;
        else if (lbl.includes("pemahaman bermakna")) pemahaman = b.text;
      } else if (b.type === "h3") {
        inLintas = (b.text || "").toLowerCase().includes("lintas disiplin");
      } else if (b.type === "h2") {
        inLintas = false;
      } else if (inLintas && b.type === "bullet_list") {
        lintas = b.items.map((it) => (it.label ? `${it.label}: ${it.text}` : it.text));
        inLintas = false;
      }
    }
    return { tp, pemahaman, lintas };
  }

  function buildAiPrompt(meeting, mode) {
    const d = state.data;
    const ctx = extractRpmContext(meeting);
    const kelasInfo = `${d ? d.label : "Kelas VII"} SMP (Fase D)`;
    const mediaInfo = meeting.moda || (d && d.identity && d.identity["Media Interaktif Utama"]) || "Papan Interaktif Digital (PID) & Lab Komputer";

    const headerLines = [
      `Saya adalah guru Informatika ${kelasInfo} yang akan mengajar Pertemuan Ke-${meeting.number}.`,
      ``,
      `Konteks Pembelajaran:`,
      `- Bab: ${meeting.bab}`,
      `- Topik: ${meeting.topic}`,
      meeting.elemen ? `- Elemen: ${meeting.elemen}` : "",
      ctx.tp ? `- Tujuan Pembelajaran: ${ctx.tp}` : "",
      ctx.pemahaman ? `- Pemahaman Bermakna: ${ctx.pemahaman}` : "",
      `- Alokasi Waktu: ${meeting.jp || "3 JP (120 menit)"}`,
      `- Media Utama: ${mediaInfo}`,
      ctx.lintas.length ? `- Keterhubungan Lintas Disiplin: ${ctx.lintas.join(" | ")}` : "",
    ].filter((l) => l !== "");

    const closing = [
      ``,
      `Ketentuan Penyajian:`,
      `- Gunakan Bahasa Indonesia yang komunikatif, terstruktur rapi, dan mudah dipahami siswa SMP.`,
      `- Gunakan contoh yang dekat dengan keseharian siswa SMP di Indonesia.`,
      `- Siap langsung digunakan saat mengajar di kelas atau ditampilkan di Papan Interaktif Digital (PID).`,
    ];

    let taskLines = [];
    if (mode === "materi") {
      taskLines = [
        ``,
        `Tolong buatkan **Materi Ajar & Analogi Sederhana** untuk topik di atas, meliputi:`,
        `1. Penjelasan konsep inti secara ringkas dan runtut untuk siswa SMP.`,
        `2. Analogi sederhana dari kehidupan sehari-hari agar siswa cepat paham.`,
        `3. 3 miskonsepsi umum yang sering dialami siswa beserta cara meluruskannya.`,
        `4. Ide visual/diagram singkat yang menarik untuk ditampilkan di layar PID.`,
      ];
    } else if (mode === "alur") {
      taskLines = [
        ``,
        `Tolong rancangkan **Alur & Aktivitas Pembelajaran Mendalam** (${meeting.jp || "3 JP / 120 menit"}) dengan prinsip Berkesadaran, Bermakna, dan Menggembirakan:`,
        `1. Pembukaan & ice breaking singkat (15 menit) yang langsung memancing rasa ingin tahu.`,
        `2. Kegiatan Inti (90 menit) dibagi jelas menjadi tahap Memahami, Mengaplikasi, dan Merefleksi — sertakan aktivitas interaktif di PID/Lab.`,
        `3. Strategi diferensiasi singkat (untuk siswa yang perlu pendampingan dan siswa yang cepat paham).`,
        `4. Penutup & refleksi bermakna (15 menit).`,
      ];
    } else if (mode === "dunia_nyata") {
      taskLines = [
        ``,
        `Tolong buatkan **Integrasi Dunia Nyata & Konteks Sehari-hari** untuk topik di atas, meliputi:`,
        `1. 3 contoh penerapan nyata yang sangat dekat dengan kehidupan siswa SMP di Indonesia (di sekolah, rumah, atau lingkungan sekitar).`,
        `2. 1 studi kasus kontekstual singkat lengkap dengan 3 pertanyaan diskusi pemicu berpikir kritis.`,
        `3. Ide proyek mini atau aksi nyata sederhana yang bisa langsung dipraktikkan siswa.`,
        `4. Keterkaitannya dengan mata pelajaran lain (lintas disiplin).`,
      ];
    } else {
      // Paket Lengkap: Materi + Alur Pembelajaran + Integrasi Dunia Nyata
      taskLines = [
        ``,
        `Tolong bantu saya menyiapkan bahan ajar lengkap untuk topik di atas dalam 3 bagian terstruktur:`,
        `1. **Ringkasan Materi & Analogi:** Penjelasan konsep inti yang mudah dipahami siswa SMP disertai analogi sederhana dan ide tampilan visual di PID.`,
        `2. **Alur Pembelajaran Mendalam (120 Menit):** Langkah praktis Pembukaan (ice breaking), Inti (Memahami, Mengaplikasi, Merefleksi), dan Penutup dengan prinsip Berkesadaran, Bermakna, dan Menggembirakan.`,
        `3. **Integrasi Dunia Nyata:** 2–3 contoh nyata keseharian siswa SMP di Indonesia + 1 studi kasus diskusi singkat yang relevan lintas disiplin.`,
      ];
    }

    return [...headerLines, ...taskLines, ...closing].join("\n");
  }

  function dropdownChevronSvg() {
    return `<svg class="dropdown-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
  }

  /* ------------------------------------------------------------------------
     Tema (Light / Dark)
     ------------------------------------------------------------------------ */
  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("modul-digital-theme", next);
    } catch (e) {}
  }

  /* ------------------------------------------------------------------------
     Inisialisasi Data & Routing Hash
     ------------------------------------------------------------------------ */
  async function init() {
    loadLocalProgress();
    bindEvents();
    registerServiceWorker();
    try {
      const res = await fetch("data/catalog.json");
      if (!res.ok) throw new Error("Gagal memuat catalog.json");
      state.catalog = await res.json();
      renderGradeSwitcher();
      await loadGrade(state.activeGradeId);
      handleHashChange();
      preloadAllGrades();
      if (state.syncUrl) {
        pullProgressOnline(false);
      }
    } catch (err) {
      el.contentArea.innerHTML = `
        <div class="empty-state">
          <h2>Gagal Memuat Data Modul</h2>
          <p>${esc(err.message)}. Pastikan membuka aplikasi melalui web server lokal atau GitHub Pages.</p>
        </div>`;
    }
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  async function loadGrade(gradeId, opts = {}) {
    const gradeMeta = state.catalog.grades.find((g) => g.id === gradeId);
    if (!gradeMeta) return;

    state.activeGradeId = gradeId;
    state.lastAdminOrigin = null;
    renderGradeSwitcher();

    if (gradeMeta.status !== "ready") {
      state.data = null;
      el.sidebarNav.innerHTML = `<div class="nav-section-label">${esc(gradeMeta.label)}</div>
        <p style="padding:0 10px;font-size:13px;color:var(--text-muted);">Belum dimuat. Modul siap ditambahkan menggunakan skrip ekstraktor.</p>`;
      if (!opts.preserveView) {
        el.topbarBreadcrumb.innerHTML = `<strong>${esc(gradeMeta.label)}</strong>`;
        el.contentArea.innerHTML = `
          <div class="empty-state">
            <div class="eyebrow">Segera Hadir · ${esc(gradeMeta.label)}</div>
            <h2>Modul ${esc(gradeMeta.label)} Siap Ditambahkan</h2>
            <p>Struktur modul digital ini sudah mendukung multi-kelas.</p>
            <button type="button" class="primary-btn" id="backToK7Btn">Kembali ke Kelas VII</button>
          </div>`;
        const btn = document.getElementById("backToK7Btn");
        if (btn) btn.addEventListener("click", () => loadGrade("kelas-7").then(() => navigate("#beranda")));
      }
      return;
    }

    if (!state.gradeCache[gradeId]) {
      if (!opts.preserveView) {
        el.contentArea.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Memuat ${esc(gradeMeta.label)}…</p></div>`;
      }
      const res = await fetch(gradeMeta.dataUrl);
      if (!res.ok) throw new Error(`Gagal memuat ${gradeMeta.dataUrl}`);
      state.gradeCache[gradeId] = await res.json();
    }

    state.data = state.gradeCache[gradeId];
    el.sidebarFooterMeta.textContent = `Fase D · ${state.data.label} · ${state.data.semester}`;
    buildSearchIndex();
    renderSidebarNav();
  }

  function navigate(hash) {
    if (window.location.hash === hash) {
      handleHashChange();
    } else {
      window.location.hash = hash;
    }
  }

  function parseHash() {
    const raw = (window.location.hash || "#beranda").replace(/^#/, "");
    if (!raw || raw === "beranda") {
      return { type: "home", id: null, tab: "rpm" };
    }
    const parts = raw.split("/");
    if (parts[0] === "admin" && parts[1]) {
      return { type: "admin", id: parts[1], tab: "rpm" };
    }
    if (parts[0] === "pertemuan" && parts[1]) {
      const tab = ["rpm", "lkpd"].includes(parts[2]) ? parts[2] : "rpm";
      return { type: "meeting", id: parts[1], tab };
    }
    return { type: "home", id: null, tab: "rpm" };
  }

  function handleHashChange() {
    if (!state.data) return;
    const prevRoute = state.route;
    state.route = parseHash();

    if (state.route.type !== "meeting") {
      state.lastAdminOrigin = null;
    } else if (prevRoute.type === "admin") {
      const originDoc = state.data.admin.find((a) => a.id === prevRoute.id);
      if (originDoc) {
        state.lastAdminOrigin = { id: originDoc.id, title: originDoc.shortTitle };
      }
    }

    renderCurrentView();
    updateSidebarActiveState();
    closeSidebar();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  /* ------------------------------------------------------------------------
     Render Sidebar & Switcher Kelas
     ------------------------------------------------------------------------ */
  function renderGradeSwitcher() {
    if (!state.catalog) return;
    el.gradeSwitcher.innerHTML = state.catalog.grades
      .map((g) => {
        const active = g.id === state.activeGradeId ? "active" : "";
        const soon = g.status !== "ready" ? "coming-soon" : "";
        const gradeCls = `grade-k${g.kelas}`;
        return `<button type="button" class="grade-tab ${gradeCls} ${active} ${soon}" data-grade="${esc(g.id)}" role="tab" aria-selected="${g.id === state.activeGradeId}">
          ${esc(g.shortLabel)}
        </button>`;
      })
      .join("");

    el.gradeSwitcher.querySelectorAll(".grade-tab").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.grade;
        if (id === state.activeGradeId) return;
        // Ganti daftar kelas di menu tanpa menutup drawer dan tanpa memaksa pindah halaman
        await loadGrade(id, { preserveView: true });
        if (state.data && state.route.type === "home") {
          renderHome();
        }
      });
    });
  }

  function renderSidebarNav() {
    const d = state.data;
    if (!d) return;

    const meetingById = new Map(d.meetings.map((m) => [m.id, m]));

    let html = `
      <a href="#beranda" class="nav-item" data-nav="home">
        <span class="nav-code">⌂</span>
        <span class="nav-item-text">Beranda &amp; Ringkasan</span>
      </a>
      <div class="nav-section-label">Perangkat Administrasi (${d.admin.length})</div>
    `;

    for (const doc of d.admin) {
      html += `
        <a href="#admin/${esc(doc.id)}" class="nav-item" data-nav="admin:${esc(doc.id)}">
          <span class="nav-code">DOC</span>
          <span class="nav-item-text">${esc(doc.shortTitle)}</span>
        </a>`;
    }

    html += `<div class="nav-section-label">${d.meetings.length} Pertemuan · RPM &amp; LKPD</div>`;

    d.chapters.forEach((ch, idx) => {
      const collapsed = state.collapsedChapters.has(idx) ? "collapsed" : "";
      html += `
        <div class="nav-chapter ${collapsed}" data-chapter-idx="${idx}">
          <button type="button" class="nav-chapter-toggle" aria-expanded="${!collapsed}">
            <span>${esc(ch.title)}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m6 9 6 6 6-6"/>
            </svg>
          </button>
          <div class="nav-chapter-list">
            ${ch.meetingIds
              .map((mid) => {
                const m = meetingById.get(mid);
                if (!m) return "";
                const done = isMeetingDone(m.id);
                return `
                  <a href="#pertemuan/${esc(m.id)}" class="nav-item ${done ? "is-done" : ""}" data-nav="meeting:${esc(m.id)}">
                    <span class="nav-code">${done ? "✓ " : ""}${esc(m.code)}</span>
                    <span class="nav-item-text">${esc(m.topic)}</span>
                  </a>`;
              })
              .join("")}
          </div>
        </div>`;
    });

    el.sidebarNav.innerHTML = html;

    el.sidebarNav.querySelectorAll(".nav-chapter-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const parent = btn.closest(".nav-chapter");
        const idx = Number(parent.dataset.chapterIdx);
        const isNowCollapsed = parent.classList.toggle("collapsed");
        btn.setAttribute("aria-expanded", String(!isNowCollapsed));
        if (isNowCollapsed) state.collapsedChapters.add(idx);
        else state.collapsedChapters.delete(idx);
      });
    });

    updateSidebarActiveState();
  }

  function updateSidebarActiveState() {
    const key =
      state.route.type === "home"
        ? "home"
        : state.route.type === "admin"
        ? `admin:${state.route.id}`
        : `meeting:${state.route.id}`;

    el.sidebarNav.querySelectorAll(".nav-item").forEach((item) => {
      const isActive = item.dataset.nav === key;
      item.classList.toggle("active", isActive);
      if (isActive) {
        const ch = item.closest(".nav-chapter");
        if (ch && ch.classList.contains("collapsed")) {
          ch.classList.remove("collapsed");
          state.collapsedChapters.delete(Number(ch.dataset.chapterIdx));
        }
        item.scrollIntoView({ block: "nearest" });
      }
    });
  }

  /* ------------------------------------------------------------------------
     Render Halaman
     ------------------------------------------------------------------------ */
  function renderCurrentView() {
    const { type, id, tab } = state.route;
    if (type === "admin") {
      const doc = state.data.admin.find((a) => a.id === id);
      if (doc) return renderAdminDoc(doc);
    }
    if (type === "meeting") {
      const meeting = state.data.meetings.find((m) => m.id === id);
      if (meeting) return renderMeeting(meeting, tab);
    }
    renderHome();
  }

  function renderHome() {
    const d = state.data;
    el.topbarBreadcrumb.innerHTML = `<strong>Beranda</strong> · ${esc(d.label)}`;
    document.title = `Modul Informatika — Sirajuddin Sudirman, S.Pd., M.Pd.`;

    const idEntries = Object.entries(d.identity || {});
    const meetingById = new Map(d.meetings.map((m) => [m.id, m]));
    const prog = getGradeProgressStats();
    const totalJp = d.meetings.length * 3;
    const syncLabel = state.syncUrl ? "Sinkron Online Aktif" : "Tersimpan Lokal";

    el.contentArea.innerHTML = `
      <section class="hero-editorial">
        <div class="eyebrow">Informatika Fase D · ${esc(d.label)} · ${esc(d.semester)}</div>
        <h1>Modul Informatika</h1>
        <p class="hero-author">Sirajuddin Sudirman, S.Pd., M.Pd.</p>
        <p class="hero-lead">
          Tersusun lengkap dari perangkat perencanaan (PROTA, PROMES, ATP, Agenda, APE, Peta Kendali) hingga ${d.meetings.length} Pertemuan RPM dan LKPD yang saling terhubung.
        </p>
      </section>

      <section class="stats-grid" aria-label="Ringkasan Modul">
        <div class="stat-card">
          <div class="stat-value">${totalJp} JP</div>
          <div class="stat-label">${d.meetings.length} Pekan Efektif</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${d.stats.meetingCount}</div>
          <div class="stat-label">Pertemuan RPM</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${d.stats.lkpdCount}</div>
          <div class="stat-label">Lembar Kerja (LKPD)</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${prog.pct}%</div>
          <div class="stat-label">${prog.doneCount}/${prog.total} Selesai Diajarkan</div>
        </div>
      </section>

      <section class="progress-card" aria-label="Progres Mengajar">
        <div class="progress-card-top">
          <span class="progress-title">Progres Mengajar ${esc(d.label)}</span>
          <span class="progress-meta">${prog.doneCount} / ${prog.total} Pertemuan (${prog.pct}%)</span>
        </div>
        <div class="progress-bar-track" role="progressbar" aria-valuenow="${prog.pct}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-bar-fill" style="width:${prog.pct}%"></div>
        </div>
        <div class="progress-card-foot">
          <span>${esc(syncLabel)} · Tandai selesai melalui halaman RPM atau Agenda Mengajar</span>
          <button type="button" class="progress-sync-link" id="homeSyncBtn">Atur Sinkronisasi Online</button>
        </div>
      </section>

      <details class="dropdown-card">
        <summary>
          <span class="dropdown-summary-left">
            <span>Identitas Perangkat</span>
            <span class="dropdown-pill">${esc(d.label)} · Fase D</span>
          </span>
          ${dropdownChevronSvg()}
        </summary>
        <div class="dropdown-body">
          <dl class="identity-grid">
            ${idEntries
              .map(
                ([k, v]) => `
              <div class="identity-item">
                <dt>${esc(k)}</dt>
                <dd>${esc(v)}</dd>
              </div>`
              )
              .join("")}
          </dl>
        </div>
      </details>

      <h2 class="section-heading">Perangkat Administrasi</h2>
      <div class="admin-cards-grid">
        ${d.admin
          .map(
            (doc) => `
          <a href="#admin/${esc(doc.id)}" class="admin-card">
            <span class="admin-card-title">${esc(doc.shortTitle)}</span>
            <span class="admin-card-sub">${esc(doc.title)}</span>
          </a>`
          )
          .join("")}
      </div>

      <h2 class="section-heading">Peta ${d.meetings.length} Pertemuan &amp; LKPD</h2>
      ${d.chapters
        .map(
          (ch) => `
        <div class="chapter-block">
          <div class="chapter-block-header">
            <h3 class="chapter-block-title">${esc(ch.title)}</h3>
            <span class="chapter-block-count">${ch.meetingIds.length} Pertemuan</span>
          </div>
          <div>
            ${ch.meetingIds
              .map((mid) => {
                const m = meetingById.get(mid);
                if (!m) return "";
                const done = isMeetingDone(m.id);
                return `
                <a href="#pertemuan/${esc(m.id)}" class="meeting-row ${done ? "is-done" : ""}">
                  <span class="meeting-row-code">${done ? "✓ " : ""}${esc(m.code)}</span>
                  <span class="meeting-row-body">
                    <span class="meeting-row-topic">${esc(m.topic)}</span>
                    <span class="meeting-row-meta">
                      ${m.elemen ? `<span>${esc(m.elemen)}</span>` : ""}
                      ${m.lkpdCode ? `<span>· ${esc(m.lkpdCode)}</span>` : ""}
                      ${done ? `<span>· Selesai diajarkan</span>` : ""}
                    </span>
                  </span>
                </a>`;
              })
              .join("")}
          </div>
        </div>`
        )
        .join("")}
    `;

    const homeSyncBtn = document.getElementById("homeSyncBtn");
    if (homeSyncBtn) homeSyncBtn.addEventListener("click", openSyncModal);
  }

  function renderAdminDoc(doc) {
    const d = state.data;
    el.topbarBreadcrumb.innerHTML = `Administrasi / <strong>${esc(doc.shortTitle)}</strong>`;
    document.title = `${doc.shortTitle} — Modul Informatika Sirajuddin Sudirman, S.Pd., M.Pd.`;

    el.contentArea.innerHTML = `
      <article class="document-article">
        <header class="doc-header">
          <div class="doc-badges">
            <span class="badge badge-primary">Perangkat Administrasi</span>
            <span class="badge">${esc(d.label)} · ${esc(d.semester)}</span>
          </div>
          <h1 class="doc-title">${esc(doc.title)}</h1>
          ${doc.subtitle ? `<p class="doc-subtitle">${esc(doc.subtitle)}</p>` : ""}
        </header>
        <div class="prose">
          ${renderSectionedBlocks(doc.blocks, { isAdmin: true, adminId: doc.id, adminTitle: doc.shortTitle })}
        </div>
      </article>
    `;

    el.contentArea.querySelectorAll("tr.row-clickable, .m-card.m-card-clickable").forEach((node) => {
      node.addEventListener("click", (e) => {
        if (e.target.closest("a") || e.target.closest("button")) return;
        const href = node.dataset.href;
        if (href) {
          navigate(href);
        }
      });
    });

    // Bind tombol Selesai khusus di Agenda Mengajar (langsung ubah warna satu blok)
    el.contentArea.querySelectorAll(".agenda-done-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const mid = btn.dataset.meetingId;
        if (!mid) return;
        const isNowDone = toggleMeetingDone(mid);
        // Update semua blok terkait pertemuan tersebut (desktop row + mobile card)
        el.contentArea.querySelectorAll(`.agenda-done-btn[data-meeting-id="${mid}"]`).forEach((b) => {
          b.classList.toggle("is-done", isNowDone);
          b.textContent = isNowDone ? "✓ Selesai" : "Selesai";
          const tr = b.closest("tr");
          if (tr) tr.classList.toggle("row-done", isNowDone);
          const card = b.closest(".m-card");
          if (card) card.classList.toggle("is-done", isNowDone);
        });
      });
    });
  }

  function renderMeeting(meeting, activeTab) {
    const d = state.data;
    el.topbarBreadcrumb.innerHTML = `Pertemuan / <strong>${esc(meeting.code)}</strong>`;
    document.title = `${meeting.code}: ${meeting.topic} — Modul Informatika`;

    let bodyHtml = "";
    if (activeTab === "lkpd" && meeting.lkpd) {
      bodyHtml = `
        <div class="lkpd-divider" style="margin-top:0;">
          <h2 class="lkpd-divider-title">${esc(meeting.lkpd.title)}</h2>
          <span class="badge badge-ice">${esc(meeting.lkpd.subtitle || `Pertemuan Ke-${meeting.number}`)}</span>
        </div>
        ${renderSectionedBlocks(meeting.lkpd.blocks, { isAdmin: false, isLkpd: true })}
      `;
    } else if (meeting.rpm) {
      bodyHtml = renderRpmDropdowns(meeting.rpm.blocks);
    }

    const done = isMeetingDone(meeting.id);

    el.contentArea.innerHTML = `
      <article class="document-article">
        <header class="doc-header ${done ? "is-done" : ""}" id="rpmDocHeader">
          <div class="doc-badges">
            <span class="badge badge-primary">Pertemuan Ke-${meeting.number}</span>
            ${meeting.elemen ? `<span class="badge">${esc(meeting.elemen)}</span>` : ""}
            ${meeting.lkpdCode ? `<span class="badge badge-ice">${esc(meeting.lkpdCode)}</span>` : ""}
          </div>
          <h1 class="doc-title">${esc(meeting.topic)}</h1>
          <p class="doc-subtitle">${esc(meeting.bab)}</p>

          <div class="rpm-header-actions">
            ${
              meeting.lkpd
                ? `<div class="view-tabs" role="tablist" aria-label="Tampilan Pertemuan">
                     <button type="button" class="view-tab-btn ${activeTab !== "lkpd" ? "active" : ""}" data-tab="rpm"><span class="tab-long">Rencana Pembelajaran (RPM)</span><span class="tab-short">RPM</span></button>
                     <button type="button" class="view-tab-btn ${activeTab === "lkpd" ? "active" : ""}" data-tab="lkpd"><span class="tab-long">Lembar Kerja (${esc(meeting.lkpdCode)})</span><span class="tab-short">${esc(meeting.lkpdCode)}</span></button>
                   </div>`
                : `<div></div>`
            }
            <div class="rpm-header-right">
              <div class="prompt-wrap">
                <button type="button" class="prompt-ai-btn" id="promptAiBtn" aria-haspopup="menu" aria-expanded="false" title="Salin prompt untuk ditempel ke AI">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/>
                    <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>
                  </svg>
                  <span>Prompt AI</span>
                </button>
                <div class="prompt-menu" id="promptAiMenu" role="menu" hidden>
                  <div class="prompt-menu-head">Salin Prompt untuk AI (${esc(meeting.code)})</div>
                  <button type="button" class="prompt-menu-item" role="menuitem" data-prompt-mode="lengkap">
                    <span class="prompt-menu-title">Paket Lengkap</span>
                    <span class="prompt-menu-sub">Materi, alur 3 JP, &amp; integrasi dunia nyata</span>
                  </button>
                  <button type="button" class="prompt-menu-item" role="menuitem" data-prompt-mode="materi">
                    <span class="prompt-menu-title">Materi &amp; Analogi SMP</span>
                    <span class="prompt-menu-sub">Konsep inti, analogi harian, &amp; visual PID</span>
                  </button>
                  <button type="button" class="prompt-menu-item" role="menuitem" data-prompt-mode="alur">
                    <span class="prompt-menu-title">Alur Pembelajaran</span>
                    <span class="prompt-menu-sub">Skenario 120 menit, ice breaking, diferensiasi</span>
                  </button>
                  <button type="button" class="prompt-menu-item" role="menuitem" data-prompt-mode="dunia_nyata">
                    <span class="prompt-menu-title">Integrasi Dunia Nyata</span>
                    <span class="prompt-menu-sub">Studi kasus lokal Indonesia &amp; lintas disiplin</span>
                  </button>
                </div>
              </div>
              <button type="button" class="done-toggle-btn ${done ? "is-done" : ""}" id="rpmDoneBtn" aria-pressed="${done}">
                ${done ? "✓ Selesai Diajarkan" : "Tandai Selesai Diajarkan"}
              </button>
            </div>
          </div>
        </header>

        <div class="prose">
          ${bodyHtml}
        </div>
      </article>
    `;

    el.contentArea.querySelectorAll(".view-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTab = btn.dataset.tab;
        navigate(`#pertemuan/${meeting.id}/${nextTab}`);
      });
    });

    const rpmDoneBtn = document.getElementById("rpmDoneBtn");
    const rpmDocHeader = document.getElementById("rpmDocHeader");
    if (rpmDoneBtn) {
      rpmDoneBtn.addEventListener("click", () => {
        const isNowDone = toggleMeetingDone(meeting.id);
        rpmDoneBtn.classList.toggle("is-done", isNowDone);
        rpmDoneBtn.setAttribute("aria-pressed", String(isNowDone));
        rpmDoneBtn.textContent = isNowDone ? "✓ Selesai Diajarkan" : "Tandai Selesai Diajarkan";
        if (rpmDocHeader) rpmDocHeader.classList.toggle("is-done", isNowDone);
      });
    }

    // Bind tombol kecil Salin Prompt AI
    const promptBtn = document.getElementById("promptAiBtn");
    const promptMenu = document.getElementById("promptAiMenu");
    if (promptBtn && promptMenu) {
      const closePromptMenu = () => {
        promptMenu.hidden = true;
        promptBtn.setAttribute("aria-expanded", "false");
      };
      promptBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = promptMenu.hidden;
        promptMenu.hidden = !willOpen;
        promptBtn.setAttribute("aria-expanded", String(willOpen));
      });
      promptMenu.querySelectorAll(".prompt-menu-item").forEach((item) => {
        item.addEventListener("click", async (e) => {
          e.stopPropagation();
          const mode = item.dataset.promptMode;
          const label = item.querySelector(".prompt-menu-title")?.textContent || "Prompt AI";
          const promptText = buildAiPrompt(meeting, mode);
          const ok = await copyTextToClipboard(promptText);
          closePromptMenu();
          if (ok) {
            playMenuSound();
            showToast(`Prompt "${label}" tersalin — siap ditempel ke AI`);
          } else {
            showToast("Gagal menyalin prompt secara otomatis");
          }
        });
      });
      document.addEventListener(
        "click",
        (e) => {
          if (!promptMenu.hidden && !e.target.closest(".prompt-wrap")) {
            closePromptMenu();
          }
        },
        { capture: true }
      );
    }
  }

  /* ------------------------------------------------------------------------
     Dropdown Tiap Bagian RPM (Identifikasi, Desain, Pengalaman, Asesmen, Glosarium)
     Semua tertutup secara default agar langsung rapi terlihat dalam 1 layar
     ------------------------------------------------------------------------ */
  function renderRpmDropdowns(blocks) {
    if (!blocks || !blocks.length) return "";

    const groups = [];
    let current = null;

    for (const b of blocks) {
      if (b.type === "h2") {
        if (current) groups.push(current);
        current = { heading: b.text, items: [] };
      } else if (b.type === "h3" && b.text.toLowerCase().includes("glosarium")) {
        // Pisahkan Glosarium menjadi dropdown tersendiri agar mudah diakses
        if (current) groups.push(current);
        current = { heading: "E. Glosarium Pertemuan", items: [] };
      } else {
        if (!current) current = { heading: "Ringkasan", items: [] };
        current.items.push(b);
      }
    }
    if (current) groups.push(current);

    const stepLetters = ["A", "B", "C", "D", "E", "F"];
    return groups
      .map((grp, idx) => {
        const tone = SECTION_TONES[idx % SECTION_TONES.length];
        const mPrefix = grp.heading.match(/^([A-Z])\.\s+(.+)$/);
        const step = mPrefix ? mPrefix[1] : stepLetters[idx] || String(idx + 1);
        const cleanTitle = mPrefix ? mPrefix[2] : grp.heading;

        // Identifikasi (dropdown pertama) langsung terbuka di awal; sisanya tertutup
        const openAttr = idx === 0 ? " open" : "";
        const bodyHtml = grp.items.map((b) => renderBlock(b, { isAdmin: false, isRpm: true })).join("\n");

        return `
          <details class="rpm-dropdown ${tone}"${openAttr}>
            <summary>
              <span class="rpm-dropdown-title-wrap">
                <span class="rpm-dropdown-step">${esc(step)}</span>
                <span class="rpm-dropdown-title">${esc(cleanTitle)}</span>
              </span>
              ${dropdownChevronSvg()}
            </summary>
            <div class="rpm-dropdown-body">
              ${bodyHtml}
            </div>
          </details>`;
      })
      .join("\n");
  }

  /* ------------------------------------------------------------------------
     Pengelompokan Seksi Berwarna Lembut & Dropdown Identitas
     ------------------------------------------------------------------------ */
  function renderSectionedBlocks(blocks, ctx = {}) {
    if (!blocks || !blocks.length) return "";

    // Pecah blok berdasarkan heading h2
    const groups = [];
    let current = { heading: null, items: [] };

    for (const b of blocks) {
      if (b.type === "h2") {
        if (current.heading || current.items.length) {
          groups.push(current);
        }
        current = { heading: b.text, items: [] };
      } else {
        current.items.push(b);
      }
    }
    if (current.heading || current.items.length) {
      groups.push(current);
    }

    return groups
      .map((grp, idx) => {
        const hUpper = (grp.heading || "").toUpperCase();
        const tone = SECTION_TONES[idx % SECTION_TONES.length];

        // PROTA: Identitas Perangkat terbuka di awal, sisanya dropdown tertutup
        if (ctx.isAdmin && ctx.adminId === "prota") {
          if (hUpper.includes("IDENTITAS PERANGKAT")) {
            const kvItems = grp.items.filter((x) => x.type === "kv");
            return `
              <section class="section-card tone-ice">
                <h2>${esc(grp.heading)}</h2>
                <dl class="identity-grid">
                  ${kvItems
                    .map(
                      (kv) => `
                    <div class="identity-item">
                      <dt>${esc(kv.label)}</dt>
                      <dd>${esc(kv.text)}</dd>
                    </div>`
                    )
                    .join("")}
                </dl>
              </section>`;
          }
          const mRom = (grp.heading || "").match(/^([IVX]+)\.\s+(.+)$/);
          const step = mRom ? mRom[1] : String(idx + 1);
          const cleanTitle = mRom ? mRom[2] : grp.heading || "Bagian";
          const bodyHtml = grp.items.map((b) => renderBlock(b, ctx)).join("\n");
          return `
            <details class="rpm-dropdown ${tone}">
              <summary>
                <span class="rpm-dropdown-title-wrap">
                  <span class="rpm-dropdown-step">${esc(step)}</span>
                  <span class="rpm-dropdown-title">${esc(cleanTitle)}</span>
                </span>
                ${dropdownChevronSvg()}
              </summary>
              <div class="rpm-dropdown-body">
                ${bodyHtml}
              </div>
            </details>`;
        }

        // Analisis Pekan Efektif: bagian pertama tetap tampil, sisanya dropdown tertutup
        if (ctx.isAdmin && ctx.adminId === "analisis-pekan-efektif" && idx > 0) {
          const mRom = (grp.heading || "").match(/^([IVX]+)\.\s+(.+)$/);
          const step = mRom ? mRom[1] : String(idx + 1);
          const cleanTitle = mRom ? mRom[2] : grp.heading || "Bagian";
          const bodyHtml = grp.items.map((b) => renderBlock(b, ctx)).join("\n");
          return `
            <details class="rpm-dropdown ${tone}">
              <summary>
                <span class="rpm-dropdown-title-wrap">
                  <span class="rpm-dropdown-step">${esc(step)}</span>
                  <span class="rpm-dropdown-title">${esc(cleanTitle)}</span>
                </span>
                ${dropdownChevronSvg()}
              </summary>
              <div class="rpm-dropdown-body">
                ${bodyHtml}
              </div>
            </details>`;
        }

        // Tabel Identitas LKPD di bagian awal LKPD -> masuk dropdown
        if (ctx.isLkpd && !grp.heading) {
          let wrappedFirstKv = false;
          return grp.items
            .map((b) => {
              if (b.type === "kv_table" && !wrappedFirstKv) {
                wrappedFirstKv = true;
                return `
                  <details class="dropdown-card" style="margin-top:0;">
                    <summary>
                      <span class="dropdown-summary-left">
                        <span>Identitas LKPD</span>
                        <span class="dropdown-pill">Lihat Detail</span>
                      </span>
                      ${dropdownChevronSvg()}
                    </summary>
                    <div class="dropdown-body" style="padding:10px 12px;">
                      ${renderBlock(b, ctx)}
                    </div>
                  </details>`;
              }
              return renderBlock(b, ctx);
            })
            .join("\n");
        }

        const bodyHtml = grp.items.map((b) => renderBlock(b, ctx)).join("\n");
        return `
          <section class="section-card ${tone}">
            ${grp.heading ? `<h2>${esc(grp.heading)}</h2>` : ""}
            ${bodyHtml}
          </section>`;
      })
      .join("\n");
  }

  /* ------------------------------------------------------------------------
     Deteksi Lintas-Tautan Tabel Administrasi -> Pertemuan RPM / LKPD
     ------------------------------------------------------------------------ */
  function detectRowMeetingLink(row) {
    if (!row || !row.length || !state.data) return null;
    const maxMeetings = state.data.meetings.length;

    for (let i = 0; i < Math.min(row.length, 3); i++) {
      const cell = (row[i] || "").trim();
      let m = cell.match(/^P(\d{1,2})\b/i);
      if (!m) m = cell.match(/^TP\s*(\d{1,2})\b/i);
      if (!m) m = cell.match(/^RPM-(\d{1,2})\b/i);
      if (m) {
        const num = Number(m[1]);
        if (num >= 1 && num <= maxMeetings) {
          return {
            num,
            meetingId: `pertemuan-${pad2(num)}`,
            href: `#pertemuan/pertemuan-${pad2(num)}`,
            codeColIdx: i,
          };
        }
      }
    }
    return null;
  }

  const MONTH_NAMES = {
    jan: "Januari",
    feb: "Februari",
    mar: "Maret",
    apr: "April",
    mei: "Mei",
    jun: "Juni",
  };

  function formatMonthWeek(monthKey, rawCell) {
    const monthFull = MONTH_NAMES[monthKey];
    if (!monthFull) return null;
    const val = String(rawCell || "").trim();
    if (!val || val === "-" || val === "0") return null;
    const mWeek = val.match(/^P(\d+)/i);
    if (mWeek) {
      return `${monthFull}/${mWeek[1]}`;
    }
    return monthFull;
  }

  function formatAdminCell(cellText, colIdx, rowLink, headers) {
    const trimmed = (cellText || "").trim();
    const hdr = ((headers && headers[colIdx]) || "").trim().toLowerCase();

    // Format bulan/minggu di tabel Desktop PROMES (misal Jan/2)
    if (MONTH_NAMES[hdr] && trimmed) {
      const mWeek = trimmed.match(/^P(\d+)/i);
      if (mWeek) {
        const capMonth = headers[colIdx].trim();
        return `<span class="m-card-pill month-pill">${esc(capMonth)}/${esc(mWeek[1])}</span>`;
      }
    }

    const mLkpd = trimmed.match(/^LKPD-(\d{1,2})$/i);
    if (mLkpd) {
      const num = Number(mLkpd[1]);
      return `<a href="#pertemuan/pertemuan-${pad2(num)}/lkpd" class="cell-link-pill warm" title="Buka Lembar Kerja ${esc(trimmed)}">${esc(trimmed)} ↗</a>`;
    }

    if (rowLink && colIdx === rowLink.codeColIdx) {
      return `<a href="${esc(rowLink.href)}" class="cell-link-pill" title="Buka Pertemuan Ke-${rowLink.num}">${esc(trimmed)} ↗</a>`;
    }

    if (rowLink && (hdr.includes("topik") || hdr.includes("materi") || hdr.includes("lingkup"))) {
      return `<a href="${esc(rowLink.href)}" class="row-topic-link">${esc(cellText)}</a>`;
    }

    return esc(cellText);
  }

  /* ------------------------------------------------------------------------
     Renderer Blok Konten Editorial
     ------------------------------------------------------------------------ */
  function renderBlock(b, ctx = {}) {
    switch (b.type) {
      case "h2":
        return `<h2>${esc(b.text)}</h2>`;
      case "h3":
        return `<h3>${esc(b.text)}</h3>`;
      case "phase":
        return `
          <div class="phase-banner">
            <span class="phase-title">${esc(b.title)}</span>
            ${b.meta ? `<span class="phase-meta">${esc(b.meta)}</span>` : ""}
          </div>`;
      case "kv":
        return `
          <div class="kv-block">
            <span class="kv-label">${esc(b.label)}</span>
            <div class="kv-value">${esc(b.text)}</div>
          </div>`;
      case "bullet_list":
        return `<ul>${b.items
          .map((it) =>
            it.label
              ? `<li><strong class="item-label">${esc(it.label)}:</strong> ${esc(it.text)}</li>`
              : `<li>${esc(it.text)}</li>`
          )
          .join("")}</ul>`;
      case "numbered_list": {
        const startNum = b.items && b.items[0] && b.items[0].num ? Number(b.items[0].num) : 1;
        const startAttr = startNum > 1 ? ` start="${startNum}"` : "";
        return `<ol${startAttr}>${b.items.map((it) => `<li>${esc(it.text)}</li>`).join("")}</ol>`;
      }
      case "answer_label":
        return `<div class="answer-label">${esc(b.text)}:</div>`;
      case "write_area": {
        const count = Math.max(1, Math.min(b.lines || 2, 6));
        return `<div class="write-area" aria-label="Area isian jawaban">${'<div class="write-line"></div>'.repeat(count)}</div>`;
      }
      case "prompt_line":
        return `
          <div class="prompt-line-item">
            <div class="prompt-line-q">${esc(b.num)}. ${esc(b.text)}</div>
            <div class="write-area"><div class="write-line"></div></div>
          </div>`;
      case "kv_table":
        return renderTable(b.headers, b.rows, "kv-table", false, false);
      case "data_table":
        return renderTable(b.headers, b.rows, "", Boolean(ctx.isAdmin), ctx.adminId === "agenda-mengajar");
      case "signature":
        return "";
      case "paragraph":
      default:
        return `<p>${esc(b.text)}</p>`;
    }
  }

  function renderTable(headers, rows, extraClass, enableAdminLinks, enableDoneToggle = false) {
    const colIsCompact = (headers || []).map((h) => COMPACT_COL_NAMES.has((h || "").trim().toLowerCase()));
    const isKv = extraClass === "kv-table";

    const thead =
      headers && headers.length
        ? `<thead><tr>${headers
            .map((h, i) => `<th${colIsCompact[i] ? ' class="col-compact"' : ""}>${esc(h)}</th>`)
            .join("")}${enableDoneToggle ? `<th class="col-compact">Status</th>` : ""}</tr></thead>`
        : "";

    let hasAnyRowLink = false;
    const bodyRowsHtml = (rows || [])
      .map((r) => {
        const rowLink = enableAdminLinks ? detectRowMeetingLink(r) : null;
        if (rowLink) hasAnyRowLink = true;
        const done = enableDoneToggle && rowLink ? isMeetingDone(rowLink.meetingId) : false;
        const rowClasses = [];
        if (rowLink) rowClasses.push("row-clickable");
        if (done) rowClasses.push("row-done");
        const trAttrs =
          (rowClasses.length ? ` class="${rowClasses.join(" ")}"` : "") +
          (rowLink ? ` data-href="${esc(rowLink.href)}" title="Klik untuk membuka Pertemuan Ke-${rowLink.num}"` : "");
        const cells = r
          .map((c, idx) => {
            const classes = [];
            if (colIsCompact[idx]) classes.push("col-compact");
            const clsAttr = classes.length ? ` class="${classes.join(" ")}"` : "";
            const content = enableAdminLinks ? formatAdminCell(c, idx, rowLink, headers) : esc(c);
            return `<td${clsAttr}>${content}</td>`;
          })
          .join("");
        const doneCell = enableDoneToggle
          ? `<td class="col-compact">${
              rowLink
                ? `<button type="button" class="agenda-done-btn ${done ? "is-done" : ""}" data-meeting-id="${esc(rowLink.meetingId)}">${
                    done ? "✓ Selesai" : "Selesai"
                  }</button>`
                : ""
            }</td>`
          : "";
        return `<tr${trAttrs}>${cells}${doneCell}</tr>`;
      })
      .join("");

    const topBar = hasAnyRowLink
      ? `<div class="table-tip-bar">Klik baris atau kode pertemuan untuk langsung membuka materi RPM / LKPD</div>`
      : "";

    const mobileCardsHtml = !isKv ? renderMobileCards(headers, rows, enableAdminLinks, enableDoneToggle) : "";

    return `
      <div class="table-wrap desktop-table-wrap ${!isKv ? "has-mobile-cards" : ""}">
        ${topBar}
        <table class="data-table ${extraClass}">
          ${thead}
          <tbody>${bodyRowsHtml}</tbody>
        </table>
      </div>
      ${mobileCardsHtml}`;
  }

  /* ------------------------------------------------------------------------
     Kartu Terpisah Modern di Mobile untuk Tabel Administrasi & Rubrik
     ------------------------------------------------------------------------ */
  function renderMobileCards(headers, rows, enableAdminLinks, enableDoneToggle = false) {
    if (!rows || !rows.length) return "";
    const hdrs = (headers || []).map((h) => String(h || "").trim());
    const hdrLow = hdrs.map((h) => h.toLowerCase());

    const cardsHtml = rows
      .map((r) => {
        const rowLink = enableAdminLinks ? detectRowMeetingLink(r) : null;
        const done = enableDoneToggle && rowLink ? isMeetingDone(rowLink.meetingId) : false;
        const cardClasses = ["m-card"];
        if (rowLink) cardClasses.push("m-card-clickable");
        if (done) cardClasses.push("is-done");
        const clickAttrs = ` class="${cardClasses.join(" ")}"${rowLink ? ` data-href="${esc(rowLink.href)}"` : ""}`;

        const topLeftBadges = [];
        const topRightBadges = [];
        let titleText = "";
        let descParts = [];
        const metaChips = [];
        const activeMonths = [];

        r.forEach((rawVal, idx) => {
          const val = String(rawVal || "").trim();
          const h = hdrs[idx] || "";
          const hl = hdrLow[idx] || "";
          if (!val) return;

          // Kolom bulan PROMES (Jan..Jun) -> kumpulkan jadi badge Bulan/Minggu (misal Januari/2)
          if (MONTH_NAMES[hl]) {
            const label = formatMonthWeek(hl, val);
            if (label) activeMonths.push(label);
            return;
          }

          // Kode LKPD-XX -> pill klik langsung ke LKPD
          if (/^LKPD-\d{1,2}$/i.test(val) && enableAdminLinks) {
            const num = Number(val.split("-")[1]);
            topLeftBadges.push(`<a href="#pertemuan/pertemuan-${pad2(num)}/lkpd" class="cell-link-pill warm">${esc(val)} ↗</a>`);
            return;
          }

          // Kode pertemuan (P1, TP 1, RPM-01)
          if (rowLink && idx === rowLink.codeColIdx) {
            topLeftBadges.push(`<a href="${esc(rowLink.href)}" class="cell-link-pill">${esc(val)} ↗</a>`);
            return;
          }

          // Badge pendek di header kartu (JP, Elemen, Interval, No, Hari, Bulan, Kelas, Tanggal)
          if (hl === "jp" || hl === "alokasi jp") {
            topRightBadges.push(`<span class="m-card-pill">${esc(val.includes("JP") ? val : val + " JP")}</span>`);
            return;
          }
          if (hl === "elmn" || hl === "interval" || hl === "pekan" || hl === "kelas" || hl === "tanggal") {
            topRightBadges.push(`<span class="m-card-pill">${esc(val)}</span>`);
            return;
          }
          if (hl === "pkn" && val === "-") {
            topLeftBadges.push(`<span class="m-card-pill">Non-KBM</span>`);
            return;
          }
          if (hl === "no") {
            topLeftBadges.push(`<span class="m-card-pill">#${esc(val)}</span>`);
            return;
          }

          // Judul utama kartu (Topik / Materi / Lingkup / Level / Bulan / Hari / Kriteria)
          if (
            !titleText &&
            (hl.includes("topik") ||
              hl.includes("agenda") ||
              hl.includes("lingkup") ||
              hl.includes("level") ||
              hl.includes("kriteria") ||
              hl.includes("aspek") ||
              hl.includes("bulan") ||
              hl === "hari")
          ) {
            titleText = val;
            return;
          }

          // Rumusan / Deskripsi panjang
          if (hl.includes("rumusan") || hl.includes("deskripsi") || hl.includes("keterangan")) {
            descParts.push(val);
            return;
          }

          // Sisanya sebagai chip metadata ringkas
          metaChips.push({ label: h, val });
        });

        if (!titleText && descParts.length) {
          titleText = descParts.shift();
        } else if (!titleText && metaChips.length) {
          const first = metaChips.shift();
          titleText = first.val;
        }

        if (activeMonths.length) {
          topRightBadges.unshift(`<span class="m-card-pill month-pill">${esc(activeMonths.join(", "))}</span>`);
        }

        if (enableDoneToggle && rowLink) {
          topRightBadges.push(
            `<button type="button" class="agenda-done-btn ${done ? "is-done" : ""}" data-meeting-id="${esc(rowLink.meetingId)}">${
              done ? "✓ Selesai" : "Selesai"
            }</button>`
          );
        }

        const topRow =
          topLeftBadges.length || topRightBadges.length
            ? `<div class="m-card-top">
                 <div class="m-card-badges">${topLeftBadges.join("")}</div>
                 <div class="m-card-badges">${topRightBadges.join("")}</div>
               </div>`
            : "";

        const metaHtml = metaChips.length
          ? `<div class="m-card-kv-list">
               ${metaChips
                 .map((c) => `<div class="m-card-kv-item"><strong>${esc(c.label)}:</strong> ${esc(c.val)}</div>`)
                 .join("")}
             </div>`
          : "";

        return `
          <div${clickAttrs}>
            ${topRow}
            ${titleText ? `<div class="m-card-title">${esc(titleText)}</div>` : ""}
            ${descParts.map((d) => `<div class="m-card-desc">${esc(d)}</div>`).join("")}
            ${metaHtml}
          </div>`;
      })
      .join("");

    return `<div class="mobile-cards-list">${cardsHtml}</div>`;
  }

  async function preloadAllGrades() {
    if (!state.catalog) return;
    const readyGrades = state.catalog.grades.filter((g) => g.status === "ready");
    await Promise.all(
      readyGrades.map(async (g) => {
        if (!state.gradeCache[g.id]) {
          try {
            const res = await fetch(g.dataUrl);
            if (res.ok) state.gradeCache[g.id] = await res.json();
          } catch (e) {}
        }
      })
    );
    buildSearchIndex();
  }

  /* ------------------------------------------------------------------------
     Pencarian Cepat — Mencakup Semua Kelas (Hanya RPM, Kosong Saat Awal)
     ------------------------------------------------------------------------ */
  function buildSearchIndex() {
    if (!state.catalog) return;
    const items = [];
    for (const g of state.catalog.grades) {
      const d = state.gradeCache[g.id];
      if (!d || !d.meetings) continue;
      for (const m of d.meetings) {
        const badge = `${g.kelas} / ${m.code}`;
        items.push({
          badge,
          gradeId: g.id,
          gradeCls: `grade-k${g.kelas}`,
          title: m.topic,
          meta: `${m.bab}${m.elemen ? " · " + m.elemen : ""}`,
          href: `#pertemuan/${m.id}`,
          titleLower: `${badge} ${g.kelas}/${m.code} ${g.shortLabel} ${g.label} ${m.code} pertemuan ${m.number} ${m.topic} ${m.lkpdCode}`.toLowerCase(),
          haystack: `${badge} ${g.kelas}/${m.code} ${g.shortLabel} ${g.label} ${m.code} pertemuan ${m.number} ${m.lkpdCode} ${m.bab} ${m.topic} ${m.searchText}`.toLowerCase(),
          snippetSource: m.searchText,
        });
      }
    }
    state.searchItems = items;
  }

  async function openSearch() {
    el.searchModal.hidden = false;
    el.searchInput.value = "";
    state.selectedSearchIdx = 0;
    renderSearchResults("");
    setTimeout(() => el.searchInput.focus(), 10);
    await preloadAllGrades();
    if (el.searchInput.value.trim()) {
      renderSearchResults(el.searchInput.value);
    }
  }

  function closeSearch() {
    el.searchModal.hidden = true;
  }

  async function openSearchResult(gradeId, href) {
    closeSearch();
    if (gradeId && gradeId !== state.activeGradeId) {
      await loadGrade(gradeId);
    }
    navigate(href);
  }

  function renderSearchResults(query) {
    const q = query.trim().toLowerCase();

    if (!q) {
      el.searchResults.innerHTML = `<div class="search-empty">Ketik topik atau kata kunci untuk mencari materi RPM di semua kelas (Kelas 7, 8, dan 9).</div>`;
      return;
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const matches = state.searchItems
      .filter((it) => terms.every((t) => it.haystack.includes(t)))
      .sort((a, b) => {
        const aTitle = terms.every((t) => a.titleLower.includes(t)) ? 0 : 1;
        const bTitle = terms.every((t) => b.titleLower.includes(t)) ? 0 : 1;
        return aTitle - bTitle;
      })
      .slice(0, 15);

    if (!matches.length) {
      el.searchResults.innerHTML = `<div class="search-empty">Tidak ditemukan materi RPM untuk "<strong>${esc(query)}</strong>".</div>`;
      return;
    }

    state.selectedSearchIdx = Math.min(state.selectedSearchIdx, matches.length - 1);

    el.searchResults.innerHTML = matches
      .map((m, idx) => {
        const showSnippet = !terms.every((t) => m.titleLower.includes(t));
        const subText = showSnippet ? extractSnippet(m.snippetSource, q) : m.meta;
        return `
          <button type="button" class="search-result-item ${idx === state.selectedSearchIdx ? "selected" : ""}" data-grade="${esc(m.gradeId)}" data-href="${esc(m.href)}" data-idx="${idx}" role="option">
            <span class="search-result-top">
              <span class="search-result-badge ${esc(m.gradeCls || "")}">${esc(m.badge)}</span>
              <span class="search-result-title">${highlightMatch(m.title, query.trim())}</span>
            </span>
            <span class="search-result-snippet">${highlightMatch(subText, query.trim())}</span>
          </button>`;
      })
      .join("");

    el.searchResults.querySelectorAll(".search-result-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        openSearchResult(btn.dataset.grade, btn.dataset.href);
      });
    });
  }

  function extractSnippet(text, query) {
    if (!text) return "";
    const firstTerm = query.split(/\s+/)[0];
    const pos = text.toLowerCase().indexOf(firstTerm);
    if (pos < 0) return text.slice(0, 110);
    const start = Math.max(0, pos - 30);
    const prefix = start > 0 ? "…" : "";
    return prefix + text.slice(start, start + 115) + "…";
  }

  function moveSearchSelection(delta) {
    const items = el.searchResults.querySelectorAll(".search-result-item");
    if (!items.length) return;
    state.selectedSearchIdx = (state.selectedSearchIdx + delta + items.length) % items.length;
    items.forEach((it, idx) => it.classList.toggle("selected", idx === state.selectedSearchIdx));
    items[state.selectedSearchIdx].scrollIntoView({ block: "nearest" });
  }

  /* ------------------------------------------------------------------------
     Event Listeners
     ------------------------------------------------------------------------ */
  function bindEvents() {
    window.addEventListener("hashchange", handleHashChange);

    el.openSidebarBtn.addEventListener("click", openSidebar);
    el.closeSidebarBtn.addEventListener("click", closeSidebar);
    el.sidebarBackdrop.addEventListener("click", closeSidebar);

    el.themeToggleBtn.addEventListener("click", toggleTheme);

    el.sidebarSearchBtn.addEventListener("click", openSearch);
    el.topbarSearchBtn.addEventListener("click", openSearch);
    el.closeSearchBtn.addEventListener("click", closeSearch);
    el.searchModalBackdrop.addEventListener("click", closeSearch);

    // Modal Sinkronisasi Online
    if (el.syncBtn) el.syncBtn.addEventListener("click", openSyncModal);
    if (el.closeSyncBtn) el.closeSyncBtn.addEventListener("click", closeSyncModal);
    if (el.syncModalBackdrop) el.syncModalBackdrop.addEventListener("click", closeSyncModal);
    if (el.saveSyncUrlBtn) {
      el.saveSyncUrlBtn.addEventListener("click", async () => {
        let url = (el.syncUrlInput.value || "").trim();
        if (!url) {
          el.syncStatusMsg.className = "sync-status-msg err";
          el.syncStatusMsg.textContent = "Masukkan URL endpoint terlebih dahulu.";
          return;
        }
        // Otomatis tambahkan .json jika URL Firebase belum berakhiran .json
        if (url.includes("firebasedatabase.app") || url.includes("firebaseio.com")) {
          if (!url.endsWith(".json")) url = url.replace(/\/$/, "") + "/modul-progress.json";
          el.syncUrlInput.value = url;
        }
        state.syncUrl = url;
        try {
          localStorage.setItem(STORAGE_SYNC_URL_KEY, url);
        } catch (e) {}
        await pullProgressOnline(true);
        if (state.syncState === "connected") {
          await pushProgressOnline();
        }
      });
    }
    if (el.syncNowBtn) {
      el.syncNowBtn.addEventListener("click", () => pullProgressOnline(true));
    }
    if (el.clearSyncUrlBtn) {
      el.clearSyncUrlBtn.addEventListener("click", () => {
        state.syncUrl = "";
        el.syncUrlInput.value = "";
        try {
          localStorage.removeItem(STORAGE_SYNC_URL_KEY);
        } catch (e) {}
        updateSyncIndicator("local");
        el.syncStatusMsg.className = "sync-status-msg";
        el.syncStatusMsg.textContent = "Sinkronisasi online diputus. Progres tetap tersimpan lokal.";
        if (state.route.type === "home") renderHome();
      });
    }

    el.searchInput.addEventListener("input", (e) => {
      state.selectedSearchIdx = 0;
      renderSearchResults(e.target.value);
    });

    el.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveSearchSelection(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveSearchSelection(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const active = el.searchResults.querySelector(".search-result-item.selected");
        if (active) {
          openSearchResult(active.dataset.grade, active.dataset.href);
        }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!el.searchModal.hidden) closeSearch();
        else closeSidebar();
      }
    });

    window.addEventListener(
      "scroll",
      () => {
        el.scrollTopBtn.hidden = window.scrollY < 420;
      },
      { passive: true }
    );

    el.scrollTopBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  init();
})();
