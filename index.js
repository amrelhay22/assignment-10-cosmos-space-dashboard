/* ============================================================
   COSMOS – Space Dashboard
   ملف الجافاسكريبت الرئيسي
   بيجيب البيانات من 3 APIs ويعرضها في الـ 3 سكاشن
   ============================================================ */

/* ------------------------------------------------------------
   1) الإعدادات: عدّل من هنا بس
   ------------------------------------------------------------ */
const CONFIG = {
  // مفتاح NASA (مجاني من https://api.nasa.gov)
  // DEMO_KEY شغال للتجربة بس عدده محدود جدًا (30 طلب في الساعة)
  NASA_KEY: "tkhq6F9nrgRtbPLwzNgp6qTmFKMMLncrNMM6KnJr",

  // روابط الـ APIs التلاتة
  APOD_URL: "https://api.nasa.gov/planetary/apod",
  LAUNCHES_URL: "https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=10&mode=detailed",
  PLANETS_URL: "https://api.le-systeme-solaire.net/rest/bodies/?filter[]=isPlanet,eq,true",

  // مفتاح موقع الكواكب (اختياري). لو فاضي هنستخدم نسخة محفوظة من نفس البيانات
  PLANETS_KEY: "",

  // مدة حفظ الرد في المتصفح بالدقايق (علشان م نستهلكش حد الطلبات)
  CACHE_MINUTES: 10,
};

/* ------------------------------------------------------------
   2) أدوات صغيرة بنستخدمها في كل حتة
   ------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);

// تأمين أي نص جاي من الـ API قبل ما نحطه في الـ HTML
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

// تنسيق الأرقام بفواصل: 6371 -> 6,371
const num = (v, d = 0) =>
  Number(v).toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });

// الأرقام الصغيرة (كتلة الكوكب مثلًا) بنكتبها بالطريقة العلمية
const SUPS = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
const sup = (n) =>
  String(n)
    .split("")
    .map((c) => SUPS[c] ?? c)
    .join("");
function sci(value, exponent, unit) {
  if (value == null || exponent == null) return "N/A";
  return `${num(value, 2)} × 10${sup(exponent)} ${unit}`;
}

// كيلومتر بشكل مقروء: 149598023 -> 149.6M km
function km(v) {
  if (!v) return "N/A";
  if (v >= 1e9) return `${num(v / 1e9, 2)}B km`;
  if (v >= 1e6) return `${num(v / 1e6, 1)}M km`;
  return `${num(v)} km`;
}

const AU_IN_KM = 149597870.7;

/* تخزين مؤقت بسيط في المتصفح (localStorage)
   فايدته: نقلل عدد الطلبات على الـ API وميتقفلش علينا */
function cacheGet(key) {
  try {
    const raw = localStorage.getItem("cosmos:" + key);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    return { data, fresh: Date.now() - ts < CONFIG.CACHE_MINUTES * 60000 };
  } catch {
    return null;
  }
}
function cacheSet(key, data) {
  try {
    localStorage.setItem("cosmos:" + key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    /* التخزين ممكن يكون مقفول، مش مشكلة */
  }
}

/* ------------------------------------------------------------
   3) التنقل بين السكاشن (Today in Space / Launches / Planets)
   ------------------------------------------------------------ */
const NAV_ACTIVE = ["bg-blue-500/10", "text-blue-400"];
const NAV_IDLE = ["text-slate-300", "hover:bg-slate-800"];

function showSection(name, scroll = true) {
  // نظهر السكشن المطلوب ونخفي الباقي
  document.querySelectorAll(".app-section").forEach((sec) => {
    sec.classList.toggle("hidden", sec.dataset.section !== name);
  });

  // نلوّن اللينك النشط
  document.querySelectorAll(".nav-link").forEach((link) => {
    const on = link.dataset.section === name;
    link.classList.remove(...(on ? NAV_IDLE : NAV_ACTIVE));
    link.classList.add(...(on ? NAV_ACTIVE : NAV_IDLE));
  });

  closeSidebar();
  if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
}

function initNav() {
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      showSection(link.dataset.section);
    });
  });
}

/* السايدبار على الموبايل */
function openSidebar() {
  $("sidebar").classList.add("sidebar-open");
  $("sidebar-overlay").classList.remove("hidden");
}
function closeSidebar() {
  $("sidebar").classList.remove("sidebar-open");
  $("sidebar-overlay").classList.add("hidden");
}
function initSidebar() {
  $("sidebar-toggle").addEventListener("click", () => {
    $("sidebar").classList.contains("sidebar-open") ? closeSidebar() : openSidebar();
  });
  $("sidebar-overlay").addEventListener("click", closeSidebar);
}

/* ------------------------------------------------------------
   4) سكشن 1: Today in Space  (NASA APOD API)
   ------------------------------------------------------------ */
function prettyDate(iso) {
  // "2026-12-05" -> "December 5, 2026"
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d)) return iso;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function todayISO() {
  // تاريخ النهاردة بتوقيت المستخدم
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function showApodError(message) {
  $("apod-loading").classList.add("hidden");
  $("apod-image").classList.add("hidden");
  const box = $("apod-error");
  box.classList.remove("hidden");
  $("apod-error-msg").textContent = message;

  // ننضف بيانات التصميم القديمة علشان ميتقالش معلومة غلط
  $("apod-title").textContent = "No picture to show";
  $("apod-explanation").textContent = "";
  $("apod-copyright").classList.add("hidden");
  $("apod-date-detail").innerHTML = '<i class="far fa-calendar mr-2"></i>—';
  $("apod-date-info").textContent = "—";
  $("apod-media-type").textContent = "—";
  $("apod-date").textContent = "Astronomy Picture of the Day";
}

async function loadApod(date) {
  const loading = $("apod-loading");
  const img = $("apod-image");
  const err = $("apod-error");

  // حالة التحميل
  loading.classList.remove("hidden");
  err.classList.add("hidden");
  img.classList.add("hidden");
  $("apod-title").textContent = "Loading...";
  $("apod-explanation").textContent = "";

  // نبني الرابط: لو فيه تاريخ نضيفه، وبنطلب thumbs=true علشان الفيديوهات
  let url = `${CONFIG.APOD_URL}?api_key=${encodeURIComponent(CONFIG.NASA_KEY)}&thumbs=true`;
  if (date) url += `&date=${encodeURIComponent(date)}`;

  try {
    // بنجرب مرتين، لأن سيرفر NASA بيرجع أخطاء مؤقتة أحيانًا
    let res, data;
    for (let attempt = 1; attempt <= 2; attempt++) {
      res = await fetch(url);
      data = await res.json().catch(() => ({}));
      if (res.ok && !data.error) break;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1200));
    }
    if (!res.ok || data.error) {
      throw new Error(data?.error?.message || `NASA API error (HTTP ${res.status})`);
    }
    renderApod(data);
    $("apod-note").classList.add("hidden");
    cacheSet("apod:" + (date || "today"), data);
  } catch (e) {
    // لو النت أو الـ API واقع، بنجرب آخر نسخة محفوظة
    const cached = cacheGet("apod:" + (date || "today"));
    if (cached) {
      renderApod(cached.data);
      $("apod-note").classList.remove("hidden");
    } else {
      showApodError(
        "Could not load NASA's picture of the day. Check your internet connection, then press Today again.",
      );
    }
  }
}

function renderApod(d) {
  const loading = $("apod-loading");
  const img = $("apod-image");
  const isVideo = d.media_type === "video";

  loading.classList.add("hidden");
  $("apod-error").classList.add("hidden");
  img.classList.remove("hidden");

  // لو الرد فيديو مفيش صورة، فبنعرض الصورة المصغرة والزر يفتح الفيديو
  const src = isVideo ? d.thumbnail_url || "./assets/images/placeholder.webp" : d.hdurl || d.url;
  img.src = src;
  img.alt = d.title || "Astronomy Picture of the Day";
  img.onerror = () => (img.src = "./assets/images/placeholder.webp");

  // زر "عرض الصورة بالحجم الكامل"
  $("apod-full-btn").onclick = () => window.open(d.hdurl || d.url, "_blank");
  $("apod-full-label").textContent = isVideo ? "Watch Video" : "View Full Resolution";

  $("apod-title").textContent = d.title || "Untitled";
  $("apod-explanation").textContent = d.explanation || "";
  $("apod-media-type").textContent = isVideo ? "Video" : "Image";
  $("apod-date").textContent = `Astronomy Picture of the Day - ${prettyDate(d.date)}`;
  $("apod-date-detail").innerHTML = `<i class="far fa-calendar mr-2"></i>${esc(d.date)}`;
  $("apod-date-info").textContent = d.date;

  // حقوق النشر (مش كل الصور ليها)
  const copy = $("apod-copyright");
  if (d.copyright) {
    copy.innerHTML = `<i class="fas fa-copyright mr-1"></i>Copyright: ${esc(d.copyright.trim())}`;
    copy.classList.remove("hidden");
  } else {
    copy.classList.add("hidden");
  }

  // نزامن خانة التاريخ
  const input = $("apod-date-input");
  input.value = d.date;
  input.max = todayISO();
  document.querySelector(".date-input-wrapper").dataset.date = prettyDate(d.date);
}

function initApodControls() {
  // زر Load: يجيب صورة اليوم اللي مكتوب في خانة التاريخ
  $("load-date-btn").addEventListener("click", () => {
    const v = $("apod-date-input").value;
    loadApod(v || null);
  });

  // زر Today: يرجع لصورة النهاردة
  $("today-apod-btn").addEventListener("click", () => {
    $("apod-date-input").value = todayISO();
    loadApod(null);
  });

  // اختيار تاريخ من الكالندر
  $("apod-date-input").addEventListener("change", (e) => {
    if (e.target.value) loadApod(e.target.value);
  });

  const input = $("apod-date-input");
  input.max = todayISO();
  input.value = todayISO();
  document.querySelector(".date-input-wrapper").dataset.date = prettyDate(todayISO());
}

/* ------------------------------------------------------------
   5) سكشن 2: Launches  (SpaceDevs API)
   ------------------------------------------------------------ */
function statusInfo(status) {
  const a = (status?.abbrev || "").toLowerCase();
  if (a.includes("success") || a === "go")
    return { label: status.abbrev, cls: "bg-green-500/20 text-green-400", pill: "bg-green-500/90" };
  if (a.includes("fail")) return { label: status.abbrev, cls: "bg-red-500/20 text-red-400", pill: "bg-red-500/90" };
  if (a.includes("flight"))
    return { label: status.abbrev, cls: "bg-blue-500/20 text-blue-400", pill: "bg-blue-500/90" };
  if (a.includes("tbc"))
    return { label: status.abbrev, cls: "bg-yellow-500/20 text-yellow-400", pill: "bg-yellow-500/90" };
  return { label: status?.abbrev || "TBD", cls: "bg-blue-500/20 text-blue-400", pill: "bg-blue-500/90" };
}

function countdown(iso, status) {
  const diff = new Date(iso) - new Date();
  if (diff <= 0) {
    const a = (status?.abbrev || "").toLowerCase();
    if (a.includes("success")) return { value: "✓", unit: "Launched" };
    return { value: "0", unit: "Launching now" };
  }
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return { value: num(days), unit: days === 1 ? "Day Until Launch" : "Days Until Launch" };
  const hours = Math.floor(diff / 3600000);
  return { value: num(hours), unit: hours === 1 ? "Hour Until Launch" : "Hours Until Launch" };
}

function launchDateParts(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return { date: "TBD", time: "TBD" };
  return {
    date: d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    time: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`,
  };
}

const LAUNCH_IMG_FALLBACK = "./assets/images/launch-placeholder.jpg";

function featuredTemplate(l) {
  const st = statusInfo(l.status);
  const cd = countdown(l.net, l.status);
  const dt = launchDateParts(l.net);
  const provider = l.launch_service_provider?.name || "Unknown provider";
  const rocket = l.rocket?.configuration?.name || l.rocket?.name || "Unknown rocket";
  const pad = l.pad?.location?.name || l.pad?.name || "Unknown pad";
  const country = l.pad?.location?.country_code || l.launch_service_provider?.country_code || "—";
  const image = l.image || LAUNCH_IMG_FALLBACK;

  return `
    <div class="relative bg-slate-800/30 border border-slate-700 rounded-3xl overflow-hidden group hover:border-blue-500/50 transition-all">
      <div class="absolute inset-0 bg-linear-to-r from-blue-500/10 via-purple-500/10 to-pink-500/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
      <div class="relative grid grid-cols-1 lg:grid-cols-2 gap-6 p-8">
        <div class="flex flex-col justify-between">
          <div>
            <div class="flex items-center gap-3 mb-4">
              <span class="px-4 py-1.5 bg-blue-500/20 text-blue-400 rounded-full text-sm font-semibold flex items-center gap-2">
                <i class="fas fa-star"></i> Featured Launch
              </span>
              <span class="px-4 py-1.5 ${st.cls} rounded-full text-sm font-semibold">${esc(st.label)}</span>
            </div>
            <h3 class="text-3xl font-bold mb-3 leading-tight">${esc(l.name)}</h3>
            <div class="flex flex-col xl:flex-row xl:items-center gap-4 mb-6 text-slate-400">
              <div class="flex items-center gap-2"><i class="fas fa-building"></i><span>${esc(provider)}</span></div>
              <div class="flex items-center gap-2"><i class="fas fa-rocket"></i><span>${esc(rocket)}</span></div>
            </div>
            <div class="inline-flex items-center gap-3 px-6 py-3 bg-linear-to-r from-blue-500/20 to-purple-500/20 rounded-xl mb-6">
              <i class="fas fa-clock text-2xl text-blue-400"></i>
              <div>
                <p class="text-2xl font-bold text-blue-400">${esc(cd.value)}</p>
                <p class="text-xs text-slate-400">${esc(cd.unit)}</p>
              </div>
            </div>
            <div class="grid xl:grid-cols-2 gap-4 mb-6">
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-calendar"></i> Launch Date</p>
                <p class="font-semibold">${esc(dt.date)}</p>
              </div>
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-clock"></i> Launch Time</p>
                <p class="font-semibold">${esc(dt.time)}</p>
              </div>
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-map-marker-alt"></i> Location</p>
                <p class="font-semibold text-sm">${esc(pad)}</p>
              </div>
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-globe"></i> Country</p>
                <p class="font-semibold">${esc(country)}</p>
              </div>
            </div>
            <p class="text-slate-300 leading-relaxed mb-6 line-clamp-4">${esc(l.mission?.description || "No description available for this mission.")}</p>
          </div>
          <div class="flex flex-col md:flex-row gap-3">
            <button data-launch-index="0" class="launch-details flex-1 self-start md:self-center px-6 py-3 bg-blue-500 rounded-xl hover:bg-blue-600 transition-colors font-semibold flex items-center justify-center gap-2">
              <i class="fas fa-info-circle"></i> View Full Details
            </button>
            <div class="icons self-end md:self-center flex gap-3">
              <button class="px-4 py-3 bg-slate-700 rounded-xl hover:bg-slate-600 transition-colors"><i class="far fa-heart"></i></button>
              <button class="px-4 py-3 bg-slate-700 rounded-xl hover:bg-slate-600 transition-colors"><i class="fas fa-bell"></i></button>
            </div>
          </div>
        </div>
        <div class="relative">
          <div class="relative h-full min-h-[400px] rounded-2xl overflow-hidden bg-slate-900/50">
            <img src="${esc(image)}" alt="${esc(l.name)}" class="w-full h-full object-cover" onerror="this.src='${LAUNCH_IMG_FALLBACK}'" />
            <div class="absolute inset-0 bg-linear-to-t from-slate-900 via-transparent to-transparent"></div>
          </div>
        </div>
      </div>
    </div>`;
}

function launchCardTemplate(l, index) {
  const st = statusInfo(l.status);
  const dt = launchDateParts(l.net);
  const provider = l.launch_service_provider?.name || "Unknown provider";
  const rocket = l.rocket?.configuration?.name || l.rocket?.name || "Unknown rocket";
  const pad = l.pad?.location?.name || l.pad?.name || "Unknown pad";
  const image = l.image || LAUNCH_IMG_FALLBACK;
  const icon = l.image ? "" : `<i class="fas fa-rocket text-5xl text-slate-700"></i>`;

  return `
    <div class="bg-slate-800/50 border border-slate-700 rounded-2xl overflow-hidden hover:border-blue-500/30 transition-all group cursor-pointer">
      <div class="relative h-48 bg-slate-900/50 flex items-center justify-center">
        ${icon}
        <img src="${esc(image)}" alt="${esc(l.name)}" class="w-full h-full object-cover absolute inset-0" onerror="this.style.display='none'" />
        <div class="absolute top-3 right-3">
          <span class="px-3 py-1 ${st.pill} text-white backdrop-blur-sm rounded-full text-xs font-semibold">${esc(st.label)}</span>
        </div>
      </div>
      <div class="p-5">
        <div class="mb-3">
          <h4 class="font-bold text-lg mb-2 line-clamp-2 group-hover:text-blue-400 transition-colors">${esc(l.name)}</h4>
          <p class="text-sm text-slate-400 flex items-center gap-2"><i class="fas fa-building text-xs"></i>${esc(provider)}</p>
        </div>
        <div class="space-y-2 mb-4">
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-calendar text-slate-500 w-4"></i><span class="text-slate-300">${esc(dt.date)}</span></div>
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-clock text-slate-500 w-4"></i><span class="text-slate-300">${esc(dt.time)}</span></div>
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-rocket text-slate-500 w-4"></i><span class="text-slate-300">${esc(rocket)}</span></div>
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-map-marker-alt text-slate-500 w-4"></i><span class="text-slate-300 line-clamp-1">${esc(pad)}</span></div>
        </div>
        <div class="flex items-center gap-2 pt-4 border-t border-slate-700">
          <button data-launch-index="${index}" class="launch-details flex-1 px-4 py-2 bg-slate-700 rounded-lg hover:bg-slate-600 transition-colors text-sm font-semibold">Details</button>
          <button class="px-3 py-2 bg-slate-700 rounded-lg hover:bg-slate-600 transition-colors"><i class="far fa-heart"></i></button>
        </div>
      </div>
    </div>`;
}

function skeletonCards(n) {
  return Array.from({ length: n })
    .map(() => `<div class="bg-slate-800/50 border border-slate-700 rounded-2xl h-80 animate-pulse"></div>`)
    .join("");
}

async function fetchLaunches() {
  const cached = cacheGet("launches");
  if (cached?.fresh) return { list: cached.data, fromCache: true };

  try {
    const res = await fetch(CONFIG.LAUNCHES_URL);
    if (!res.ok) throw new Error(`SpaceDevs API error (HTTP ${res.status})`);
    const data = await res.json();
    const list = (data.results || []).slice(0, 10);
    if (!list.length) throw new Error("No upcoming launches returned");
    cacheSet("launches", list);
    return { list, fromCache: false };
  } catch (e) {
    // لو الـ API واقع أو حد الطلبات خلص، نستخدم آخر نسخة محفوظة
    if (cached) return { list: cached.data, fromCache: true, stale: true };
    throw e;
  }
}

let LAUNCHES = [];

async function loadLaunches() {
  const grid = $("launches-grid");
  const featured = $("featured-launch");
  grid.innerHTML = skeletonCards(3);
  featured.innerHTML = `<div class="bg-slate-800/50 border border-slate-700 rounded-3xl h-64 animate-pulse"></div>`;

  try {
    const { list, stale } = await fetchLaunches();
    LAUNCHES = list;

    // أول رحلة = الرحلة المميزة، والباقي في الجريد
    featured.innerHTML = featuredTemplate(list[0]);
    grid.innerHTML = list
      .slice(1)
      .map((l, i) => launchCardTemplate(l, i + 1))
      .join("");

    // عدد الرحلات في الهيدر
    $("launches-count").textContent = `${list.length} Launches`;
    $("launches-count-mobile").textContent = list.length;

    // أزرار التفاصيل تفتح الـ modal
    document.querySelectorAll(".launch-details").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openLaunchModal(LAUNCHES[Number(btn.dataset.launchIndex)]);
      });
    });

    $("launches-note").classList.toggle("hidden", !stale);
  } catch (e) {
    featured.innerHTML = `<div class="bg-slate-800/30 border border-red-500/30 rounded-3xl p-8 text-center text-slate-300">
        Could not load launches. The free SpaceDevs plan allows about 15 requests per hour - wait a bit and press reload.
        <button onclick="loadLaunches()" class="ml-2 px-4 py-2 bg-blue-500 rounded-lg font-semibold">Reload</button>
      </div>`;
    grid.innerHTML = "";
    $("launches-count").textContent = "0 Launches";
    $("launches-count-mobile").textContent = "0";
  }
}

/* نافذة تفاصيل الرحلة */
function openLaunchModal(l) {
  if (!l) return;
  const st = statusInfo(l.status);
  const dt = launchDateParts(l.net);
  const links = [
    ...(l.vidURLs || []).slice(0, 1).map((v) => ({ label: "Watch webcast", url: v.url })),
    ...(l.infoURLs || []).slice(0, 2).map((v) => ({ label: "More info", url: v.url })),
  ];

  $("launch-modal-body").innerHTML = `
    <div class="flex items-start justify-between gap-4 mb-4">
      <div>
        <div class="flex items-center gap-3 mb-2">
          <span class="px-3 py-1 ${st.cls} rounded-full text-xs font-semibold">${esc(st.label)}</span>
          <span class="text-xs text-slate-400">${esc(dt.date)} - ${esc(dt.time)}</span>
        </div>
        <h3 class="text-2xl font-bold">${esc(l.name)}</h3>
      </div>
      <button id="launch-modal-close" class="w-9 h-9 bg-slate-700 rounded-lg hover:bg-slate-600 shrink-0"><i class="fas fa-times"></i></button>
    </div>
    <img src="${esc(l.image || LAUNCH_IMG_FALLBACK)}" alt="" class="w-full h-56 object-cover rounded-xl mb-4" onerror="this.style.display='none'" />
    <div class="grid grid-cols-2 gap-3 text-sm mb-4">
      <div class="bg-slate-900/60 rounded-lg p-3"><p class="text-xs text-slate-400 mb-1">Provider</p><p class="font-semibold">${esc(l.launch_service_provider?.name || "—")}</p></div>
      <div class="bg-slate-900/60 rounded-lg p-3"><p class="text-xs text-slate-400 mb-1">Rocket</p><p class="font-semibold">${esc(l.rocket?.configuration?.name || l.rocket?.name || "—")}</p></div>
      <div class="bg-slate-900/60 rounded-lg p-3"><p class="text-xs text-slate-400 mb-1">Pad</p><p class="font-semibold">${esc(l.pad?.name || "—")}</p></div>
      <div class="bg-slate-900/60 rounded-lg p-3"><p class="text-xs text-slate-400 mb-1">Country</p><p class="font-semibold">${esc(l.pad?.location?.country_code || l.launch_service_provider?.country_code || "—")}</p></div>
    </div>
    <p class="text-sm text-slate-300 leading-relaxed mb-4">${esc(l.mission?.description || "No description available.")}</p>
    <div class="flex flex-wrap gap-2">
      ${links
        .map(
          (x) =>
            `<a href="${esc(x.url)}" target="_blank" rel="noopener" class="px-4 py-2 bg-blue-500 rounded-lg text-sm font-semibold hover:bg-blue-600">${esc(x.label)}</a>`,
        )
        .join("")}
    </div>`;

  $("launch-modal").classList.remove("hidden");
  $("launch-modal-close").addEventListener("click", closeLaunchModal);
}

function closeLaunchModal() {
  $("launch-modal").classList.add("hidden");
}

/* ------------------------------------------------------------
   6) سكشن 3: Planets  (Solar System OpenData API)
   ------------------------------------------------------------ */

// ترتيب الكواكب من الشمس
const PLANET_ORDER = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];

// الـ API بيرجع أسماء فرنسية لبعض الكواكب، فبنوحدها
const API_ID = { mercure: "mercury", terre: "earth", saturne: "saturn" };

// بيانات ثابتة لكل كوكب: اللون، الصورة، النوع، ووصف قصير
const PLANET_UI = {
  mercury: {
    color: "#eab308",
    image: "./assets/images/mercury.png",
    type: "Terrestrial",
    badge: "bg-slate-500/50 text-slate-200",
    description:
      "Mercury is the smallest planet in the Solar System and the closest to the Sun. Its surface is covered with craters and it has almost no atmosphere, so temperatures swing from about -180°C at night to 430°C during the day.",
    facts: [
      "Smallest planet in the Solar System",
      "A year lasts only 88 Earth days",
      "One day (sunrise to sunrise) lasts 176 Earth days",
      "Has no moons and no real atmosphere",
    ],
  },
  venus: {
    color: "#f97316",
    image: "./assets/images/venus.png",
    type: "Terrestrial",
    badge: "bg-slate-500/50 text-slate-200",
    description:
      "Venus is the second planet from the Sun and the hottest planet in the Solar System. A thick atmosphere of carbon dioxide traps the heat, keeping the surface at about 465°C.",
    facts: [
      "Hottest planet, about 465°C",
      "Spins backwards compared to most planets",
      "Its day is longer than its year",
      "Atmosphere is 96% carbon dioxide",
    ],
  },
  earth: {
    color: "#3b82f6",
    image: "./assets/images/earth.png",
    type: "Terrestrial",
    badge: "bg-slate-500/50 text-slate-200",
    description:
      "Earth is the third planet from the Sun and the only astronomical object known to harbor life. About 29% of its surface is land and 71% is covered with water.",
    facts: [
      "Only known planet with liquid water on the surface",
      "Atmosphere contains 78% nitrogen",
      "Magnetic field protects us from the solar wind",
      "Formed about 4.54 billion years ago",
    ],
  },
  mars: {
    color: "#ef4444",
    image: "./assets/images/mars.png",
    type: "Terrestrial",
    badge: "bg-slate-500/50 text-slate-200",
    description:
      "Mars is the fourth planet from the Sun, known as the Red Planet because iron oxide on its surface gives it a reddish color. It has the tallest volcano and the deepest canyon in the Solar System.",
    facts: [
      "Home of Olympus Mons, the tallest volcano",
      "Two small moons: Phobos and Deimos",
      "A day lasts 24.6 hours",
      "Surface temperature averages about -60°C",
    ],
  },
  jupiter: {
    color: "#fb923c",
    image: "./assets/images/jupiter.png",
    type: "Gas Giant",
    badge: "bg-yellow-500/50 text-yellow-200",
    description:
      "Jupiter is the largest planet in the Solar System, more than twice as massive as all the other planets combined. Its Great Red Spot is a storm wider than Earth that has been running for centuries.",
    facts: [
      "Largest planet in the Solar System",
      "The Great Red Spot is a giant storm",
      "Has the strongest magnetic field of any planet",
      "One year lasts almost 12 Earth years",
    ],
  },
  saturn: {
    color: "#facc15",
    image: "./assets/images/saturn.png",
    type: "Gas Giant",
    badge: "bg-yellow-500/50 text-yellow-200",
    description:
      "Saturn is the sixth planet from the Sun and the second largest. Its famous rings are made of billions of pieces of ice and rock, some as small as dust and some as big as houses.",
    facts: [
      "Rings are made of ice and rock",
      "Least dense planet: it would float on water",
      "Has more than 100 confirmed moons",
      "A year lasts about 29.5 Earth years",
    ],
  },
  uranus: {
    color: "#06b6d4",
    image: "./assets/images/uranus.png",
    type: "Ice Giant",
    badge: "bg-cyan-500/50 text-cyan-200",
    description:
      "Uranus is the seventh planet from the Sun. It rotates on its side, probably because of a huge collision early in its history, so its poles take turns pointing at the Sun.",
    facts: [
      "Rotates on its side, tilted about 98°",
      "Coldest planetary atmosphere, about -224°C",
      "Discovered by William Herschel in 1781",
      "A year lasts about 84 Earth years",
    ],
  },
  neptune: {
    color: "#2563eb",
    image: "./assets/images/neptune.png",
    type: "Ice Giant",
    badge: "bg-blue-500/50 text-blue-200",
    description:
      "Neptune is the eighth and farthest known planet from the Sun. It was found by mathematics before it was seen in a telescope, and it has the fastest winds in the Solar System.",
    facts: [
      "Farthest planet from the Sun",
      "Winds reach about 2,000 km/h",
      "Found by maths in 1846, then observed",
      "A year lasts almost 165 Earth years",
    ],
  },
};

// نسخة محفوظة من نفس بيانات الـ API
// بنستخدمها لو الموقع رفض الطلب (بقى محتاج مفتاح مجاني) أو النت فصل
const PLANET_FALLBACK = {
  mercury: {
    englishName: "Mercury",
    semimajorAxis: 57909050,
    perihelion: 46001200,
    aphelion: 69816900,
    eccentricity: 0.2056,
    inclination: 7,
    mass: { massValue: 3.30114, massExponent: 23 },
    vol: { volValue: 6.083, volExponent: 10 },
    density: 5.4291,
    gravity: 3.7,
    escape: 4250,
    meanRadius: 2439.4,
    equaRadius: 2440.53,
    sideralOrbit: 87.969,
    sideralRotation: 1407.6,
    discoveredBy: "",
    discoveryDate: "",
    bodyType: "Planet",
    axialTilt: 0.034,
    avgTemp: 0,
    moons: 0,
  },
  venus: {
    englishName: "Venus",
    semimajorAxis: 108208475,
    perihelion: 107477000,
    aphelion: 108939000,
    eccentricity: 0.0068,
    inclination: 3.39,
    mass: { massValue: 4.86747, massExponent: 24 },
    vol: { volValue: 9.2843, volExponent: 11 },
    density: 5.243,
    gravity: 8.87,
    escape: 10360,
    meanRadius: 6051.8,
    equaRadius: 6051.8,
    sideralOrbit: 224.701,
    sideralRotation: -5832.5,
    discoveredBy: "",
    discoveryDate: "",
    bodyType: "Planet",
    axialTilt: 177.36,
    avgTemp: 737,
    moons: 0,
  },
  earth: {
    englishName: "Earth",
    semimajorAxis: 149598023,
    perihelion: 147105000,
    aphelion: 152098000,
    eccentricity: 0.0167,
    inclination: 0,
    mass: { massValue: 5.97237, massExponent: 24 },
    vol: { volValue: 1.08321, volExponent: 12 },
    density: 5.5136,
    gravity: 9.8,
    escape: 11190,
    meanRadius: 6371.0084,
    equaRadius: 6378.1366,
    sideralOrbit: 365.256,
    sideralRotation: 23.9345,
    discoveredBy: "",
    discoveryDate: "",
    bodyType: "Planet",
    axialTilt: 23.44,
    avgTemp: 288,
    moons: 1,
  },
  mars: {
    englishName: "Mars",
    semimajorAxis: 227939200,
    perihelion: 206700000,
    aphelion: 249261000,
    eccentricity: 0.0934,
    inclination: 1.85,
    mass: { massValue: 6.41712, massExponent: 23 },
    vol: { volValue: 1.6318, volExponent: 11 },
    density: 3.9341,
    gravity: 3.71,
    escape: 5030,
    meanRadius: 3389.5,
    equaRadius: 3396.19,
    sideralOrbit: 686.98,
    sideralRotation: 24.6229,
    discoveredBy: "",
    discoveryDate: "",
    bodyType: "Planet",
    axialTilt: 25.19,
    avgTemp: 210,
    moons: 2,
  },
  jupiter: {
    englishName: "Jupiter",
    semimajorAxis: 778340821,
    perihelion: 740573600,
    aphelion: 816520800,
    eccentricity: 0.0484,
    inclination: 1.3,
    mass: { massValue: 1.89819, massExponent: 27 },
    vol: { volValue: 1.43128, volExponent: 15 },
    density: 1.3262,
    gravity: 24.79,
    escape: 59500,
    meanRadius: 69911,
    equaRadius: 71492,
    sideralOrbit: 4332.589,
    sideralRotation: 9.925,
    discoveredBy: "",
    discoveryDate: "",
    bodyType: "Planet",
    axialTilt: 3.13,
    avgTemp: 165,
    moons: 95,
  },
  saturn: {
    englishName: "Saturn",
    semimajorAxis: 1426666422,
    perihelion: 1353572956,
    aphelion: 1509822926,
    eccentricity: 0.052,
    inclination: 2.49,
    mass: { massValue: 5.68336, massExponent: 26 },
    vol: { volValue: 8.2713, volExponent: 14 },
    density: 0.6871,
    gravity: 10.44,
    escape: 35500,
    meanRadius: 58232,
    equaRadius: 60268,
    sideralOrbit: 10759.22,
    sideralRotation: 10.656,
    discoveredBy: "",
    discoveryDate: "",
    bodyType: "Planet",
    axialTilt: 26.73,
    avgTemp: 134,
    moons: 146,
  },
  uranus: {
    englishName: "Uranus",
    semimajorAxis: 2870658186,
    perihelion: 2734998229,
    aphelion: 3006318143,
    eccentricity: 0.0457,
    inclination: 0.772,
    mass: { massValue: 8.68127, massExponent: 25 },
    vol: { volValue: 6.833, volExponent: 13 },
    density: 1.27,
    gravity: 8.87,
    escape: 21380,
    meanRadius: 25362,
    equaRadius: 25559,
    sideralOrbit: 30685.4,
    sideralRotation: -17.24,
    discoveredBy: "William Herschel",
    discoveryDate: "13/03/1781",
    bodyType: "Planet",
    axialTilt: 97.77,
    avgTemp: 76,
    moons: 28,
  },
  neptune: {
    englishName: "Neptune",
    semimajorAxis: 4498396441,
    perihelion: 4459753056,
    aphelion: 4537039826,
    eccentricity: 0.0113,
    inclination: 1.77,
    mass: { massValue: 1.02413, massExponent: 26 },
    vol: { volValue: 6.254, volExponent: 13 },
    density: 1.638,
    gravity: 11.15,
    escape: 23350,
    meanRadius: 24622,
    equaRadius: 24764,
    sideralOrbit: 60189,
    sideralRotation: 16.11,
    discoveredBy: "Urbain Le Verrier, John Couch Adams, Johann Galle",
    discoveryDate: "23/09/1846",
    bodyType: "Planet",
    axialTilt: 28.32,
    avgTemp: 55,
    moons: 16,
  },
};

let PLANETS = {};

async function fetchPlanets() {
  const headers = {};
  if (CONFIG.PLANETS_KEY) headers.Authorization = `Bearer ${CONFIG.PLANETS_KEY}`;

  const res = await fetch(CONFIG.PLANETS_URL, { headers });
  if (!res.ok) throw new Error(`Planets API error (HTTP ${res.status})`);
  const data = await res.json();
  const bodies = data.bodies || data;
  if (!Array.isArray(bodies) || !bodies.length) throw new Error("Empty planets response");

  // نحول شكل الرد لقاموس بمفاتيح موحدة
  const map = {};
  bodies.forEach((b) => {
    const id = API_ID[b.id] || b.id;
    if (PLANET_ORDER.includes(id)) map[id] = b;
  });
  return map;
}

async function loadPlanets() {
  let live = true;
  try {
    PLANETS = await fetchPlanets();
  } catch (e) {
    // الموقع بقى محتاج مفتاح مجاني، فبنكمل بالبيانات المحفوظة
    PLANETS = PLANET_FALLBACK;
    live = false;
  }

  renderPlanetCards();
  renderPlanetDetail(PLANET_ORDER[2]); // نبدأ بكوكب الأرض
  renderComparisonTable();
  $("planets-note").classList.toggle("hidden", live);
}

function renderPlanetCards() {
  document.querySelectorAll(".planet-card").forEach((card) => {
    const id = card.dataset.planetId;
    const p = PLANETS[id];
    const ui = PLANET_UI[id];
    if (!p || !ui) return;

    // المسافة بالوحدة الفلكية (AU)
    const au = (p.semimajorAxis / AU_IN_KM).toFixed(2);
    const pEl = card.querySelector("p");
    if (pEl) pEl.textContent = `${au} AU`;

    card.addEventListener("click", () => {
      document.querySelectorAll(".planet-card").forEach((c) => c.classList.remove("active"));
      card.classList.add("active");
      renderPlanetDetail(id);
      if (window.innerWidth < 1280) {
        $("planet-detail-name").scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  });
}

// عدد الأقمار: الـ API بيرجع قائمة أسماء، والنسخة المحفوظة رقم
function moonCount(p) {
  if (Array.isArray(p.moons)) return p.moons.length;
  return p.moons ?? 0;
}

function renderPlanetDetail(id) {
  const p = PLANETS[id];
  const ui = PLANET_UI[id];
  if (!p || !ui) return;

  $("planet-detail-image").src = ui.image;
  $("planet-detail-image").alt = p.englishName;
  $("planet-detail-name").textContent = p.englishName;
  $("planet-detail-description").textContent = ui.description;

  $("planet-distance").textContent = km(p.semimajorAxis);
  $("planet-radius").textContent = `${num(p.meanRadius, 0)} km`;
  $("planet-mass").textContent = sci(p.mass?.massValue, p.mass?.massExponent, "kg");
  $("planet-density").textContent = `${num(p.density, 2)} g/cm³`;
  $("planet-orbital-period").textContent =
    p.sideralOrbit >= 700 ? `${num(p.sideralOrbit / 365.25, 1)} years` : `${num(p.sideralOrbit, 1)} days`;
  $("planet-rotation").textContent =
    `${num(Math.abs(p.sideralRotation), 1)} hours${p.sideralRotation < 0 ? " (retrograde)" : ""}`;
  $("planet-moons").textContent = moonCount(p);
  $("planet-gravity").textContent = `${num(p.gravity, 2)} m/s²`;

  $("planet-discoverer").textContent = p.discoveredBy || "Known since antiquity";
  $("planet-discovery-date").textContent = p.discoveryDate || "Ancient";
  $("planet-body-type").textContent = p.bodyType || "Planet";
  $("planet-volume").textContent = sci(p.vol?.volValue, p.vol?.volExponent, "m³");

  $("planet-perihelion").textContent = km(p.perihelion);
  $("planet-aphelion").textContent = km(p.aphelion);
  $("planet-eccentricity").textContent = num(p.eccentricity, 4);
  $("planet-inclination").textContent = `${num(p.inclination, 2)}°`;
  $("planet-axial-tilt").textContent = `${num(p.axialTilt, 2)}°`;
  // الـ API بيرجع الحرارة بالكلفن، فبنحولها لسيليزيوس
  $("planet-temp").textContent = p.avgTemp ? `${num(p.avgTemp - 273.15, 0)}°C` : "N/A";
  $("planet-escape").textContent = `${num(p.escape / 1000, 1)} km/s`;

  $("planet-facts").innerHTML = ui.facts
    .map(
      (f) => `<li class="flex items-start">
        <i class="fas fa-check text-green-400 mt-1 mr-2"></i>
        <span class="text-slate-300">${esc(f)}</span>
      </li>`,
    )
    .join("");

  document.querySelectorAll(".planet-card").forEach((c) => {
    c.classList.toggle("active", c.dataset.planetId === id);
  });
}

function renderComparisonTable() {
  const tbody = $("planet-comparison-tbody");
  const rows = PLANET_ORDER.filter((id) => PLANETS[id])
    .map((id) => {
      const p = PLANETS[id];
      const ui = PLANET_UI[id];
      const au = (p.semimajorAxis / AU_IN_KM).toFixed(2);
      const diameter = num(p.equaRadius * 2, 0);
      const massEarth = num((p.mass.massValue * 10 ** p.mass.massExponent) / 5.97237e24, 2);
      const orbit =
        p.sideralOrbit >= 700 ? `${num(p.sideralOrbit / 365.25, 1)} years` : `${num(p.sideralOrbit, 0)} days`;
      const moons = moonCount(p);

      return `<tr class="hover:bg-slate-800/30 transition-colors">
        <td class="px-4 md:px-6 py-3 md:py-4 sticky left-0 bg-slate-800 z-10">
          <div class="flex items-center space-x-2 md:space-x-3">
            <div class="w-6 h-6 md:w-8 md:h-8 rounded-full flex-shrink-0" style="background-color: ${ui.color}"></div>
            <span class="font-semibold text-sm md:text-base whitespace-nowrap">${esc(p.englishName)}</span>
          </div>
        </td>
        <td class="px-4 md:px-6 py-3 md:py-4 text-slate-300 text-sm md:text-base whitespace-nowrap">${au}</td>
        <td class="px-4 md:px-6 py-3 md:py-4 text-slate-300 text-sm md:text-base whitespace-nowrap">${diameter}</td>
        <td class="px-4 md:px-6 py-3 md:py-4 text-slate-300 text-sm md:text-base whitespace-nowrap">${massEarth}</td>
        <td class="px-4 md:px-6 py-3 md:py-4 text-slate-300 text-sm md:text-base whitespace-nowrap">${orbit}</td>
        <td class="px-4 md:px-6 py-3 md:py-4 text-slate-300 text-sm md:text-base whitespace-nowrap">${moons}</td>
        <td class="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap">
          <span class="px-2 py-1 rounded text-xs ${ui.badge}">${esc(ui.type)}</span>
        </td>
      </tr>`;
    })
    .join("");

  tbody.innerHTML = rows;
}

/* ------------------------------------------------------------
   7) البداية
   ------------------------------------------------------------ */
document.addEventListener("DOMContentLoaded", () => {
  initNav();
  initSidebar();
  initApodControls();

  // السكشن الظاهر أول ما الصفحة تفتح (أو اللي في اللينك بعد #)
  const fromHash = location.hash.replace("#", "");
  const sections = ["today-in-space", "launches", "planets"];
  showSection(sections.includes(fromHash) ? fromHash : "today-in-space", false);

  // تحميل التلاتة مع بعض
  loadApod(null);
  loadLaunches();
  loadPlanets();

  // إغلاق نافذة التفاصيل بالضغط على الخلفية أو Esc
  $("launch-modal").addEventListener("click", (e) => {
    if (e.target.id === "launch-modal") closeLaunchModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeLaunchModal();
  });
});
