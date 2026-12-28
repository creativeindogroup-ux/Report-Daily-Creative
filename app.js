/* Daily Report Creative Indogroup — v2
   Tampilan di GitHub Pages, data di Google Sheets (lewat Apps Script).
   Login Gmail sekali, perangkat diingat 90 hari. */

// config.js selalu diambil versi terbaru (tanpa cache browser)
const CFG = await import("./config.js?v=" + Date.now()).then(m => ({ ok: true, ...m })).catch(e => ({ ok: false, err: String(e && e.message || e) }));
const SCRIPT_URL = String(CFG.SCRIPT_URL || "").trim();
const GOOGLE_CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "").trim();

/* ---------------- konstanta ---------------- */
const BRANDS = [["OLV","Batik Oliver"],["KNG","Kenangan Fashion"],["77","Batik 77"],["MTR","Batik Menteri"],["IDN","Batik Indonesia"],["RS","Batik Rama Shinta"],["TKS","Batik Taksaka"]];
const BRAND_ALIAS = [["OLV", /oliver|^olv$/], ["KNG", /kenangan|^kng$/], ["77", /^(batik\s*)?77$/], ["MTR", /menteri|^mtr$/], ["IDN", /indonesia|indo\s*group|^idn$/], ["RS", /rama\s*shinta|ramashinta|^rs$/], ["TKS", /taksaka|^tks$/]];
const STATUS = ["Cuti","Izin","Sakit","Alpha"];
const CODES = BRANDS.map(b => b[0]);
const BNAME = Object.fromEntries(BRANDS);
const CAMP = ["Banner Marketplace","Sticker Live","Katalog Watermark","Thumbnail Live"];
const JABATAN = ["Content Creator","Desain Grafis","Admin","HR","Content Director","Manajer Live dan Video"];
const ROLE_ORDER = { cc: 0, dg: 1, admin: 2, sup: 3 };
const ROLE_LABEL = { cc: "Content Creator", dg: "Desain Grafis", admin: "Admin", sup: "Pengawas" };
const LSTAT = { acc: "Disetujui", pending: "Menunggu ACC", tolak: "Ditolak" };
const UNIT = { cc: "video", dg: "desain", admin: "upload" };
const HARI = ["Minggu","Senin","Selasa","Rabu","Kamis","Jumat","Sabtu"];
const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const POLL_MS = 30000, AUTOSAVE_MS = 1500, SERVER_VER = "v2.4";

/* ---------------- util ---------------- */
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const ds = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const pd = s => { const [a, b, c] = s.split("-").map(Number); return new Date(a, b - 1, c); };
const add = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
const monday = s => add(s, -((pd(s).getDay() + 6) % 7));
const longDate = s => { const d = pd(s); return HARI[d.getDay()] + ", " + d.getDate() + " " + BULAN[d.getMonth()] + " " + d.getFullYear(); };
const shortD = s => pd(s).getDate() + " " + BULAN[pd(s).getMonth()].slice(0, 3);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = n => (Math.round(n * 10) / 10).toString().replace(".", ",");
const low = s => String(s || "").trim().toLowerCase();
const TODAY = ds(new Date());
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { } }
};

/* ---------------- state ---------------- */
const S = {
  month: TODAY.slice(0, 7), sel: TODAY, view: ls.get("view") || "", brandF: ls.get("brandF") || "", brandSel: {},
  ccs: [], entries: {}, targets: {}, photos: {}, email: "", isAdmin: false, me: "",
  ready: false, pending: {}, pendingT: {}, teamDirty: 0, seq: 0, sheetUrl: "", armed: null,
  absen: {}, pendingA: {}, photosBig: {}
};
let SESSION = ls.get("sess") || "";

function toast(m, ms) { const t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms || 2600); }
const ccById = id => S.ccs.find(c => c.id === id);
/** cc / dg / admin mengisi report; sup = pengawas (HR, Content Director, Manajer, lainnya) hanya memantau */
const roleOf = c => { const j = String(c && c.jabatan || "").trim(); return !j || /creator|^cc$/i.test(j) ? "cc" : /desain|design|graf/i.test(j) ? "dg" : /^admin/i.test(j) ? "admin" : "sup"; };
const teamSort = (a, b) => (ROLE_ORDER[roleOf(a)] - ROLE_ORDER[roleOf(b)]) || a.name.localeCompare(b.name, "id", { sensitivity: "base" });
/** anggota yang wajib mengisi report (tanpa pengawas) */
const workers = () => S.ccs.filter(c => roleOf(c) !== "sup");
/** lembur hanya dihitung kalau sudah disetujui */
const lstat = e => +e.lembur > 0 ? (e.lemburStatus || "acc") : "";
const otA = e => lstat(e) === "acc" ? +e.lembur || 0 : 0;
const sumOt = arr => arr.reduce((a, e) => a + otA(e), 0);
const sumPend = arr => arr.reduce((a, e) => a + (lstat(e) === "pending" ? +e.lembur || 0 : 0), 0);
const brandCode = t => { const x = String(t || "").trim(); if (!x) return ""; if (CODES.includes(x.toUpperCase())) return x.toUpperCase(); const lo = x.toLowerCase().replace(/\s+/g, " "); const h = BRAND_ALIAS.find(a => a[1].test(lo) || a[1].test(lo.replace(/^batik\s+/, ""))); return h ? h[0] : ""; };
const brandList = v => { const o = []; String(v || "").split(/[,\/;+|\n]/).map(brandCode).forEach(b => { if (b && !o.includes(b)) o.push(b); }); return o.sort((a, b) => CODES.indexOf(a) - CODES.indexOf(b)); };
/** brand yang boleh diisi: Desain Grafis bebas 7 brand, yang lain sesuai pengaturan atasan (kosong = semua) */
const brandsOf = c => { if (roleOf(c) === "dg") return CODES.slice(); const l = brandList(c && c.brand); return l.length ? l : CODES.slice(); };
const assignedOf = c => brandList(c && c.brand);
const canEdit = id => S.isAdmin || (!!id && id === S.me);
const ekey = (cc, d, b) => cc + "_" + d + "_" + b;
const tgt = (cc, b, wk) => +(S.targets[cc + "_" + b + "_" + wk]?.target) || 0;
const absOf = (cc, d) => S.absen[cc + "_" + d] || null;
/** jumlah hari Cuti/Izin/Sakit (Senin–Sabtu) dalam satu minggu: mengurangi target */
const offDays = (cc, wk) => { let n = 0; for (let i = 0; i < 6; i++) { const a = absOf(cc, add(wk, i)); if (a && a.status !== "Alpha") n++; } return n; };
/** target efektif = target × hari kerja tersisa / 6 */
/** konten tetap terjadwal saat cuti/izin/sakit, jadi target tidak dipotong */
const tgtEff = (cc, b, wk) => tgt(cc, b, wk);
const initials = n => String(n || "?").replace(/^\s*\d+\s*[-.]\s*/, "").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
/* ---------- RENTANG REKAP (Harian / Mingguan / Bulanan / Custom) ----------
   Hanya mengubah angka rekap di layar. Kalender & Export Excel tetap per bulan. */
const RK0 = (() => { try { return JSON.parse(localStorage.getItem("rk") || "{}") || {}; } catch (e) { return {}; } })();
const RK = { mode: ["day", "week", "month", "custom"].includes(RK0.mode) ? RK0.mode : "month", anchor: TODAY, cs: RK0.cs || "", ce: RK0.ce || "" };
const saveRK = () => { try { localStorage.setItem("rk", JSON.stringify({ mode: RK.mode, cs: RK.cs, ce: RK.ce })); } catch (e) {} };
function rekap() {
  const fmtR = (a, b) => a === b ? longDate(a) : `${shortD(a)} – ${shortD(b)} ${b.slice(0, 4)}`;
  if (RK.mode === "day") { const d = RK.anchor; return { first: d, last: d, label: longDate(d), word: d === TODAY ? "hari ini" : "hari itu" }; }
  if (RK.mode === "week") { const a = monday(RK.anchor), b = add(a, 6); return { first: a, last: b, label: "Minggu " + fmtR(a, b), word: TODAY >= a && TODAY <= b ? "minggu ini" : "minggu itu" }; }
  if (RK.mode === "custom" && RK.cs && RK.ce) return { first: RK.cs, last: RK.ce, label: fmtR(RK.cs, RK.ce), word: "periode ini" };
  const { first, last } = range(), [y, m] = S.month.split("-").map(Number);
  return { first, last, label: BULAN[m - 1] + " " + y, word: TODAY.slice(0, 7) === S.month ? "bulan ini" : "bulan itu", month: true };
}
function range() { const [y, m] = S.month.split("-").map(Number); const first = S.month + "-01", last = ds(new Date(y, m, 0)); return { first, last, start: monday(first), end: add(monday(last), 6) }; }
const curWeek = () => monday(S.sel.startsWith(S.month) ? S.sel : (TODAY.startsWith(S.month) ? TODAY : S.month + "-01"));
function curBrand() {
  const c = ccById(S.view); if (!c) return "";
  const bs = brandsOf(c); if (bs.length === 1) return bs[0];
  const b = S.brandSel[S.view];
  if (b === "" || bs.includes(b)) return b;
  if (roleOf(c) === "dg") return assignedOf(c)[0] || "";
  return bs[0];
}
/** filter aktif: halaman orang → orang + brand tab; beranda → filter brand */
const scope = () => S.view ? { cc: S.view, brand: curBrand() } : { cc: "", brand: S.brandF };
const inScope = (e, sc) => ccById(e.cc) && (!sc.cc || e.cc === sc.cc) && (!sc.brand || e.brand === sc.brand);
function ents(from, to, sc = scope()) { return Object.values(S.entries).filter(e => e.date >= from && e.date <= to && inScope(e, sc)); }
const sum = (arr, k) => arr.reduce((a, e) => a + (+e[k] || 0), 0);
/** file data = link Google Docs / Spreadsheet / Slides */
const FILE_RE = /docs\.google\.com\/(document|spreadsheets|presentation)\//i;
const countFiles = links => (links || []).filter(l => FILE_RE.test(l)).length;
const filesOf = e => e.files === undefined || e.files === "" || e.files === null ? countFiles(e.links) : +e.files || 0;
const sumFiles = arr => arr.reduce((a, e) => a + filesOf(e), 0);
/** target harian/mingguan untuk filter aktif */
function scopeTarget(wk, sc = scope()) {
  if (sc.cc) { const c = ccById(sc.cc); return (sc.brand ? [sc.brand] : brandsOf(c)).reduce((a, b) => a + tgtEff(c.id, b, wk), 0); }
  return workers().reduce((a, c) => a + brandsOf(c).filter(b => !sc.brand || b === sc.brand).reduce((x, b) => x + tgtEff(c.id, b, wk), 0), 0);
}
/** brand yang ditampilkan di kartu rekap: DG = brand utama + brand yang ada isian/target */
function homeBrands(c) {
  if (roleOf(c) !== "dg") return brandsOf(c);
  const { start, end } = range(), R = rekap(), wk = curWeek(), set = new Set(assignedOf(c));
  Object.values(S.entries).forEach(e => { if (e.cc === c.id && ((e.date >= start && e.date <= end) || (e.date >= R.first && e.date <= R.last))) set.add(e.brand); });
  CODES.forEach(b => { if (tgt(c.id, b, wk)) set.add(b); });
  return CODES.filter(b => set.has(b));
}
const membersInScope = () => workers().filter(c => !S.brandF || homeBrands(c).includes(S.brandF) || (roleOf(c) === "dg" && !homeBrands(c).length));
const absCount = (cc, from, to) => { const o = { Cuti: 0, Izin: 0, Sakit: 0, Alpha: 0 }; Object.values(S.absen).forEach(a => { if (a.cc === cc && a.date >= from && a.date <= to && o[a.status] !== undefined) o[a.status]++; }); return o; };
const absShort = o => STATUS.filter(k => o[k]).map(k => k[0] + o[k]).join(" · ");

/* ---------------- bar rentang rekap ---------------- */
let rkView = "", rkPick = "";   // bulan yang tampil di pemilih custom, tanggal awal yang sudah diklik
function renderRange() {
  const bar = $("rkBar"); if (!bar) return;
  bar.hidden = !S.ready;
  bar.querySelectorAll("[data-rk]").forEach(b => b.setAttribute("aria-pressed", b.dataset.rk === RK.mode ? "true" : "false"));
  const R = rekap();
  $("rkDate").title = "Rentang ini hanya untuk angka rekap. Kalender & Export Excel tetap per bulan.";
  $("rkDate").innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg><span>${esc(RK.mode === "custom" && !(RK.cs && RK.ce) ? "Pilih tanggal…" : R.label)}</span>`;
  $("rkPrev").hidden = $("rkNext").hidden = RK.mode === "custom";
  if (!$("rkPop").hidden) renderRkPop();
}
function renderRkPop() {
  if (!rkView) rkView = (RK.cs || TODAY).slice(0, 7);
  const [y, m] = rkView.split("-").map(Number), next = ds(new Date(y, m, 1)).slice(0, 7);
  const a = rkPick || RK.cs, b = rkPick ? "" : RK.ce;
  const month = ym => {
    const [yy, mm] = ym.split("-").map(Number), first = ym + "-01", last = ds(new Date(yy, mm, 0));
    let h = `<div class="rkm"><b>${BULAN[mm - 1]} ${yy}</b><div class="rkgrid">` + ["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map(x => `<span class="h">${x}</span>`).join("");
    for (let d = monday(first); d <= add(monday(last), 6); d = add(d, 1)) {
      const out = d < first || d > last, cls = [out && "out", a && b && d > a && d < b && "mid", (d === a || d === b) && "end", d === TODAY && "tdy"].filter(Boolean).join(" ");
      h += out ? `<span class="${cls}">${pd(d).getDate()}</span>` : `<button type="button" class="${cls}" data-rkd="${d}">${pd(d).getDate()}</button>`;
    }
    return h + "</div></div>";
  };
  $("rkMonths").innerHTML = month(rkView) + month(next);
  $("rkHint").textContent = rkPick ? `Mulai ${longDate(rkPick)} · klik tanggal akhir` : "Klik tanggal awal, lalu tanggal akhir.";
}
function setRange(mode, extra = {}) {
  Object.assign(RK, { mode }, extra);
  if (mode === "month" && extra.anchor) S.month = extra.anchor.slice(0, 7);
  saveRK(); renderAll(); renderRange(); refresh();
}
function toggleRkPop(open) {
  const p = $("rkPop"), on = open === undefined ? p.hidden : open;
  p.hidden = !on; $("rkDate").setAttribute("aria-expanded", on ? "true" : "false");
  if (on) { rkPick = ""; rkView = (RK.cs || TODAY).slice(0, 7); if (RK.mode !== "custom") rkView = add(TODAY.slice(0, 7) + "-01", -1).slice(0, 7); renderRkPop(); }
}
$("rkBar").addEventListener("click", e => {
  const m = e.target.closest("[data-rk]");
  if (m) {
    const mode = m.dataset.rk;
    if (mode === "custom") { if (RK.mode !== "custom" || !(RK.cs && RK.ce)) RK.mode = "custom"; saveRK(); renderRange(); toggleRkPop(true); if (RK.cs && RK.ce) { renderAll(); refresh(); } return; }
    toggleRkPop(false); setRange(mode, { anchor: mode === "month" ? S.month + "-01" : TODAY }); return;
  }
  if (e.target.closest("#rkDate")) { e.stopPropagation(); toggleRkPop(); return; }
  if (e.target.closest("#rkPrev, #rkNext")) {
    const dir = e.target.closest("#rkNext") ? 1 : -1;
    if (RK.mode === "day") { let d = add(RK.anchor, dir); if (pd(d).getDay() === 0) d = add(d, dir); setRange("day", { anchor: d }); }
    else if (RK.mode === "week") setRange("week", { anchor: add(monday(RK.anchor), 7 * dir) });
    else { const [y, mm] = S.month.split("-").map(Number); setRange("month", { anchor: ds(new Date(y, mm - 1 + dir, 1)) }); }
    return;
  }
  const nav = e.target.closest("[data-rkm]");
  if (nav) { const [y, mm] = rkView.split("-").map(Number); rkView = ds(new Date(y, mm - 1 + +nav.dataset.rkm, 1)).slice(0, 7); renderRkPop(); return; }
  const pre = e.target.closest("[data-rkp]");
  if (pre) {
    const k = pre.dataset.rkp, [y, mm] = TODAY.split("-").map(Number);
    const r = k === "today" ? [TODAY, TODAY] : k === "lastm" ? [ds(new Date(y, mm - 2, 1)), ds(new Date(y, mm - 1, 0))] : [add(TODAY, -(+k - 1)), TODAY];
    toggleRkPop(false); setRange("custom", { cs: r[0], ce: r[1] }); return;
  }
  const d = e.target.closest("[data-rkd]");
  if (d) {
    const v = d.dataset.rkd;
    if (!rkPick) { rkPick = v; renderRkPop(); return; }
    const [a, b] = rkPick <= v ? [rkPick, v] : [v, rkPick]; rkPick = "";
    toggleRkPop(false); setRange("custom", { cs: a, ce: b });
  }
});
// composedPath: tetap mengenali klik di dalam popup walau isinya baru saja digambar ulang
const inside = (e, ...els) => { const p = e.composedPath(); return els.some(el => el && p.includes(el)); };
document.addEventListener("click", e => { if (!$("rkPop").hidden && !inside(e, $("rkPop"), $("rkDate"), document.querySelector("[data-rk=custom]"))) toggleRkPop(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("rkPop").hidden) { toggleRkPop(false); $("rkDate").focus(); } });

/* ---------------- background pilihan sendiri (disimpan di perangkat ini) ---------------- */
const BGS = [
  { id: "abu", name: "Abu 3D", src: "bg/abu.jpg", t: "bg/t_abu.jpg" },
  { id: "hitam", name: "Hitam", src: "bg/hitam.jpg", t: "bg/t_hitam.jpg" },
  { id: "polos", name: "Putih", src: "bg/polos.jpg", t: "bg/t_polos.jpg" },
  { id: "langit", name: "Langit malam", src: "bg/langit.jpg", t: "bg/t_langit.jpg" },
  { id: "batik", name: "Batik", src: "bg/batik.png", t: "bg/t_batik.jpg", tile: "327px 328px" }
];
function applyBg() {
  const id = ls.get("bg") || "", root = document.documentElement.style;
  const none = !id || (id === "custom" && !ls.get("bgCustom"));
  document.documentElement.classList.toggle("userbg", !none);
  if (none) { ["--bgimg", "--bgsize", "--bgrepeat"].forEach(k => root.removeProperty(k)); return; }
  let src, tile = "";
  if (id === "custom" && ls.get("bgCustom")) src = ls.get("bgCustom");
  else { const b = BGS.find(x => x.id === id) || BGS[0]; src = b.src; tile = b.tile || ""; }
  root.setProperty("--bgimg", `url("${src}")`);
  root.setProperty("--bgsize", tile || "cover");
  root.setProperty("--bgrepeat", tile ? "repeat" : "no-repeat");
}
function renderBgPop() {
  const cur = ls.get("bg") || "", custom = ls.get("bgCustom");
  $("bgGrid").innerHTML = `<button type="button" class="bgopt" data-bg="" aria-pressed="${!cur}"><span class="up" aria-hidden="true">✦</span><span>Bawaan tema</span></button>` + BGS.map(b => `<button type="button" class="bgopt" data-bg="${b.id}" aria-pressed="${cur === b.id}"><img src="${b.t}" alt=""><span>${b.name}</span></button>`).join("")
    + (custom ? `<button type="button" class="bgopt" data-bg="custom" aria-pressed="${cur === "custom"}"><img src="${custom}" alt=""><span>Foto saya</span></button>` : "")
    + `<button type="button" class="bgopt" data-bg="upload"><span class="up" aria-hidden="true">+</span><span>${custom ? "Ganti foto" : "Upload foto"}</span></button>`;
}
function toggleBgPop(open) {
  const p = $("bgPop"), on = open === undefined ? p.hidden : open;
  if (on) renderBgPop();
  p.hidden = !on; $("bgBtn").setAttribute("aria-expanded", on ? "true" : "false");
}
applyBg();
$("bgBtn").addEventListener("click", e => { e.stopPropagation(); toggleBgPop(); });
document.addEventListener("click", e => { if (!$("bgPop").hidden && !e.composedPath().includes($("bgPop"))) toggleBgPop(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("bgPop").hidden) { toggleBgPop(false); $("bgBtn").focus(); } });
$("bgGrid").addEventListener("click", e => {
  const b = e.target.closest("[data-bg]"); if (!b) return;
  if (b.dataset.bg === "upload") { $("bgIn").value = ""; $("bgIn").click(); return; }
  if (b.dataset.bg) ls.set("bg", b.dataset.bg); else localStorage.removeItem("bg");
  applyBg(); renderBgPop();
});
$("bgIn").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  try {
    const img = await loadImage(f), k = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement("canvas"); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    let url = cv.toDataURL("image/jpeg", 0.82);
    if (url.length > 2.5e6) url = cv.toDataURL("image/jpeg", 0.6);
    localStorage.setItem("bgCustom", url); localStorage.setItem("bg", "custom");
    applyBg(); renderBgPop(); toast("Background diganti");
  } catch (err) { toast("Foto tidak bisa dipakai. Coba foto lain yang lebih kecil.", 4000); }
});

/* ---------------- foto ---------------- */
function ava(c, cls = "") {
  const p = c && S.photos[c.id];
  return `<span class="ava ${cls}">${p ? `<img src="${p}" alt="">` : esc(initials(c && c.name))}</span>`;
}
async function syncPhotos() {
  const need = [];
  [...S.ccs, { id: "__cover", photoVer: S.coverVer }].forEach(c => {
    if (!c.photoVer) { delete S.photos[c.id]; return; }
    let cached = null; try { cached = JSON.parse(ls.get("ph_" + c.id) || "null"); } catch (e) { }
    if (cached && cached.v === c.photoVer) { S.photos[c.id] = cached.data; if (cached.big) S.photosBig[c.id] = cached.big; } else need.push(c.id);
  });
  if (!need.length) return;
  try {
    const r = await api("photos", { ids: need });
    Object.entries(r.photos || {}).forEach(([id, p]) => { if (p.data) { S.photos[id] = p.data; if (p.big) S.photosBig[id] = p.big; ls.set("ph_" + id, JSON.stringify({ v: p.v, data: p.data, big: p.big || "" })); } });
    renderAll();
  } catch (e) { }
}
function loadImage(file) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(file); const img = new Image(); img.onload = () => { URL.revokeObjectURL(url); res(img); }; img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("img")); }; img.src = url; });
}
/* editor foto: geser, zoom (slider / scroll / cubit), putar */
const CROP = { img: null, cc: "", zoom: 1, x: 0, y: 0, ptrs: new Map(), pinch: 0, w: 560, h: 560 };
const VP = 560;   // lebar area kerja
function cropBase() { const i = CROP.img; return Math.max(CROP.w / i.width, CROP.h / i.height); }
function cropClamp() {
  const i = CROP.img, sc = cropBase() * CROP.zoom, mx = Math.max(0, (i.width * sc - CROP.w) / 2), my = Math.max(0, (i.height * sc - CROP.h) / 2);
  CROP.x = Math.min(mx, Math.max(-mx, CROP.x)); CROP.y = Math.min(my, Math.max(-my, CROP.y));
}
function cropDraw(ctx, W, H, overlay) {
  const i = CROP.img, k = W / CROP.w, sc = cropBase() * CROP.zoom * k, w = i.width * sc, h = i.height * sc;
  ctx.fillStyle = "#c6cee8"; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(i, W / 2 + CROP.x * k - w / 2, H / 2 + CROP.y * k - h / 2, w, h);
  if (overlay) {
    // garis bantu sepertiga
    ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1.5; ctx.beginPath();
    [1, 2].forEach(n => { ctx.moveTo(W * n / 3, 0); ctx.lineTo(W * n / 3, H); ctx.moveTo(0, H * n / 3); ctx.lineTo(W, H * n / 3); });
    ctx.stroke();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
  }
}
function cropRender() { cropClamp(); cropDraw($("cropCv").getContext("2d"), CROP.w, CROP.h, true); $("cropZoom").value = CROP.zoom; }
function cropExport(W, q) { const H = Math.round(W * CROP.h / CROP.w), cv = document.createElement("canvas"); cv.width = W; cv.height = H; cropDraw(cv.getContext("2d"), W, H, false); return cv.toDataURL("image/jpeg", q); }
function fitJpeg(size, limit, q = 0.88) { let out; do { out = cropExport(size, q); q -= 0.08; if (q < 0.5) { size = Math.round(size * 0.85); q = 0.82; } } while (out.length > limit && size > 80); return out; }
async function openCropper(cc, file) {
  if (!file || !/^image\//.test(file.type)) { toast("Pilih file gambar (JPG/PNG)"); return; }
  try { CROP.img = await loadImage(file); } catch (e) { toast("Gambar tidak bisa dibuka, coba file JPG/PNG lain"); return; }
  CROP.cc = cc; CROP.zoom = 1; CROP.x = 0; CROP.y = 0; CROP.ptrs.clear();
  const isCover = cc === "__cover"; CROP.w = VP; CROP.h = isCover ? Math.round(VP * 3 / 7) : VP;
  const cv = $("cropCv"); cv.width = CROP.w; cv.height = CROP.h; cv.classList.toggle("wide", isCover);
  const c = ccById(cc); $("cropTitle").textContent = isCover ? "Atur cover beranda (7:3)" : "Atur foto" + (c ? " " + c.name : "") + " (1:1)";
  $("cropModal").hidden = false; document.body.style.overflow = "hidden"; cropRender(); $("cropSave").focus();
}
function closeCropper() { $("cropModal").hidden = true; document.body.style.overflow = ""; CROP.img = null; }
function cropRotate() {
  const i = CROP.img, cv = document.createElement("canvas"); cv.width = i.height; cv.height = i.width;
  const cx = cv.getContext("2d"); cx.translate(cv.width / 2, cv.height / 2); cx.rotate(Math.PI / 2); cx.drawImage(i, -i.width / 2, -i.height / 2);
  CROP.img = cv; CROP.x = 0; CROP.y = 0; cropRender();
}
async function cropSave() {
  const cc = CROP.cc, btn = $("cropSave"); btn.disabled = true; btn.textContent = "Menyimpan…";
  try {
    const isCover = cc === "__cover";
    const thumb = fitJpeg(isCover ? 400 : 240, 47000), big = fitJpeg(isCover ? 1280 : 720, 190000), full = isCover ? "" : cropExport(1000, 0.88);
    const r = await api("savePhoto", { cc, thumb, big, full });
    if (isCover) S.coverVer = r.v;
    S.photos[cc] = thumb; S.photosBig[cc] = big; ls.set("ph_" + cc, JSON.stringify({ v: r.v, data: thumb, big }));
    const c = ccById(cc); if (c) c.photoVer = r.v;
    closeCropper(); renderAll(); toast(isCover ? "Cover tersimpan" : "Foto tersimpan");
  } catch (e) { toast(e && e.error === "forbidden" ? "Kamu hanya bisa mengganti fotomu sendiri" : "Foto gagal disimpan, coba lagi"); }
  finally { btn.disabled = false; btn.textContent = "Simpan foto"; }
}
function cropInit() {
  const cv = $("cropCv"), k = () => CROP.w / cv.getBoundingClientRect().width;
  cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); CROP.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); CROP.pinch = 0; });
  cv.addEventListener("pointermove", e => {
    if (!CROP.ptrs.has(e.pointerId) || !CROP.img) return;
    const prev = CROP.ptrs.get(e.pointerId); CROP.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (CROP.ptrs.size === 1) { CROP.x += (e.clientX - prev.x) * k(); CROP.y += (e.clientY - prev.y) * k(); }
    else if (CROP.ptrs.size === 2) {
      const [a, b] = [...CROP.ptrs.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (CROP.pinch) CROP.zoom = Math.min(4, Math.max(1, CROP.zoom * dist / CROP.pinch));
      CROP.pinch = dist;
    }
    cropRender();
  });
  const up = e => { CROP.ptrs.delete(e.pointerId); CROP.pinch = 0; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", e => { e.preventDefault(); CROP.zoom = Math.min(4, Math.max(1, CROP.zoom * Math.exp(-e.deltaY * 0.0015))); cropRender(); }, { passive: false });
  cv.addEventListener("keydown", e => {
    const st = 12; let used = true;
    if (e.key === "ArrowLeft") CROP.x -= st; else if (e.key === "ArrowRight") CROP.x += st; else if (e.key === "ArrowUp") CROP.y -= st; else if (e.key === "ArrowDown") CROP.y += st;
    else if (e.key === "+" || e.key === "=") CROP.zoom = Math.min(4, CROP.zoom * 1.08); else if (e.key === "-") CROP.zoom = Math.max(1, CROP.zoom / 1.08); else used = false;
    if (used) { e.preventDefault(); cropRender(); }
  });
  $("cropZoom").addEventListener("input", e => { CROP.zoom = +e.target.value; cropRender(); });
  $("cropRotate").addEventListener("click", cropRotate);
  $("cropCancel").addEventListener("click", closeCropper);
  $("cropSave").addEventListener("click", cropSave);
  $("cropModal").addEventListener("keydown", e => { if (e.key === "Escape") closeCropper(); });
  $("cropModal").addEventListener("click", e => { if (e.target === $("cropModal")) closeCropper(); });
}

/* ---------------- render: hero & nav ---------------- */
/** cincin capaian target minggu ini (semua orang / filter brand) */
function heroRing() {
  const wk = curWeek(), sc = { cc: "", brand: S.brandF }, v = sum(ents(wk, add(wk, 6), sc), "qty"), t = scopeTarget(wk, sc);
  const pct = t ? Math.min(100, Math.round(v / t * 100)) : 0, R = 34, C = 2 * Math.PI * R;
  return `<div class="ring" title="Capaian target minggu ini: ${v} dari ${t || "–"}"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${R}" class="rbg"/><circle cx="42" cy="42" r="${R}" class="rfg" stroke-dasharray="${C * pct / 100} ${C}"/></svg><b>${t ? pct + "%" : "–"}</b><span>target minggu ini</span></div>`;
}
const ICO = {
  video: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5M8.5 13h7M8.5 17h5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2.5"/></svg>'
};
function heroStats() {
  const R = rekap(), { first, last } = R, es = ents(first, last, { cc: "", brand: S.brandF }).filter(e => roleOf(ccById(e.cc)) !== "sup");
  const pend = S.isAdmin ? (S.lemburPending || []).length : 0;
  const card = (ico, title, v, unit, sub, href, btn, extra = "") => `<article class="fcard"><div class="fhead"><span class="fico">${ico}</span><div><h3>${title}</h3><p>${sub}</p></div>${extra}</div>
    <div class="fval"><b>${v}</b>${unit ? `<small>${unit}</small>` : ""}</div><a class="gbtn2" href="${href}">${btn}</a></article>`;
  return `<div class="featrow">${card(ICO.video, "Konten " + R.word, sum(es, "qty"), "konten", "Video, desain & upload seluruh tim", "#kalender", "Lihat kalender", heroRing())}
    ${card(ICO.file, "File data", sumFiles(es), "file", "Google Docs & Spreadsheet", "#brand", "Rekap brand")}
    ${card(ICO.clock, "Lembur disetujui", fmt(sumOt(es)), "jam", pend ? pend + " lembur menunggu ACC" : "Hanya lembur yang sudah di-ACC", pend ? "#otPanel" : "#rekap", pend ? "Cek ACC" : "Rekap nama")}</div>`;
}
/* sapaan sesuai jam + nama tanpa nomor urut */
function greetName() {
  const me = ccById(S.me);
  if (me) return me.name.replace(/^\s*\d+\s*[-.]\s*/, "");
  const u = (S.email || "").split("@")[0].replace(/[._\d]+/g, " ").trim();
  return u ? u[0].toUpperCase() + u.slice(1) : "";
}
function greeting() {
  const h = new Date().getHours(), w = h < 11 ? "pagi" : h < 15 ? "siang" : h < 18 ? "sore" : "malam", n = greetName();
  return `Selamat ${w}${n ? ", " + n : ""} 👋`;
}
/* sidebar: profil + pintasan bagian dashboard */
const RICO = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .7 3.3 2.6 3.8 5.5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  brand: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  ot: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  bg: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>'
};
function renderRail() {
  const r = $("rail"); if (!r) return;
  r.hidden = !S.ready; document.body.classList.toggle("has-rail", !!S.ready);
  if (!S.ready) return;
  const me = ccById(S.me), ph = me && (S.photosBig[me.id] || S.photos[me.id]), nm = greetName();
  const item = (k, label, attrs, on) => `<a class="ritem${on ? " on" : ""}" ${attrs} title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${RICO[k]}</svg><span>${label}</span></a>`;
  const html = `<button type="button" class="rmin" data-rmin aria-label="${document.body.classList.contains("rail-min") ? "Perbesar menu" : "Perkecil menu"}" title="Perkecil / perbesar menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><div class="rprof"><div class="rava">${ph ? `<img src="${ph}" alt="">` : `<span>${esc(initials(nm || "?"))}</span>`}</div>
      <div class="rhi"><small>${esc(greeting().replace(/,.*$/, "").replace(" 👋", ""))}</small><b>${esc(nm)}</b></div></div>
    <nav class="rlinks" aria-label="Bagian dashboard">
      ${item("home", "Beranda", 'href="#top" data-home', !S.view)}
      ${me && roleOf(me) !== "sup" ? item("me", "Report saya", `href="#top" data-open="${esc(me.id)}"`, S.view === me.id) : ""}
      ${item("people", "Rekap nama", 'href="#rekap" data-rgo="rekap"')}
      ${item("cal", "Kalender", 'href="#kalender"')}
      ${item("brand", "Rekap brand", 'href="#brand"')}
      ${S.isAdmin ? item("ot", "Lembur ACC", 'href="#otPanel" data-rgo="otPanel"') : ""}
      ${S.isAdmin ? item("set", "Pengaturan", 'href="#setBox" data-openset') : ""}
    </nav>
    <div class="rfoot">${item("bg", "Background", 'href="#" data-rbg')}${item("out", "Keluar", 'href="#" data-rout')}</div>`;
  if (r.dataset.h !== html) { r.innerHTML = html; r.dataset.h = html; }
}
try { if (localStorage.getItem("railMin") === "1") document.body.classList.add("rail-min"); } catch (e) {}
$("rail").addEventListener("click", e => {
  if (e.target.closest("[data-rmin]")) { const on = document.body.classList.toggle("rail-min"); try { localStorage.setItem("railMin", on ? "1" : "0"); } catch (x) {} $("rail").dataset.h = ""; renderRail(); return; }
  const a = e.target.closest("a"); if (!a) return;
  if (a.hasAttribute("data-rbg")) { e.preventDefault(); e.stopPropagation(); toggleBgPop(); return; }
  if (a.hasAttribute("data-rout")) { e.preventDefault(); $("logoutBtn").click(); return; }
  if (a.hasAttribute("data-openset")) { $("setBox").open = true; }
  if (a.dataset.rgo && S.view) { e.preventDefault(); openView(""); setTimeout(() => { const t = $(a.dataset.rgo); if (t && !t.hidden) t.scrollIntoView({ behavior: RM }); }, 80); }
});
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="#16302a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function renderHero() {
  const h = $("hero"), R = rekap(), cover = S.photosBig.__cover || S.photos.__cover;
  h.style.setProperty("--cover", cover ? `url("${cover}")` : "none");
  if (!S.view) {
    const me = ccById(S.me), es = ents(R.first, R.last, { cc: "", brand: S.brandF }).filter(e => roleOf(ccById(e.cc)) !== "sup");
    const canFill = me && roleOf(me) !== "sup";
    h.className = "hero home sp" + (cover ? "" : " nocover");
    h.innerHTML = `<div class="sp-head">
        <div class="sp-art" role="img" aria-label="Cover tim">${cover ? "" : `<span>Tambahkan cover tim (7:3 · ideal 2660 × 1140 px)</span>`}</div>
        <div class="sp-txt"><span class="sp-kicker">Dashboard tim</span>
          <h1>Daily Report Creative</h1>
          <p class="sp-sub">Divisi Creative Indo Group · 7 brand batik</p>
          <p class="sp-meta"><span class="sp-dot">${CHECK}</span>${esc(greeting())} · <b>${sum(es, "qty")} konten</b> ${esc(R.word)}, ${workers().length} anggota</p>
          <p class="sp-note">Rekap konten video, desain grafis, upload admin dan file data · ${esc(R.label)}</p></div></div>
      <div class="sp-actions">
        ${canFill ? `<button class="sp-play" data-open="${esc(me.id)}" aria-label="Isi report saya" title="Isi report saya"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></button>`
          : `<a class="sp-play" href="#rekap" aria-label="Lihat rekap tim" title="Lihat rekap tim"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></a>`}
        <span class="sp-thumb" aria-hidden="true"></span>
        ${S.sheetUrl ? `<button class="sp-ico" data-spact="sheet" title="Buka Google Sheets" aria-label="Buka Google Sheets"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/></svg></button>` : ""}
        <button class="sp-ico" data-spact="export" title="Export Excel" aria-label="Export Excel"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 7v9M8 12.5l4 4 4-4"/></svg></button>
        <button class="sp-ico" data-spact="bg" title="Ganti background" aria-label="Ganti background"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg></button>
        ${S.isAdmin ? `<button class="sp-ico" data-photo="__cover" title="${cover ? "Ganti cover" : "Tambah cover"}" aria-label="${cover ? "Ganti cover" : "Tambah cover"}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 8v8M8 12h8"/></svg></button>` : ""}
        <span class="grow"></span><a class="sp-list" href="#rekap">Rekap per nama <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg></a>
      </div>`;
    return;
  }
  const c = ccById(S.view); if (!c) return;
  const ph = S.photosBig[c.id] || S.photos[c.id];
  h.className = "hero person banner" + (cover ? "" : " nocover");
  h.innerHTML = `<div class="bn-in"><div class="bn-person">
      <div class="bn-photo">${ph ? `<img src="${ph}" alt="Foto ${esc(c.name)}">` : `<span>${esc(initials(c.name))}</span>`}
        ${canEdit(c.id) ? `<button class="bn-btn sm" data-photo="${esc(c.id)}">${S.photos[c.id] ? "Ganti foto" : "Tambah foto"}</button>` : ""}</div>
      <div class="bn-txt"><span class="bn-badge">${CHECK}${esc(c.jabatan || "Content Creator")}</span><h1>${esc(c.name)}</h1>
        <div class="bn-row"><span class="bn-meta">${roleOf(c) === "dg" ? "Bisa mengisi semua brand" + (assignedOf(c).length ? " · utama " + assignedOf(c).join(", ") : "") : brandsOf(c).map(b => esc(b + " · " + BNAME[b])).join(" &nbsp;|&nbsp; ")}</span><span class="grow"></span>
        <button class="bn-btn" data-home>‹ Kembali ke All Creative</button></div></div></div></div>`;
}
/* kolom kanan: rekap periode, top creator, kendala terbaru */
function renderSide() {
  const el = $("side"); if (!el) return;
  const R = rekap(), c = S.view ? ccById(S.view) : null;
  const es = ents(R.first, R.last, { cc: c ? c.id : "", brand: c ? "" : S.brandF }).filter(e => roleOf(ccById(e.cc)) !== "sup");
  const pend = S.isAdmin && !c ? (S.lemburPending || []).length : sumPend(es);
  const stat = (k, v, u, sub, ico) => `<div class="sd-stat"><span class="sd-ico">${ICO[ico]}</span><div><small>${k}</small><b>${v} <i>${u}</i></b>${sub ? `<em>${sub}</em>` : ""}</div></div>`;
  let h = `<section class="sd-card"><div class="sd-head"><h3>Rekap ${c ? esc(c.name.replace(/^\s*\d+\s*[-.]\s*/, "")) : "tim"}</h3><span>${esc(R.label)}</span></div>
    ${stat("Konten", sum(es, "qty"), "konten", c ? "" : "video, desain & upload", "video")}
    ${stat("File data", sumFiles(es), "file", "Docs & Spreadsheet", "file")}
    ${stat("Lembur disetujui", fmt(sumOt(es)), "jam", pend ? (S.isAdmin && !c ? pend + " lembur menunggu ACC" : "+" + fmt(pend) + " j menunggu ACC") : "", "clock")}</section>`;
  if (!c) {
    h += `<section class="sd-card sd-day"><div class="sd-head"><h3>Report harian</h3><span>Klik tanggal di kalender</span></div><div class="daycard">${teamDayHTML(S.sel)}</div></section>`;
  } else {
    const last = es.slice().sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 5);
    h += `<section class="sd-card"><div class="sd-head"><h3>Report terakhir</h3><span>${esc(R.label)}</span></div>${last.length ? last.map(e =>
      `<button type="button" class="sd-row" data-otd="${e.date}"><span class="sd-av sq">${e.brand}</span><span class="sd-t"><b>${HARI[pd(e.date).getDay()].slice(0, 3)}, ${shortD(e.date)}</b><small>${e.qty || 0} ${UNIT[roleOf(c)]}${+e.lembur ? " · lembur " + fmt(+e.lembur) + " j" : ""}</small></span><span class="sd-go" aria-hidden="true">›</span></button>`).join("")
      : `<p class="sd-empty">Belum ada isian ${esc(R.word)}.</p>`}</section>`;
  }
  const kd = es.filter(e => (e.kendala || "").trim()).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 6);
  h += `<section class="sd-card mint"><div class="sd-head"><h3>Kendala terbaru</h3><span>${kd.length ? kd.length + " catatan" : ""}</span></div>${kd.length ? kd.map(e => {
    const w = ccById(e.cc);
    return `<button type="button" class="sd-note" data-kd-cc="${esc(e.cc)}" data-kd-d="${e.date}"><small>${esc(w ? w.name : e.cc)} · ${shortD(e.date)} · ${e.brand}</small><span>${esc(e.kendala)}</span>${e.solusi ? `<em>Solusi: ${esc(e.solusi)}</em>` : ""}</button>`;
  }).join("") : `<p class="sd-empty">Tidak ada kendala di ${esc(R.word)}. 🎉</p>`}</section>`;
  if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
}
document.addEventListener("click", e => {
  const a = e.target.closest("[data-spact]"); if (!a) return;
  if (a.dataset.spact === "sheet") $("sheetBtn").click();
  else if (a.dataset.spact === "export") $("exportBtn").click();
  else { e.stopPropagation(); toggleBgPop(); }
});
document.addEventListener("click", e => {
  const k = e.target.closest("[data-kd-cc]"); if (!k) return;
  S.sel = k.dataset.kdD; S.month = S.sel.slice(0, 7); openView(k.dataset.kdCc); refresh();
  setTimeout(() => $("dayPanel").scrollIntoView({ behavior: RM, block: "start" }), 60);
});
function renderNav() {
  const [y, m] = S.month.split("-").map(Number); $("monthLbl").textContent = BULAN[m - 1] + " " + y;
  const sel = $("ccSel");
  sel.innerHTML = `<option value="">All Creative</option>` + workers().map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.id === S.me ? " (saya)" : ""}</option>`).join("");
  if (S.view && !ccById(S.view) && S.ready) S.view = "";
  sel.value = S.view;
  const bf = $("brandF"); bf.hidden = true;
  const chips = $("brandChips"); chips.hidden = !!S.view;
  chips.innerHTML = [["", "Semua brand"], ...BRANDS].map(([k, n]) => `<button type="button" class="bchip${S.brandF === k ? " on" : ""}" data-bf="${k}" title="${esc(n)}">${k || n}</button>`).join("");
  bf.innerHTML = `<option value="">Semua brand</option>` + BRANDS.map(b => `<option value="${b[0]}">${b[0]} · ${b[1]}</option>`).join("");
  bf.value = S.brandF;
}

/* ---------------- render: beranda (rekap per nama) ---------------- */
function renderPeople() {
  $("homeView").hidden = !!S.view; if (S.view) return;
  const ae = document.activeElement; if ($("people").contains(ae) && ae.tagName === "INPUT") return;
  const R = rekap(), { first, last } = R, wk = curWeek();
  $("rekapSub").textContent = `${R.label} · target minggu ${shortD(wk)} – ${shortD(add(wk, 6))}${S.brandF ? " · brand " + S.brandF + " (" + BNAME[S.brandF] + ")" : ""}`;
  const list = membersInScope();
  if (!list.length) { $("people").innerHTML = `<div class="emptyband">${!workers().length ? (S.isAdmin ? "Belum ada anggota. Tambahkan di Pengaturan atasan di bawah." : "Daftar anggota belum diisi atasan.") : "Belum ada anggota yang memegang brand ini."}</div>`; return; }
  const R2 = rekap();
  $("people").innerHTML = `<div class="sp-thead" aria-hidden="true"><span>#</span><span></span><span>Nama</span><span>Target minggu ini</span><span>Rekap ${esc(R2.word)}</span><span class="r">Terakhir mengisi</span></div>` + list.map(c => {
    const role = roleOf(c), u = UNIT[role], bs = S.brandF ? [S.brandF] : homeBrands(c);
    const sc = { cc: c.id, brand: S.brandF };
    const month = ents(first, last, sc);
    const days = new Set(month.map(e => e.date)).size;
    const lastFill = month.concat(ents(range().start, range().end, sc)).reduce((a, e) => (e.updatedAt || "") > a ? e.updatedAt : a, "");
    const lf = lastFill ? new Date(lastFill) : null;
    const rows = bs.map(b => {
      const wv = sum(ents(wk, add(wk, 6), { cc: c.id, brand: b }), "qty"), raw = tgt(c.id, b, wk), t = tgtEff(c.id, b, wk), p = t ? Math.min(100, wv / t * 100) : 0;
      const tCell = S.isAdmin ? `<input class="tin" type="number" min="0" value="${raw || ""}" placeholder="–" data-tcc="${esc(c.id)}" data-tb="${b}" data-tw="${wk}" aria-label="Target ${esc(c.name)} ${b} minggu ini">` : `${t || "–"}`;
      const adj = raw && t !== raw ? ` <small class="adj" title="Disesuaikan karena cuti/izin/sakit">→ ${t}</small>` : "";
      return `<div class="brow${t && wv >= t ? " done" : ""}"><span class="bc">${b}</span><span class="bv">${wv} / ${tCell}${S.isAdmin ? adj : ""} <small>${u} minggu ini</small></span><div class="bar"><i style="width:${p}%"></i></div></div>`;
    }).join("") || `<div class="prole">Belum ada isian ${R.word}${role === "dg" ? " · bisa mengisi semua brand" : ""}</div>`;
    const ac = absCount(c.id, first, last), an = STATUS.reduce((a, k) => a + ac[k], 0);
    const plat = role === "admin" ? `<div class="plat"><span>Facebook ${sum(month, "fb")}</span><span>YouTube ${sum(month, "yt")}</span><span>Shopee ${sum(month, "shopee")}</span></div>` : "";
    const ph = S.photosBig[c.id] || S.photos[c.id];
    return `<article class="pcard">
      <div class="pimg">${ph ? `<img src="${ph}" alt="Foto ${esc(c.name)}" loading="lazy">` : `<span>${esc(initials(c.name))}</span>`}</div>
      <div class="phead"><div style="min-width:0"><div class="pname">${esc(c.name)}</div><div class="prole">${esc(c.jabatan || "Content Creator")}</div></div></div>
      <div class="pbrows">${rows}</div>${plat}
      <div class="pmeta"><div><b>${sum(month, "qty")}</b><span>${u} ${R.word}</span></div><div class="fd"><b>${sumFiles(month)}</b><span>file data</span></div><div class="ot"><b>${fmt(sumOt(month))}j</b><span>lembur</span></div><div class="kd"><b>${month.filter(e => e.kendala).length}</b><span>kendala</span></div><div class="ab" title="${STATUS.map(k => k + " " + ac[k]).join(", ")}"><b>${an}</b><span>${an ? absShort(ac) : "absen"}</span></div></div>
      <div class="pfoot"><span class="last">${lf ? "Terakhir mengisi " + shortD(ds(lf)) + " " + pad(lf.getHours()) + ":" + pad(lf.getMinutes()) : `${days ? "" : "Belum mengisi " + R.word}`}</span><button class="pbtn" data-open="${esc(c.id)}">Lihat report</button></div>
    </article>`;
  }).join("");
}

/* rekap lembur per tanggal (mengikuti rentang rekap), di bawah total lembur */
function otList(es) {
  const rows = es.filter(e => +e.lembur > 0).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.brand < b.brand ? -1 : 1);
  if (!rows.length) return `<div class="otlist empty-ot">Tidak ada lembur di rentang ini.</div>`;
  const ST = { acc: "", pending: "menunggu ACC", tolak: "ditolak" };
  return `<ul class="otlist" aria-label="Rekap lembur per tanggal">${rows.map(e => {
    const st = lstat(e), d = pd(e.date);
    return `<li><button type="button" class="otrow ls-${st}" data-otd="${e.date}" title="Buka report ${longDate(e.date)}">
      <span class="otd">${HARI[d.getDay()].slice(0, 3)}, ${shortD(e.date)}</span><span class="otb">${e.brand}</span>
      <span class="oth">${fmt(+e.lembur)} j${ST[st] ? ` <small>${ST[st]}</small>` : ""}</span></button></li>`;
  }).join("")}</ul>`;
}
document.addEventListener("click", e => {
  const r = e.target.closest("[data-otd]"); if (!r) return;
  S.sel = r.dataset.otd; S.month = S.sel.slice(0, 7); lastDay = ""; renderAll(); refresh();
  setTimeout(() => $("dayPanel").scrollIntoView({ behavior: RM, block: "start" }), 60);
});

/* ---------------- render: halaman orang (tab brand + statistik) ---------------- */
function renderPersonTop() {
  $("personView").hidden = !S.view; if (!S.view) return;
  const c = ccById(S.view); if (!c) return;
  const bs = brandsOf(c), cur = curBrand(), role = roleOf(c), u = UNIT[role];
  const R = rekap(), { first, last } = R, wk = curWeek();
  const tabs = (bs.length > 1 ? [["", "Semua brand"]] : []).concat(bs.map(b => [b, BNAME[b]]));
  $("brandHint").textContent = role === "dg" ? "Desain Grafis bisa mengisi report untuk brand mana pun. Pilih brand yang dikerjakan, isi terpisah per brand." : "Report diisi terpisah untuk setiap brand yang dikerjakan.";
  $("brandTabs").innerHTML = tabs.map(([b, n]) => `<button class="tab" role="tab" aria-selected="${b === cur}" data-btab="${b}">${b ? `${b} <small>${esc(n)}</small>` : esc(n)}</button>`).join("");

  const sc = { cc: c.id, brand: cur };
  const wkE = ents(wk, add(wk, 6), sc), mE = ents(first, last, sc);
  const wv = sum(wkE, "qty"), t = scopeTarget(wk, sc), p = t ? Math.min(100, wv / t * 100) : 0;
  const shown = cur ? [cur] : (role === "dg" ? homeBrands(c) : bs);
  const off = offDays(c.id, wk), rawT = (cur ? [cur] : bs).reduce((a, b) => a + tgt(c.id, b, wk), 0);
  const per = shown.map(b => { const v = sum(wkE.filter(e => e.brand === b), "qty"), tt = tgtEff(c.id, b, wk); return `<div class="wkrow"><b>${b}</b><div class="prog${tt && v >= tt ? " done" : ""}"><i style="width:${tt ? Math.min(100, v / tt * 100) : 0}%"></i></div><span><b>${v}</b> / ${tt || "–"}</span></div>`; }).join("");
  const otAll = ents(first, last, { cc: c.id, brand: "" });
  $("stats").innerHTML = `
    <div class="stat wkstat"><div class="l">${u[0].toUpperCase() + u.slice(1)} minggu ini · ${shortD(wk)} – ${shortD(add(wk, 6))}</div>
      <div class="v num">${wv}<small> / ${t || "–"}</small></div>
      ${!cur && shown.length ? `<div class="wkrows">${per}</div>` : `<div class="prog${t && wv >= t ? " done" : ""}"><i style="width:${p}%"></i></div>`}
      <div class="s">${!t ? (rawT ? "" : "Target minggu ini belum diisi atasan") : wv >= t ? "Target minggu ini tercapai" : "Kurang " + (t - wv) + " " + u + " lagi"}${off ? ` · ${off} hari cuti/izin/sakit (target tetap, konten terjadwal)` : ""}</div></div>
    <div class="stat"><div class="l">Total ${u} ${R.word}${cur ? " · " + cur : ""}</div><div class="v num">${sum(mE, "qty")}</div>
      <div class="s">${role === "admin" ? `Facebook ${sum(mE, "fb")} · YouTube ${sum(mE, "yt")} · Shopee ${sum(mE, "shopee")}` : new Set(mE.map(e => e.date)).size + " hari ada isian"} · <b>${sumFiles(mE)}</b> file data</div></div>
    <div class="stat ot"><div class="l">Total lembur ${R.word}</div><div class="v num">${fmt(sumOt(otAll))}<small> jam</small></div>
      <div class="s">${new Set(otAll.filter(e => otA(e) > 0).map(e => e.date)).size} hari lembur${sumPend(otAll) ? ` · <b class="pend">+${fmt(sumPend(otAll))} j menunggu ACC</b>` : ""} · semua brand${(() => { const o = absCount(c.id, first, last); const t2 = absShort(o); return t2 ? " · " + STATUS.filter(k => o[k]).map(k => k + " " + o[k]).join(", ") : ""; })()}</div>
      ${otList(otAll)}</div>`;
}

/* ---------------- render: kalender ---------------- */
function renderCal() {
  const { first, last, start, end } = range(), sc = scope(), RKR = rekap();
  $("calSub").textContent = S.view ? (canEdit(S.view) ? (sc.brand ? `Klik tanggal untuk mengisi report brand ${sc.brand}` : "Pilih satu brand di atas untuk mengisi report") : "Klik tanggal untuk melihat report") : "Klik tanggal untuk melihat isian tim" + (S.brandF ? " · brand " + S.brandF : "");
  let h = ["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map(x => `<div class="h">${x}</div>`).join("");
  for (let mon = start; mon <= end; mon = add(mon, 7)) {
    const dT = scopeTarget(mon, sc) / 6;
    for (let i = 0; i < 7; i++) {
      const s = add(mon, i), es = ents(s, s, sc), v = sum(es, "qty"), o = sumOt(es), sun = pd(s).getDay() === 0, out = s < first || s > last;
      const cls = ["cell", sun && "sun", out && "out", es.length && (dT && v >= dT ? "hit" : "has"), s === S.sel && "sel", s === TODAY && "today", !RKR.month && s >= RKR.first && s <= RKR.last && "inrk", !RKR.month && s === RKR.first && "rks", !RKR.month && s === RKR.last && "rke"].filter(Boolean).join(" ");
      let abd = "";
      if (sc.cc) { const a = absOf(sc.cc, s); if (a) abd = `<span class="abdg st-${a.status}">${a.status}</span>`; }
      else { const n = membersInScope().filter(c => absOf(c.id, s)).length; if (n) abd = `<span class="abdg">${n} absen</span>`; }
      h += `<button class="${cls}${abd && sc.cc ? " absent" : ""}" data-d="${s}" aria-label="${longDate(s)}: ${v} konten, ${sumFiles(es)} file data${o ? ", lembur " + fmt(o) + " jam" : ""}${abd ? ", " + abd.replace(/<[^>]+>/g, "") : ""}"><span class="n">${pd(s).getDate()}</span>${es.length ? `<span class="vid">${v}${sumFiles(es) ? `<small class="fdn" title="File data">+${sumFiles(es)}f</small>` : ""}</span>` : abd}${o ? `<span class="ot">+${fmt(o)}j</span>` : sumPend(es) ? `<span class="ot pend" title="Lembur menunggu ACC">+${fmt(sumPend(es))}j?</span>` : ""}${es.length && abd ? abd : ""}${es.some(x => x.kendala) ? '<span class="kdot" title="Ada kendala"></span>' : ""}</button>`;
    }
  }
  $("cal").innerHTML = h;
}

/* ---------------- render: ringkasan per minggu ---------------- */
function renderSummary() {
  const R = rekap(), { first, last } = R;
  const c = S.view ? ccById(S.view) : null, role = c ? roleOf(c) : "";
  const brands = c ? (role === "dg" ? CODES.filter(b => homeBrands(c).includes(b)) : brandsOf(c)) : (S.brandF ? [S.brandF] : CODES);
  const agg = es => {
    const by = r => es.filter(e => roleOf(ccById(e.cc)) === r), a = by("admin");
    return { cc: sum(by("cc"), "qty"), dg: sum(by("dg"), "qty"), adm: sum(a, "qty"), fb: sum(a, "fb"), yt: sum(a, "yt"), sp: sum(a, "shopee"),
      files: sumFiles(es), ot: sumOt(es), n: new Set(es.map(e => e.cc)).size, days: new Set(es.map(e => e.date)).size };
  };
  const base = es => es.filter(e => roleOf(ccById(e.cc)) !== "sup" && (!c || e.cc === c.id));
  const monthEs = base(Object.values(S.entries).filter(e => e.date >= first && e.date <= last && ccById(e.cc)));
  const tot = agg(monthEs.filter(e => brands.includes(e.brand)));
  const metric = (v, label, sub, cls = "") => `<div class="bm ${cls}"><b>${v}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const plat = v => `FB ${v.fb} · YT ${v.yt} · Shopee ${v.sp}`;
  const body = v => !c
    ? metric(v.cc, "video CC") + metric(v.dg, "desain DG") + metric(v.adm, "upload Admin", plat(v)) + metric(v.files, "file data", "", "fdm")
    : role === "admin" ? metric(v.adm, "upload", plat(v)) + metric(v.files, "file data", "", "fdm") + metric(fmt(v.ot) + "j", "lembur")
    : metric(role === "dg" ? v.dg : v.cc, UNIT[role]) + metric(v.files, "file data", "", "fdm") + metric(fmt(v.ot) + "j", "lembur");
  const card = (b, v, total) => {
    const empty = !v.cc && !v.dg && !v.adm && !v.files;
    return `<article class="bcard${total ? " total" : ""}${empty && !total ? " empty" : ""}">
      <div class="bhead">${total ? `${c ? ava(c) : `<span class="bcode">All</span>`}<div><b>${c ? esc(c.name) : "Semua brand"}</b><span>${esc(R.label)}</span></div>` : `<span class="bcode">${b}</span><div><b>${esc(BNAME[b])}</b><span>${empty ? "Belum ada isian" : !c ? v.n + " orang · " + v.days + " hari" : v.days + " hari ada isian"}</span></div>`}</div>
      <div class="bmetrics">${body(v)}</div></article>`;
  };
  $("sumSub").textContent = `${c ? c.name : "All Creative"} · ${R.label} · video Content Creator, desain Desain Grafis, upload Admin dan file data per brand`;
  $("brandGrid").innerHTML = card("", tot, true) + brands.map(b => card(b, agg(monthEs.filter(e => e.brand === b)), false)).join("");
}

/* ---------------- render: panel tanggal ---------------- */
function host(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return u.slice(0, 30); } }
function normUrl(v) { v = v.trim(); if (!v) return ""; if (!/^https?:\/\//i.test(v)) v = "https://" + v; return v; }
const safeUrl = u => /^https?:\/\//i.test(u) ? u : "#";
function linkRow(v) { const ok = /^https?:\/\//i.test(v || ""); return `<div class="lk"><input type="text" inputmode="url" value="${esc(v)}" placeholder="https://www.tiktok.com/@akun/video/..." aria-label="Link hasil kerja">${ok ? `<a href="${esc(v)}" target="_blank" rel="noopener">Buka</a>` : "<span></span>"}<button type="button" class="x" data-rmlink aria-label="Hapus link">✕</button></div>`; }
const linkOut = l => l && l.length ? `<span class="linkout">${l.map(x => `<a href="${esc(safeUrl(x))}" target="_blank" rel="noopener">${esc(host(x))}</a>`).join("")}</span>` : "";
function qtyText(e, c) {
  const r = roleOf(c);
  if (r === "admin") return `<span class="qty">${e.qty}</span> upload <span class="tt">(FB ${e.fb} · YT ${e.yt} · Shopee ${e.shopee})</span>`;
  return `<span class="qty">${e.qty}</span> ${UNIT[r]}`;
}
function entryBlock(e, c) {
  const fd = filesOf(e);
  return `<div class="ent"><span class="tg">${esc(e.brand)}</span>${qtyText(e, c)}${fd ? `<span class="fdx">${fd} file data</span>` : ""}${lemburBadge(e)}${(e.jenis || []).map(j => `<span class="tg c">${esc(j)}</span>`).join("")}${(e.campaign || []).map(j => `<span class="tg c">${esc(j)}</span>`).join("")}</div>
    ${e.tugas ? `<div class="tt">${esc(e.tugas)}</div>` : ""}${linkOut(e.links)}${e.kendala ? `<div class="kdl"><b>Kendala:</b> ${esc(e.kendala)}${e.solusi ? ` · <b>Solusi:</b> ${esc(e.solusi)}` : ""}</div>` : ""}`;
}
function otSum(cc, a, b) { return sumOt(Object.values(S.entries).filter(e => e.cc === cc && e.date >= a && e.date <= b)); }
const lemburBadge = e => { const st = lstat(e); if (!st) return ""; return `<span class="oo ls-${st}" title="${LSTAT[st]}">+${fmt(e.lembur)} j${st === "acc" ? "" : " · " + LSTAT[st]}</span>`; };

const AUTO = { flush: null };
function teamDayHTML(s) {
    const list = membersInScope(), filled = [], notyet = [];
    const absent = [];
    list.forEach(c => { const es = ents(s, s, { cc: c.id, brand: S.brandF }).sort((a, b) => CODES.indexOf(a.brand) - CODES.indexOf(b.brand)); const a = absOf(c.id, s); if (es.length) filled.push([c, es]); else if (a) absent.push([c, a]); else notyet.push([c, es]); });
    const all = ents(s, s);
    return `<div class="dhead"><span class="dayname">${longDate(s)}</span></div>
      <div class="sub" style="font-size:12.5px">${sum(all, "qty")} konten · lembur ${fmt(sumOt(all))} jam · ${filled.length} dari ${list.length} orang sudah mengisi</div>
      ${filled.length ? `<ul class="dlist">${filled.map(([c, es]) => `<li class="ditem">${ava(c, "sm")}<span class="nm">${esc(c.name)} <span class="tt" style="font-weight:500">· ${esc(c.jabatan || "")}</span></span><div class="body">${es.map(e => entryBlock(e, c)).join("")}</div></li>`).join("")}</ul>` : `<div class="empty">Belum ada yang mengisi report tanggal ini.</div>`}
      ${absent.length ? `<div class="notyet"><b>Tidak hadir:</b> ${absent.map(([c, a]) => `${esc(c.name)} <span class="abdg st-${a.status}">${a.status}</span>${a.note ? ` <span class="tt">${esc(a.note)}</span>` : ""}`).join(", ")}</div>` : ""}
      ${notyet.length ? `<div class="notyet"><b>Belum mengisi:</b> ${notyet.map(([c]) => esc(c.name)).join(", ")}</div>` : ""}`;
}
function renderDay() {
  const p = $("dayPanel"), s = S.sel; AUTO.flush = null;
  if (!workers().length) { p.innerHTML = `<div class="dayname">Mulai di sini</div><div class="empty">${S.isAdmin ? "Belum ada anggota. Buka <b>Pengaturan atasan</b> di bawah, lalu isi nama, jabatan, brand dan Gmail." : "Daftar anggota belum diisi atasan."}</div>`; return; }

  if (!S.view) {
    p.innerHTML = teamDayHTML(s);
    return;
  }

  const c = ccById(S.view); if (!c) return;
  const b = curBrand(), role = roleOf(c), u = UNIT[role], wk = monday(s);
  const ab = absOf(c.id, s), st = ab ? ab.status : "";
  const absEditable = canEdit(c.id) && !(st === "Alpha" && !S.isAdmin);
  const absBlock = absEditable
    ? `<div class="absbox" id="absBox"><div class="absrow"><span class="lbl">Kehadiran</span><div class="chips">${["", ...STATUS].map(x => `<button type="button" class="chip abs${x ? " st-" + x : ""}" data-abs="${x}" aria-pressed="${st === x}"${x === "Alpha" && !S.isAdmin ? ' disabled title="Alpha hanya diisi atasan"' : ""}>${x || "Hadir"}</button>`).join("")}</div></div>
        <div class="absmore" id="absMore" hidden><input type="text" id="absNote" placeholder="Keterangan (opsional), misalnya: cuti tahunan" value="${esc(ab ? ab.note : "")}" aria-label="Keterangan">
        <label class="until">Sampai tanggal <input type="date" id="absUntil" min="${s}" value="${s}"></label><button type="button" class="pbtn" id="absSave">Simpan</button></div></div>`
    : (st ? `<div class="absnote st-${st}"><b>${st}</b>${ab.note ? " · " + esc(ab.note) : ""}${st === "Alpha" && canEdit(c.id) ? " · hanya atasan yang bisa mengubah" : ""}</div>` : "");
  const absMsg = st ? `<div class="absinfo">Tercatat <b>${st}</b>. Konten yang tetap tayang sesuai jadwal tetap dicatat di bawah dan tetap dihitung ke target.</div>` : "";
  const bindAbs = () => {
    const box = $("absBox"); if (!box) return;
    let pick = st;
    box.addEventListener("click", ev => {
      const ch = ev.target.closest("[data-abs]"); if (ch && !ch.disabled) {
        pick = ch.dataset.abs; box.querySelectorAll("[data-abs]").forEach(x => x.setAttribute("aria-pressed", x === ch));
        if (!pick) { saveAbsence(c.id, [s], "", ""); return; }
        $("absMore").hidden = false; $("absNote").focus(); return;
      }
      if (ev.target.id === "absSave") {
        const until = $("absUntil").value && $("absUntil").value >= s ? $("absUntil").value : s, dates = [];
        for (let d = s; d <= until && dates.length < 31; d = add(d, 1)) if (pd(d).getDay() !== 0 || d === s) dates.push(d);
        saveAbsence(c.id, dates, pick, $("absNote").value.trim());
      }
    });
  };
  if (!b) {
    const es = ents(s, s, { cc: c.id, brand: "" }).sort((x, y) => CODES.indexOf(x.brand) - CODES.indexOf(y.brand));
    p.innerHTML = `<div class="dhead"><span class="dayname">${longDate(s)}</span><span class="sub">${esc(c.name)} · semua brand</span></div>${absBlock}
      ${es.length ? `<div class="ro">${es.map(e => entryBlock(e, c)).join('<hr style="border:0;border-top:1px solid var(--hair);margin:4px 0">')}</div>` : `<div class="empty">Belum ada report tanggal ini.</div>`}
      <p class="hint">${canEdit(c.id) ? "Pilih satu brand di bagian <b>Pilih brand</b> untuk mengisi atau mengubah report." : ""}</p>`;
    bindAbs();
    return;
  }
  const e = S.entries[ekey(c.id, s, b)] || {}, t = tgt(c.id, b, wk), tE = tgtEff(c.id, b, wk), dT = t / 6;
  const tgtBox = S.isAdmin
    ? `<div class="tgtbox"><label for="wkT"><b style="font-family:var(--display)">Target ${b}</b> minggu ${shortD(wk)} – ${shortD(add(wk, 6))}</label><input type="number" id="wkT" min="0" value="${t || ""}" placeholder="–" data-tcc="${esc(c.id)}" data-tb="${b}" data-tw="${wk}"><span class="sub">${u} · diisi atasan${t && tE !== t ? ` · efektif ${tE} (ada cuti/izin/sakit)` : ""}</span></div>`
    : `<div class="tgtbox"><span><b style="font-family:var(--display)">Target ${b}</b> minggu ini</span><b>${t ? tE + " " + u : "Belum diisi atasan"}</b>${t ? `<span class="sub">± ${fmt(dT)} ${u}/hari${tE !== t ? ` · disesuaikan dari ${t} karena cuti/izin/sakit` : ""}</span>` : ""}</div>`;
  const head = `<div class="dhead"><span class="dayname">${longDate(s)}</span><span class="bbadge">${b} <small>${esc(BNAME[b])}</small></span></div>${absBlock}${tgtBox}`;

  if (!canEdit(c.id)) {
    p.innerHTML = head + (e.updatedAt ? `<div class="ro">${entryBlock(e, c)}</div>` : (st ? "" : `<div class="empty">${esc(c.name)} belum mengisi report ${b} tanggal ini.</div>`)) + `<p class="hint">Hanya ${esc(c.name)} dan atasan yang bisa mengisi report ini.</p>`;
    return;
  }


  const stepper = (id, val, label) => `<div class="stepper"><button type="button" data-step="-1" data-for="${id}" aria-label="Kurangi ${label}">−</button><input type="number" id="${id}" min="0" inputmode="numeric" value="${+val || 0}" aria-label="${label}"><button type="button" data-step="1" data-for="${id}" aria-label="Tambah ${label}">+</button></div>`;
  const chip = (grp, v, on, cls) => `<button type="button" class="chip${cls ? " " + cls : ""}" data-grp="${grp}" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}</button>`;
  const ej = e.jenis || [], ec = e.campaign || [];
  let qtyBlock;
  if (role === "admin") {
    qtyBlock = `<div class="field"><span class="lbl">Video diupload hari ini per platform</span>
      <div class="plats"><div class="pl"><span>Facebook</span>${stepper("fbIn", e.fb, "Facebook")}</div><div class="pl"><span>YouTube</span>${stepper("ytIn", e.yt, "YouTube")}</div><div class="pl"><span>Shopee</span>${stepper("spIn", e.shopee, "Shopee")}</div></div>
      <span class="ptotal">Total upload: <b id="admTot">${(+e.fb || 0) + (+e.yt || 0) + (+e.shopee || 0)}</b>${dT ? ` · target harian ± ${fmt(dT)}` : ""}</span></div>`;
  } else if (role === "dg") {
    qtyBlock = `<div class="dzone">
        <div class="field"><span class="lbl">Jenis pekerjaan</span><div class="chips">${chip("jenis", "Daily", ej.includes("Daily"))}${chip("jenis", "Campaign", ej.includes("Campaign"))}</div><span class="hint">Boleh pilih keduanya kalau daily dan campaign berjalan bersamaan</span></div>
        <div class="field" id="campBox" ${ej.includes("Campaign") ? "" : "hidden"}><span class="lbl">Desain campaign</span><div class="chips">${CAMP.map(x => chip("camp", x, ec.includes(x), "camp")).join("")}</div></div>
      </div>
      <div class="field"><label class="lbl" for="qIn">Desain diselesaikan hari ini</label>${stepper("qIn", e.qty, "Jumlah desain")}${dT ? `<span class="hint">Target harian ± ${fmt(dT)} desain</span>` : ""}</div>`;
  } else {
    qtyBlock = `<div class="field"><label class="lbl" for="qIn">Video diupload hari ini</label>${stepper("qIn", e.qty, "Jumlah video")}${dT ? `<span class="hint">Target harian ± ${fmt(dT)} video</span>` : ""}</div>`;
  }
  const fdVal = e.updatedAt ? filesOf(e) : 0, fdManual = !!+e.filesManual;
  p.innerHTML = head + absMsg + `<form id="dayForm" style="display:grid;gap:12px" autocomplete="off" data-key="${esc(ekey(c.id, s, b))}" data-fdm="${fdManual ? 1 : ""}">
      ${qtyBlock}
      <div class="field"><label class="lbl" for="tIn">Tugas harian</label><textarea id="tIn" placeholder="Tulis bebas aktivitasmu hari ini untuk brand ${b}, contoh:&#10;- Upload 3 video hardselling&#10;- Shooting konten styling di studio">${esc(e.tugas || "")}</textarea></div>
      <div class="field"><span class="lbl">Link hasil kerja</span><div class="links" id="links">${(e.links && e.links.length ? e.links : [""]).map(linkRow).join("")}</div>
        <button type="button" class="ghostbtn" id="addLink">+ Tambah link</button><span class="hint">Link TikTok, YouTube, Shopee, Google Drive, Docs, Spreadsheet atau file lain</span></div>
      <div class="field fdfield"><label class="lbl" for="fdIn">File data (Google Docs / Spreadsheet)</label>${stepper("fdIn", fdVal, "Jumlah file data")}
        <span class="hint" id="fdHint">${fdManual ? `Diubah manual · <button type="button" class="linkbtn" id="fdAuto">hitung otomatis lagi</button>` : "Dihitung otomatis dari link Docs / Spreadsheet di atas. Boleh diubah manual."}</span></div>
      <div class="two"><div class="field"><label class="lbl" for="kIn">Kendala</label><textarea id="kIn" class="short" placeholder="Kosongkan kalau tidak ada">${esc(e.kendala || "")}</textarea></div>
        <div class="field"><label class="lbl" for="sIn">Solusi</label><textarea id="sIn" class="short" placeholder="Langkah yang diambil">${esc(e.solusi || "")}</textarea></div></div>
      <div class="field"><label class="lbl" for="oIn">Lembur (jam)</label><input type="number" id="oIn" min="0" step="0.5" inputmode="decimal" value="${+e.lembur || ""}" placeholder="0">
        ${lstat(e) ? `<div class="lstat ls-${lstat(e)}" id="lStat"><b>${LSTAT[lstat(e)]}</b>${lstat(e) === "pending" ? " · lembur belum dihitung sampai disetujui atasan" : lstat(e) === "tolak" ? " · tidak dihitung" : (e.lemburBy ? " oleh " + esc(e.lemburBy) : "")}
          ${S.isAdmin && lstat(e) !== "acc" ? `<button type="button" class="mini ok" data-lacc="acc">ACC</button>` : ""}${S.isAdmin && lstat(e) !== "tolak" ? `<button type="button" class="mini no" data-lacc="tolak">Tolak</button>` : ""}</div>`
          : `<span class="hint">${S.isAdmin ? "Lembur yang diisi atasan langsung disetujui." : "Lembur akan dihitung setelah disetujui atasan."}</span>`}
        <div class="otsum"><span>Lembur minggu ini: <b>${fmt(otSum(c.id, wk, add(wk, 6)))} jam</b></span><span>Bulan ini: <b>${fmt(otSum(c.id, s.slice(0, 7) + "-01", s.slice(0, 7) + "-31"))} jam</b></span><span>(semua brand, yang sudah disetujui)</span>${(() => { const pnd = sumPend(Object.values(S.entries).filter(x => x.cc === c.id && x.date.slice(0, 7) === s.slice(0, 7))); return pnd ? `<span class="pend">+${fmt(pnd)} j menunggu ACC</span>` : ""; })()}</div></div>
      ${e.updatedAt && brandsOf(c).length > 1 ? `<details class="move"><summary>Salah pilih brand? Pindahkan report ini</summary>
        <div class="moverow"><span class="sub">Pindahkan report ${b} tanggal ini ke</span><select id="mvTo" aria-label="Brand tujuan">${brandsOf(c).filter(x => x !== b).map(x => `<option value="${x}">${x} · ${esc(BNAME[x])}</option>`).join("")}</select><button type="button" class="ghostbtn" id="mvBtn">Pindahkan</button></div></details>` : ""}
      <div class="saverow"><span class="saved" id="saveState">${e.updatedAt ? "Tersimpan " + new Date(e.updatedAt).toTimeString().slice(0, 5) : "Tersimpan otomatis saat diisi"}</span>
        <span class="grow"></span>${e.updatedAt ? `<button type="button" class="delbtn" id="delBtn">Hapus report</button>` : ""}<button class="pbtn" type="submit">Simpan report</button></div>
    </form>`;

  const f = $("dayForm"), cc = c.id;
  const num = id => Math.max(0, parseInt($(id).value) || 0);
  const collect = () => {
    const d = { tugas: $("tIn").value.trim(), links: [...f.querySelectorAll(".lk input")].map(i => normUrl(i.value)).filter(Boolean), kendala: $("kIn").value.trim(), solusi: $("sIn").value.trim(), lembur: Math.max(0, parseFloat($("oIn").value) || 0) };
    if (role === "admin") { d.fb = num("fbIn"); d.yt = num("ytIn"); d.shopee = num("spIn"); d.qty = d.fb + d.yt + d.shopee; }
    else d.qty = num("qIn");
    d.files = num("fdIn"); d.filesManual = f.dataset.fdm ? 1 : 0;
    if (role === "dg") { const on = g => [...f.querySelectorAll(`.chip[data-grp="${g}"][aria-pressed="true"]`)].map(x => x.dataset.v); d.jenis = on("jenis"); d.campaign = d.jenis.includes("Campaign") ? on("camp") : []; }
    return d;
  };
  const same = (d, old) => Object.keys(d).every(k => JSON.stringify(d[k]) === JSON.stringify(k === "files" ? filesOf(old) : k === "filesManual" ? (+old.filesManual || 0) : old[k] === undefined ? (Array.isArray(d[k]) ? [] : typeof d[k] === "number" ? 0 : "") : old[k]));
  const autoFiles = () => { if (f.dataset.fdm) return; $("fdIn").value = countFiles([...f.querySelectorAll(".lk input")].map(i => normUrl(i.value))); };
  const setManual = on => { f.dataset.fdm = on ? "1" : ""; $("fdHint").innerHTML = on ? `Diubah manual · <button type="button" class="linkbtn" id="fdAuto">hitung otomatis lagi</button>` : "Dihitung otomatis dari link Docs / Spreadsheet di atas. Boleh diubah manual."; };
  let timer = null;
  const flush = () => { clearTimeout(timer); timer = null; AUTO.flush = null; if (!document.body.contains(f)) return; const d = collect(); if (same(d, S.entries[ekey(cc, s, b)] || {})) { $("saveState").textContent = "Tersimpan"; return; } saveEntry(cc, s, b, d, true); };
  const schedule = () => { clearTimeout(timer); $("saveState").textContent = "Menyimpan…"; $("saveState").classList.remove("err"); timer = setTimeout(flush, AUTOSAVE_MS); AUTO.flush = flush; if ($("admTot")) $("admTot").textContent = num("fbIn") + num("ytIn") + num("spIn"); };
  f.addEventListener("input", ev => { if (ev.target.id === "fdIn") setManual(true); else if (ev.target.closest(".lk")) autoFiles(); schedule(); });
  f.addEventListener("click", ev => {
    const st = ev.target.closest("[data-step]"); if (st) { const i = $(st.dataset.for); i.value = Math.max(0, (+i.value || 0) + +st.dataset.step); if (st.dataset.for === "fdIn") setManual(true); schedule(); return; }
    if (ev.target.id === "fdAuto") { setManual(false); autoFiles(); schedule(); return; }
    const ch = ev.target.closest(".chip"); if (ch) { ch.setAttribute("aria-pressed", ch.getAttribute("aria-pressed") !== "true"); if (ch.dataset.v === "Campaign") $("campBox").hidden = ch.getAttribute("aria-pressed") !== "true"; schedule(); return; }
    if (ev.target.id === "addLink") { $("links").insertAdjacentHTML("beforeend", linkRow("")); $("links").lastElementChild.querySelector("input").focus(); return; }
    const r = ev.target.closest("[data-rmlink]"); if (r) { const rows = $("links").children; if (rows.length > 1) r.parentElement.remove(); else rows[0].querySelector("input").value = ""; autoFiles(); schedule(); }
    if (ev.target.id === "mvBtn") { if (AUTO.flush) AUTO.flush(); moveEntry(cc, s, b, $("mvTo").value); }
    const la = ev.target.closest("[data-lacc]"); if (la) { if (AUTO.flush) AUTO.flush(); approveLembur([ekey(cc, s, b)], la.dataset.lacc); return; }
    if (ev.target.id === "delBtn") {
      const btn = ev.target;
      if (!btn.classList.contains("confirm")) { btn.classList.add("confirm"); btn.textContent = "Yakin hapus? Klik lagi"; setTimeout(() => { if (document.body.contains(btn)) { btn.classList.remove("confirm"); btn.textContent = "Hapus report"; } }, 4000); return; }
      clearTimeout(timer); AUTO.flush = null; deleteEntry(cc, s, b);
    }
  });
  f.querySelectorAll("#mvTo").forEach(x => x.addEventListener("input", ev => ev.stopPropagation()));
  f.addEventListener("submit", ev => {
    ev.preventDefault(); clearTimeout(timer); AUTO.flush = null;
    const d = collect(); if (role === "dg" && d.jenis.includes("Campaign") && !d.campaign.length) { toast("Pilih jenis desain campaign-nya"); return; }
    saveEntry(cc, s, b, d, false);
  });
  bindAbs();
}

/* ---------------- render: pengaturan atasan ---------------- */
const bchips = (val, attrs = "") => CODES.map(b => `<button type="button" aria-pressed="${brandList(val).includes(b)}" data-bc="${b}" ${attrs} title="${BNAME[b]}">${b}</button>`).join("");
function jabOptions(v) {
  const custom = v && !JABATAN.includes(v);
  return JABATAN.map(j => `<option${j === (v || "Content Creator") ? " selected" : ""}>${esc(j)}</option>`).join("") +
    `<option value="__other"${custom ? " selected" : ""}>${custom ? esc(v) : "Lainnya (isi sendiri)…"}</option>`;
}
function renderSettings() {
  $("setBox").hidden = !S.isAdmin; if (!S.isAdmin) return;
  let lastRole = "";
  $("ccList").innerHTML = S.ccs.length ? `<div class="ccrow cchead"><span>Nama</span><span>Jabatan</span><span>Brand yang dipegang</span><span>Gmail</span><span></span></div>` + S.ccs.map(c => {
    const r = roleOf(c), grp = r !== lastRole ? `<div class="ccgroup">${ROLE_LABEL[r]}${r === "sup" ? " · hanya memantau, setara atasan, tidak mengisi report" : ""}</div>` : "";
    lastRole = r;
    return grp + `<div class="ccrow" data-id="${esc(c.id)}">
      <input type="text" value="${esc(c.name)}" data-f="name" data-cid="${esc(c.id)}" aria-label="Nama">
      <div class="jabcell"><select data-f="jabatan" data-cid="${esc(c.id)}" aria-label="Jabatan ${esc(c.name)}">${jabOptions(c.jabatan)}</select>
        <input type="text" data-f="jabatanOther" data-cid="${esc(c.id)}" placeholder="Tulis jabatan" aria-label="Jabatan lainnya" value="${JABATAN.includes(c.jabatan) ? "" : esc(c.jabatan || "")}" hidden></div>
      ${r === "sup" ? `<div class="bchips"><span class="dgnote">Pengawas · tidak memegang brand</span></div>` : `<div class="bchips" data-cid="${esc(c.id)}">${bchips(c.brand)}${r === "dg" ? `<span class="dgnote">brand utama · DG bisa isi semua brand</span>` : ""}</div>`}
      <input type="text" value="${esc(c.email || "")}" data-f="email" data-cid="${esc(c.id)}" placeholder="nama@gmail.com" aria-label="Gmail ${esc(c.name)}" inputmode="email">
      <button class="x${S.armed === c.id ? " confirm" : ""}" data-rm="${esc(c.id)}">${S.armed === c.id ? "Hapus?" : "Hapus"}</button></div>`;
  }).join("") : `<div class="hint">Belum ada anggota.</div>`;
  const nb = $("ccBrand"); nb.innerHTML = bchips(nb.dataset.val);
}

/** panel atasan/pengawas: lembur yang menunggu persetujuan */
function renderOtPanel() {
  const box = $("otPanel"), list = (S.lemburPending || []).filter(e => ccById(e.cc) && lstat(e) === "pending").sort((a, b) => b.date.localeCompare(a.date));
  box.hidden = !!S.view || !S.isAdmin || !list.length; if (box.hidden) return;
  const ae = document.activeElement; if (box.contains(ae) && ae.tagName === "BUTTON" && ae.dataset.okall) return;
  $("otList").innerHTML = list.map(e => { const c = ccById(e.cc), k = ekey(e.cc, e.date, e.brand); return `<li class="otitem">${ava(c, "sm")}
      <div class="otbody"><b>${esc(c.name)}</b> <span class="tt">${esc(c.jabatan || "")}</span><div class="ent"><span class="tg">${esc(e.brand)}</span><span>${longDate(e.date)}</span><span class="oo ls-pending">+${fmt(e.lembur)} jam</span></div>${e.tugas ? `<div class="tt">${esc(e.tugas.slice(0, 160))}${e.tugas.length > 160 ? "…" : ""}</div>` : ""}</div>
      <div class="otbtn"><button class="mini ok" data-lk="${esc(k)}" data-ld="acc">ACC</button><button class="mini no" data-lk="${esc(k)}" data-ld="tolak">Tolak</button></div></li>`; }).join("");
  $("otCount").textContent = `${list.length} lembur · ${fmt(list.reduce((a, e) => a + (+e.lembur || 0), 0))} jam belum dihitung`;
}

let lastDay = "";
/* ---------- NOTIFIKASI BELUM MENGISI REPORT ----------
   Dicek: hari ini (mulai jam 15.00) dan hari kerja sebelumnya. Hari Minggu, pengawas,
   dan yang Cuti/Izin/Sakit/Alpha di tanggal itu tidak dihitung. */
const ALERT_HOUR = 15;
function prevWork(s) { let d = add(s, -1); if (pd(d).getDay() === 0) d = add(d, -1); return d; }
function filledOn(cc, d) {
  if (Object.values(S.entries).some(e => e.cc === cc && e.date === d)) return true;
  return !!(S.recent && S.recent.e.some(e => e.cc === cc && e.date === d));
}
function absentOn(cc, d) { return !!(S.absen[cc + "_" + d] || (S.recent && S.recent.a.some(a => a.cc === cc && a.date === d))); }
function missingList() {
  const days = [];
  if (pd(TODAY).getDay() !== 0 && new Date().getHours() >= ALERT_HOUR) days.push({ d: TODAY, lbl: "hari ini" });
  days.push({ d: prevWork(TODAY), lbl: pd(TODAY).getDay() === 1 ? "Sabtu kemarin" : "kemarin" });
  return days.map(x => ({ ...x, who: workers().filter(c => !absentOn(c.id, x.d) && !filledOn(c.id, x.d)) })).filter(x => x.who.length);
}
const ALERT_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/></svg>';
function renderAlert() {
  const bar = $("alertBar"); if (!bar || !S.ready) return;
  const miss = missingList(), me = S.me && ccById(S.me);
  let h = "";
  if (S.isAdmin) {
    if (miss.length) h = `<div class="ab-in">${ALERT_ICO}<div class="ab-txt"><b>Belum mengisi report</b>${miss.map(x =>
      `<span class="ab-row"><span class="ab-day">${x.lbl[0].toUpperCase() + x.lbl.slice(1)} · ${shortD(x.d)}</span>${x.who.map(c =>
        `<button type="button" class="ab-name" data-alert-cc="${esc(c.id)}" data-alert-d="${x.d}">${esc(c.name)}</button>`).join("")}</span>`).join("")}</div></div>`;
  } else if (me && roleOf(me) !== "sup") {
    const mine = miss.filter(x => x.who.some(c => c.id === me.id));
    if (mine.length) h = `<div class="ab-in">${ALERT_ICO}<div class="ab-txt"><b>Kamu belum mengisi report ${mine.map(x => `${x.lbl} (${shortD(x.d)})`).join(" dan ")}</b>
      <span class="ab-row">Isi sekarang supaya rekap tim lengkap.</span></div>
      <button type="button" class="ab-go" data-alert-cc="${esc(me.id)}" data-alert-d="${mine[0].d}">Isi sekarang</button></div>`;
  }
  if (bar.dataset.h !== h) { bar.innerHTML = h; bar.dataset.h = h; }
  bar.hidden = !h;
  document.documentElement.style.setProperty("--abh", h && innerWidth >= 760 ? bar.offsetHeight + "px" : "0px");
}
function renderAll() {
  document.body.classList.toggle("home", !S.view);
  renderAlert();
  renderRail();
  renderSide();
  renderRange();
  renderHero(); renderNav(); renderOtPanel(); renderPeople(); renderPersonTop(); renderCal(); renderSummary();
  const key = [S.view, S.sel, curBrand(), S.ccs.length, S.isAdmin].join("|"), dp = $("dayPanel");
  if (!(dp.contains(document.activeElement) && key === lastDay && document.activeElement.tagName !== "BUTTON")) renderDay();
  lastDay = key;
  const ae = document.activeElement;
  if (!($("setBox").contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName))) renderSettings();
}

/* ---------------- koneksi ke Google Sheets ---------------- */
async function api(action, payload = {}, noSession, keepalive) {
  if (!noSession && !SESSION) { showLogin(); throw { error: "auth" }; }
  let res, j;
  for (let attempt = 0; ; attempt++) {
    try { res = await fetch(SCRIPT_URL, { method: "POST", body: JSON.stringify({ action, session: SESSION, ...payload }), keepalive: !!keepalive }); }
    catch (e) { throw { error: "network" }; }
    try { j = await res.json(); } catch (e) { throw { error: "server", detail: "Respon bukan JSON. Cek Deploy Apps Script (akses: Anyone)." }; }
    // Google Sheet sedang dirapikan: tunggu sebentar lalu coba lagi otomatis
    if (j && j.error === "busy" && attempt < 4) { const ss = $("saveState"); if (ss) ss.textContent = "Menunggu Google Sheet…"; await new Promise(r => setTimeout(r, 3000 + attempt * 2000)); continue; }
    break;
  }
  if (j && j.error) { if (j.error === "auth" && !noSession) { SESSION = ""; ls.del("sess"); showLogin("Sesi login sudah berakhir. Silakan masuk lagi dengan Gmail."); } throw j; }
  return j;
}
const errMsg = (e, own) => e && e.error === "busy" ? "Google Sheet sedang dirapikan, coba simpan lagi sebentar" : e && e.error === "forbidden" ? own : e && e.error === "network" ? "Gagal tersambung, periksa koneksi internet" : e && e.error === "auth" ? "Silakan masuk lagi" : "Gagal menyimpan, coba lagi";

const qE = {}, qT = {}; let qC = Promise.resolve();
/* Antrean simpan di perangkat: setiap report disimpan dulu di HP/laptop, lalu dikirim ke Google Sheets.
   Kalau gagal (sinyal putus, Google Sheet sibuk, sesi habis, halaman di-refresh/ditutup) report TIDAK hilang:
   tetap tampil dan dikirim ulang otomatis sampai berhasil. */
const OUTBOX_KEY = "outbox";
const outbox = (() => { try { return JSON.parse(ls.get(OUTBOX_KEY) || "{}") || {}; } catch (e) { return {}; } })();
const saveOutbox = () => ls.set(OUTBOX_KEY, JSON.stringify(outbox));
const FORBID = {
  brand_not_assigned: "brand ini belum terdaftar untukmu. Minta atasan menambahkan brand ini di Pengaturan tim",
  not_owner: "kamu hanya bisa mengisi report milikmu sendiri",
  unknown_member: "nama ini tidak ada lagi di daftar tim",
  supervisor_no_report: "jabatan pengawas tidak mengisi report",
  bad_date: "tanggal tidak valid", bad_brand: "brand tidak dikenal"
};
let retryT = null, retryN = 0;
function unsentCount() { return Object.keys(outbox).length; }
function showUnsent() {
  const n = unsentCount(), box = $("unsent"); if (!box) return;
  box.hidden = !n || !S.ready;
  if (n) box.querySelector("span").textContent = `${n} report belum terkirim ke Google Sheets. Tersimpan aman di perangkat ini dan dikirim ulang otomatis — jangan hapus data browser.`;
}
function sendEntry(id) {
  const body = outbox[id]; if (!body) return Promise.resolve();
  const st = (txt, err) => { const x = $("saveState"); if (x && S.sel === body.date && document.querySelector(`#dayPanel [data-key="${id}"]`)) { x.textContent = txt; x.classList.toggle("err", !!err); } };
  qE[id] = (qE[id] || Promise.resolve()).then(() => outbox[id] === body ? api("saveEntry", { entry: body }, false, true) : null)
    .then(r => {
      if (!r) return;
      if (r.lemburStatus !== undefined) body.lemburStatus = r.lemburStatus;
      if (outbox[id] === body) { delete outbox[id]; saveOutbox(); }
      if (S.pending[id] === body) delete S.pending[id];
      retryN = 0; showUnsent();
      st((body._silent ? "Tersimpan otomatis " : "Tersimpan ") + new Date().toTimeString().slice(0, 5));
      if (!body._silent) toast(`Report ${body.brand} ${shortD(body.date)} tersimpan${body.lemburStatus === "pending" ? " · lembur menunggu ACC atasan" : ""}`);
    })
    .catch(e => {
      if (e && e.error === "forbidden") {
        // ditolak server (bukan masalah jaringan): tidak dikirim ulang, tampilkan alasannya
        if (outbox[id] === body) { delete outbox[id]; saveOutbox(); }
        if (S.pending[id] === body) delete S.pending[id];
        st("Ditolak", true); toast("Report tidak bisa disimpan: " + (FORBID[e.detail] || e.detail || "tidak punya izin"), 8000);
        showUnsent(); refresh(); return;
      }
      st(e && e.error === "auth" ? "Belum tersimpan · masuk lagi untuk mengirim" : "Belum tersimpan · dikirim ulang otomatis", true);
      showUnsent(); scheduleRetry();
    });
  return qE[id];
}
function scheduleRetry() {
  if (retryT || !unsentCount()) return;
  const wait = [5, 15, 30, 60, 120][Math.min(retryN, 4)] * 1000; retryN++;
  retryT = setTimeout(() => { retryT = null; drainOutbox(); }, wait);
}
function drainOutbox() {
  if (!SESSION) return;
  clearTimeout(retryT); retryT = null;
  Object.keys(outbox).forEach(id => { S.pending[id] = outbox[id]; sendEntry(id); });
}
function saveEntry(cc, s, b, d, silent) {
  const id = ekey(cc, s, b), old = S.entries[id] || {};
  const body = { key: id, cc, date: s, brand: b, ...d, by: S.email, updatedAt: new Date().toISOString() };
  // lembur: diisi sendiri → menunggu ACC, diisi atasan → disetujui, tidak berubah → status lama
  body.lemburStatus = !(+d.lembur > 0) ? "" : S.isAdmin ? "acc" : (+old.lembur === +d.lembur && lstat(old)) ? lstat(old) : "pending";
  if (body.lemburStatus === "acc" && S.isAdmin) body.lemburBy = S.email; else if (+old.lembur === +d.lembur) body.lemburBy = old.lemburBy || "";
  Object.defineProperty(body, "_silent", { value: !!silent, enumerable: false, writable: true });
  S.entries[id] = body; S.pending[id] = body; outbox[id] = body; saveOutbox();
  if (!silent) lastDay = ""; renderAll();
  sendEntry(id);
}
setInterval(() => renderAlert(), 60000);
window.addEventListener("online", () => { retryN = 0; drainOutbox(); });
$("unsentBtn").addEventListener("click", () => { retryN = 0; drainOutbox(); toast("Mengirim ulang report…"); });
// halaman ditutup / di-refresh / pindah aplikasi: kirim isian yang belum sempat tersimpan
const flushNow = () => { if (AUTO.flush) AUTO.flush(); };
window.addEventListener("pagehide", flushNow);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushNow(); });
window.addEventListener("beforeunload", flushNow);
async function deleteEntry(cc, s, b) {
  const k = ekey(cc, s, b);
  try {
    await (qE[k] || Promise.resolve());
    await api("deleteEntry", { cc, date: s, brand: b });
    delete S.entries[k]; delete S.pending[k]; if (outbox[k]) { delete outbox[k]; saveOutbox(); } S.lemburPending = (S.lemburPending || []).filter(e => ekey(e.cc, e.date, e.brand) !== k);
    lastDay = ""; renderAll(); toast(`Report ${b} ${shortD(s)} dihapus`);
  } catch (e) { toast(errMsg(e, "Kamu hanya bisa menghapus report milikmu sendiri")); }
}
async function approveLembur(keys, decision) {
  const prev = {};
  keys.forEach(k => { const e = S.entries[k] || (S.lemburPending || []).find(x => ekey(x.cc, x.date, x.brand) === k); if (e) { prev[k] = { e, st: e.lemburStatus, by: e.lemburBy }; e.lemburStatus = decision; e.lemburBy = S.email; } });
  S.lemburPending = (S.lemburPending || []).filter(e => !keys.includes(ekey(e.cc, e.date, e.brand)));
  lastDay = ""; renderAll();
  try {
    const r = await api("approveLembur", { keys, decision });
    toast(`${r.count} lembur ${decision === "acc" ? "disetujui" : "ditolak"}`);
  } catch (e) {
    Object.values(prev).forEach(p => { p.e.lemburStatus = p.st; p.e.lemburBy = p.by; });
    toast(errMsg(e, "Hanya atasan dan pengawas yang bisa ACC lembur")); refresh();
  }
}
function saveTarget(cc, b, wk, val) {
  const id = cc + "_" + b + "_" + wk, n = Math.max(0, parseInt(val) || 0); if (n === tgt(cc, b, wk)) return;
  const v = { cc, brand: b, week: wk, target: n }; S.targets[id] = v; S.pendingT[id] = v;
  qT[id] = (qT[id] || Promise.resolve()).then(() => api("saveTarget", { cc, brand: b, week: wk, target: n }))
    .then(() => { if (S.pendingT[id] === v) delete S.pendingT[id]; toast(`Target ${b} minggu ${shortD(wk)} tersimpan`); renderAll(); })
    .catch(e => { delete S.pendingT[id]; toast(errMsg(e, "Hanya atasan yang bisa mengisi target")); });
}
function saveAbsence(cc, dates, status, note) {
  const prev = {};
  dates.forEach(d => { const k = cc + "_" + d; prev[k] = S.absen[k]; if (status) S.absen[k] = S.pendingA[k] = { cc, date: d, status, note, by: S.email, updatedAt: new Date().toISOString() }; else { delete S.absen[k]; S.pendingA[k] = null; } });
  lastDay = ""; renderAll();
  api("saveAbsence", { cc, dates, status, note })
    .then(() => { dates.forEach(d => delete S.pendingA[cc + "_" + d]); toast(status ? `${status} tercatat${dates.length > 1 ? " untuk " + dates.length + " hari" : ""}` : "Kehadiran diubah menjadi Hadir"); })
    .catch(e => { Object.entries(prev).forEach(([k, v]) => { delete S.pendingA[k]; if (v) S.absen[k] = v; else delete S.absen[k]; }); lastDay = ""; renderAll(); toast(e && e.detail === "alpha_admin_only" ? "Alpha hanya bisa diisi atau diubah atasan" : errMsg(e, "Kamu hanya bisa mengisi kehadiranmu sendiri")); });
}
async function moveEntry(cc, s, from, to) {
  const k = ekey(cc, s, from), nk = ekey(cc, s, to);
  if (S.entries[nk]) { toast(`Sudah ada report ${to} di tanggal ini. Hapus isinya dulu atau pilih brand lain.`); return; }
  try {
    await (qE[k] || Promise.resolve());
    await api("moveEntry", { cc, date: s, from, to });
    const e = S.entries[k]; delete S.entries[k]; delete S.pending[k];
    if (e) S.entries[nk] = { ...e, brand: to, key: nk };
    S.brandSel[S.view] = to; lastDay = ""; renderAll(); toast(`Report dipindahkan ke ${to}`);
  } catch (e) { toast(e && e.detail === "target_exists" ? `Sudah ada report ${to} di tanggal ini` : errMsg(e, "Kamu tidak bisa memindahkan report ke brand itu")); }
}
function saveCfg() {
  renderAll(); S.teamDirty++;
  const ccs = S.ccs.map(c => ({ id: c.id, name: c.name, jabatan: c.jabatan || "Content Creator", brand: brandList(c.brand).join(", "), email: low(c.email) }));
  qC = qC.then(() => api("saveTeam", { ccs })).then(() => toast("Pengaturan tersimpan")).catch(e => toast(errMsg(e, "Hanya atasan yang bisa mengubah pengaturan"))).finally(() => { S.teamDirty--; });
}

async function refresh() {
  if (!SESSION) return;
  const my = ++S.seq, R0 = range(), RR = rekap(), start = R0.start < RR.first ? R0.start : RR.first, end = R0.end > RR.last ? R0.end : RR.last;
  let r;
  try { r = await api("load", { start, end }); }
  catch (e) {
    if (my !== S.seq) return;
    if (e.error === "not_member") { SESSION = ""; ls.del("sess"); showLogin(`${e.email || "Gmail ini"} belum ada di daftar tim. Minta atasan menambahkan Gmail ini di Pengaturan atasan (atau sheet "Anggota").`, "Akun belum terdaftar"); return; }
    if (e.error === "auth") return;
    if (!S.ready) showGate("Gagal memuat", e.error === "network" ? "Periksa koneksi internet lalu muat ulang halaman." : "Server belum siap: " + (e.detail || e.error) + ". Cek pengaturan Apps Script di PANDUAN.md.");
    else { $("notice").hidden = false; $("notice").textContent = "Koneksi ke Google Sheets terputus, mencoba lagi otomatis…"; }
    return;
  }
  if (my !== S.seq) return;
  $("notice").hidden = true;
  { const pw = prevWork(TODAY);
    if (!(start <= pw && TODAY <= end)) api("load", { start: pw, end: TODAY }).then(x => {
      S.recent = { e: x.entries || [], a: x.absences || [] }; renderAlert();
    }).catch(() => {});
    else S.recent = null; }
  S.email = r.email; S.isAdmin = !!r.isAdmin; S.me = r.me || ""; S.sheetUrl = r.sheetUrl || ""; $("sheetBtn").hidden = !S.sheetUrl;
  if (!S.teamDirty) S.ccs = (r.ccs || []).map(c => ({ ...c })).sort(teamSort);
  // report yang belum terkirim (tersimpan di perangkat) tetap ditampilkan & dikirim ulang
  Object.keys(outbox).forEach(k => { const o = outbox[k]; if (o.by && S.email !== o.by && r.email !== o.by) return; if (!S.pending[k]) S.pending[k] = o; });
  const ent = {}; (r.entries || []).forEach(e => { ent[ekey(e.cc, e.date, e.brand)] = e; }); Object.assign(ent, S.pending); S.entries = ent;
  const tg = {}; (r.targets || []).forEach(t => { tg[t.cc + "_" + t.brand + "_" + t.week] = t; }); Object.assign(tg, S.pendingT); S.targets = tg;
  S.lemburPending = (r.lemburPending || []).filter(e => !S.pending[ekey(e.cc, e.date, e.brand)]);
  S.coverVer = r.coverVer || "";
  const ab = {}; (r.absences || []).forEach(a => { ab[a.cc + "_" + a.date] = a; }); Object.entries(S.pendingA).forEach(([k, v]) => { if (v) ab[k] = v; else delete ab[k]; }); S.absen = ab;
  const first = !S.ready; S.ready = true;
  if (first) {
    if (S.view && !ccById(S.view)) S.view = "";
    if (!S.view && S.me && roleOf(ccById(S.me)) !== "sup" && !S.isAdmin) S.view = S.me;
    if (S.view && roleOf(ccById(S.view)) === "sup") S.view = "";
    if (!S.ccs.length && S.isAdmin) $("setBox").open = true;
  }
  $("userEmail").textContent = S.email; $("nav").hidden = false;
  $("gate").hidden = true; $("app").hidden = false;
  S.serverVer = r.version || "";
  if (S.isAdmin && S.serverVer !== SERVER_VER) { $("notice").hidden = false; $("notice").textContent = `Apps Script masih ${S.serverVer || "versi lama"}. Tempel Code.gs ${SERVER_VER} terbaru ke Kode.gs, jalankan setupAwal, lalu Deploy → New version (lihat PANDUAN.md).`; }
  renderAll();
  showUnsent();
  if (first && unsentCount()) drainOutbox();
  syncPhotos();
}
setInterval(() => { if (document.visibilityState === "visible" && S.ready && !AUTO.flush) refresh(); }, POLL_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.ready) refresh(); });

/* ---------------- login (sekali, diingat 90 hari) ---------------- */
function showGate(title, text, showBtn) {
  $("gate").hidden = false; $("app").hidden = true; $("nav").hidden = true;
  $("gateTitle").textContent = title; $("gateText").textContent = text; $("gbtn").hidden = !showBtn;
  const h = $("hero"); h.className = "hero solo";
  h.innerHTML = `<div class="hero-l"><span class="hpill">Divisi Creative Indogroup</span><h1>Daily Report<br>Creative</h1><p class="hsub">Laporan harian tim konten, desain grafis dan admin.</p></div>`;
}
let gsiReady = false;
function showLogin(msg, title) {
  S.ready = false;
  showGate(title || "Masuk ke Daily Report", msg || "Gunakan akun Gmail yang sudah didaftarkan atasan. Cukup sekali, perangkat ini akan diingat selama 90 hari.", true);
  (function wait(n) {
    if (window.google?.accounts?.id) {
      if (!gsiReady) { google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onCredential, auto_select: false, cancel_on_tap_outside: true, use_fedcm_for_prompt: true }); gsiReady = true; }
      $("gbtn").innerHTML = ""; google.accounts.id.renderButton($("gbtn"), { theme: "outline", size: "large", shape: "pill", text: "signin_with", locale: "id" });
    } else if (n > 100) showGate("Gagal memuat login Google", "Periksa koneksi internet lalu muat ulang halaman.");
    else setTimeout(() => wait(n + 1), 100);
  })(0);
}
async function onCredential(resp) {
  if (!resp || !resp.credential) { toast("Login gagal, coba lagi"); return; }
  showGate("Memuat data…", "Sebentar, sedang mengambil data tim dari Google Sheets.");
  try {
    const r = await api("login", { idToken: resp.credential }, true);
    SESSION = r.session; ls.set("sess", SESSION);
    S.pending = {}; S.pendingT = {};
    retryN = 0;
    refresh();
  } catch (e) {
    if (e.error === "not_member") showLogin(`${e.email || "Gmail ini"} belum ada di daftar tim. Minta atasan menambahkan Gmail ini di Pengaturan atasan (atau sheet "Anggota").`, "Akun belum terdaftar");
    else if (e.error === "auth") showLogin("Login Google tidak valid (" + (e.detail || "") + "). Cek GOOGLE_CLIENT_ID di Code.gs dan config.js harus sama.", "Login gagal");
    else showLogin(e.error === "network" ? "Gagal tersambung. Periksa koneksi internet lalu coba lagi." : "Server belum siap: " + (e.detail || e.error), "Login gagal");
  }
}
function logout() {
  SESSION = ""; ls.del("sess"); ls.del("view");
  S.ready = false; S.email = ""; S.entries = {}; S.targets = {}; S.absen = {}; S.ccs = []; S.view = ""; S.me = "";
  if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
  showLogin();
}
function configProblems() {
  if (!CFG.ok) return ["File config.js tidak bisa dibaca. Kemungkinan ada tanda kutip \" atau titik koma yang ikut terhapus saat mengedit."];
  const p = [];
  if (!SCRIPT_URL || /GANTI/i.test(SCRIPT_URL)) p.push("SCRIPT_URL belum diganti dengan link Web App.");
  else if (/\/dev$/.test(SCRIPT_URL)) p.push("SCRIPT_URL memakai link berakhiran /dev. Gunakan link Web App yang berakhiran /exec.");
  else if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(SCRIPT_URL)) p.push("SCRIPT_URL bukan link Web App. Bentuk yang benar: https://script.google.com/macros/s/…/exec");
  if (!GOOGLE_CLIENT_ID || /GANTI/i.test(GOOGLE_CLIENT_ID)) p.push("GOOGLE_CLIENT_ID belum diganti dengan Client ID.");
  else if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID)) p.push("GOOGLE_CLIENT_ID tidak sesuai format (123456789012-abc….apps.googleusercontent.com).");
  return p;
}

/* ---------------- event ---------------- */
const flushAuto = () => { if (AUTO.flush) AUTO.flush(); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAuto(); });
addEventListener("pagehide", flushAuto);
document.addEventListener("pointerdown", e => { if (AUTO.flush && !e.target.closest("#dayForm")) flushAuto(); }, true);

function openView(id) {
  flushAuto(); S.view = id || ""; ls.set("view", S.view); lastDay = ""; renderAll(); scrollTo({ top: 0, behavior: RM });
}
document.addEventListener("click", e => {
  const al = e.target.closest("[data-alert-cc]");
  if (al) { S.sel = al.dataset.alertD; S.month = S.sel.slice(0, 7); openView(al.dataset.alertCc); refresh();
    setTimeout(() => $("dayPanel").scrollIntoView({ behavior: RM, block: "start" }), 60); return; }
  const o = e.target.closest("[data-open]"); if (o) { openView(o.dataset.open); return; }
  if (e.target.closest("[data-home]")) { openView(""); return; }
  const ph = e.target.closest("[data-photo]"); if (ph) { const inp = $("photoIn"); inp.dataset.cc = ph.dataset.photo; inp.value = ""; inp.click(); return; }
  const bt = e.target.closest("[data-btab]"); if (bt) { flushAuto(); S.brandSel[S.view] = bt.dataset.btab; lastDay = ""; renderAll(); return; }
});
$("otPanel").addEventListener("click", e => {
  const b = e.target.closest("[data-lk]"); if (b) { approveLembur([b.dataset.lk], b.dataset.ld); return; }
  if (e.target.closest("[data-okall]")) { const keys = (S.lemburPending || []).map(x => ekey(x.cc, x.date, x.brand)); if (keys.length) approveLembur(keys, "acc"); }
});
$("ccJab").addEventListener("change", e => { $("ccJabOther").hidden = e.target.value !== "__other"; if (e.target.value === "__other") $("ccJabOther").focus(); });
$("photoIn").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; if (f) openCropper(e.target.dataset.cc, f); });
cropInit();
$("ccSel").addEventListener("change", e => openView(e.target.value));
$("brandF").addEventListener("change", e => { S.brandF = e.target.value; ls.set("brandF", S.brandF); renderAll(); });
$("brandChips").addEventListener("click", e => { const b = e.target.closest("[data-bf]"); if (!b) return; S.brandF = b.dataset.bf; ls.set("brandF", S.brandF); renderAll(); });
document.addEventListener("change", e => { const t = e.target.closest("[data-tcc]"); if (t) saveTarget(t.dataset.tcc, t.dataset.tb, t.dataset.tw, t.value); });
$("cal").addEventListener("click", e => {
  const c = e.target.closest("[data-d]"); if (!c) return;
  S.sel = c.dataset.d; const m = S.sel.slice(0, 7);
  if (m !== S.month) { S.month = m; refresh(); }
  renderAll(); if (innerWidth < 900) $("dayPanel").scrollIntoView({ behavior: RM, block: "start" });
});
const shift = k => { flushAuto(); let [y, m] = S.month.split("-").map(Number); m += k; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } S.month = y + "-" + pad(m); S.sel = S.month === TODAY.slice(0, 7) ? TODAY : S.month + "-01"; renderAll(); refresh(); };
$("prevM").addEventListener("click", () => shift(-1)); $("nextM").addEventListener("click", () => shift(1));
$("logoutBtn").addEventListener("click", () => { flushAuto(); setTimeout(logout, 300); });
$("sheetBtn").addEventListener("click", () => { if (S.sheetUrl) window.open(S.sheetUrl, "_blank", "noopener"); });
$("exportBtn").addEventListener("click", () => exportXlsx());

// pengaturan atasan
$("ccBrand").addEventListener("click", e => { const b = e.target.closest("[data-bc]"); if (!b) return; const box = $("ccBrand"); const l = brandList(box.dataset.val); const v = b.dataset.bc; box.dataset.val = (l.includes(v) ? l.filter(x => x !== v) : l.concat(v)).join(", "); b.setAttribute("aria-pressed", brandList(box.dataset.val).includes(v)); });
$("ccForm").addEventListener("submit", e => {
  e.preventDefault(); const n = $("ccName").value.trim(); if (!n) { $("ccName").focus(); return; }
  const em = low($("ccEmail").value); if (em && S.ccs.some(c => low(c.email) === em)) { toast("Gmail itu sudah dipakai anggota lain"); return; }
  let id = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cc"; while (ccById(id)) id += "-2";
  const jab = $("ccJab").value === "__other" ? ($("ccJabOther").value.trim() || "Lainnya") : $("ccJab").value;
  S.ccs.push({ id, name: n, jabatan: jab, brand: $("ccBrand").dataset.val || "", email: em, photoVer: "" }); S.ccs.sort(teamSort);
  $("ccName").value = ""; $("ccEmail").value = ""; $("ccJabOther").value = ""; $("ccJabOther").hidden = true; $("ccJab").value = "Content Creator"; $("ccBrand").dataset.val = ""; saveCfg();
  toast(`${n} ditambahkan (${ROLE_LABEL[roleOf({ jabatan: jab })]})`);
});
$("ccList").addEventListener("change", e => {
  const t = e.target.closest("[data-f]"); if (!t) return; const c = ccById(t.dataset.cid); if (!c) return;
  const f = t.dataset.f, v = f === "email" ? low(t.value) : t.value.trim();
  if (f === "email" && v && S.ccs.some(x => x !== c && low(x.email) === v)) { toast("Gmail itu sudah dipakai anggota lain"); t.value = c.email || ""; return; }
  if (f === "name" && !v) { t.value = c.name; return; }
  if (c[f] === v) return;
  if (f === "jabatan" && v === "__other") { const box = t.parentElement.querySelector("[data-f='jabatanOther']"); if (box) { box.hidden = false; box.focus(); } return; }
  c[f === "jabatanOther" ? "jabatan" : f] = f === "jabatanOther" ? (v || "Lainnya") : v; t.blur(); S.ccs.sort(teamSort); saveCfg();
});
$("ccList").addEventListener("click", e => {
  const bc = e.target.closest("[data-bc]");
  if (bc) { const c = ccById(bc.closest(".bchips").dataset.cid); if (!c) return; const l = brandList(c.brand), v = bc.dataset.bc; c.brand = (l.includes(v) ? l.filter(x => x !== v) : l.concat(v)).join(", "); saveCfg(); return; }
  const b = e.target.closest("[data-rm]"); if (!b) return; const id = b.dataset.rm;
  if (S.armed !== id) { S.armed = id; renderSettings(); setTimeout(() => { if (S.armed === id) { S.armed = null; renderSettings(); } }, 3000); return; }
  S.armed = null; S.ccs = S.ccs.filter(c => c.id !== id); if (S.view === id) S.view = ""; saveCfg(); toast("Anggota dihapus dari daftar");
});

/* ---------------- export Excel ---------------- */
function loadExcel() {
  if (window.ExcelJS) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js"; s.onload = () => window.ExcelJS ? res() : rej(); s.onerror = rej; document.head.appendChild(s); });
}
async function exportXlsx() {
  const btn = $("exportBtn"); btn.disabled = true; btn.textContent = "Menyiapkan…";
  try {
    await loadExcel();
    const { first, last, start, end } = range(); const [y, m] = S.month.split("-").map(Number); const periode = BULAN[m - 1] + " " + y;
    const wb = new ExcelJS.Workbook(); wb.creator = "Daily Report Creative Indogroup";
    const BLUE = "FF5A6FA7", SOFT = "FFE6EAF5", GREY = "FFF1F1EE", SUBT = "FFEFEDDE", DARK = "FF23252F", LINE = { style: "thin", color: { argb: "FFD9D8D3" } };
    const box = { top: LINE, left: LINE, bottom: LINE, right: LINE };
    const fillC = argb => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
    const head = row => { row.eachCell(c => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = fillC(DARK); c.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; c.border = box; }); row.height = 30; };
    const paint = (row, argb, font) => row.eachCell({ includeEmpty: true }, c => { c.fill = fillC(argb); c.border = box; if (font) c.font = font; });
    const title = (ws, text, cols) => { ws.mergeCells(1, 1, 1, cols); const c = ws.getCell("A1"); c.value = text; c.font = { bold: true, size: 14, color: { argb: BLUE } }; };
    const days = []; for (let s = first; s <= last; s = add(s, 1)) days.push(s);
    const mons = []; for (let w = start; w <= end; w = add(w, 7)) mons.push(w);
    const all = Object.values(S.entries).filter(e => ccById(e.cc));
    const inMonth = all.filter(e => e.date >= first && e.date <= last);
    const xd = v => { const [a, b, c] = v.split("-").map(Number); return new Date(Date.UTC(a, b - 1, c)); }; // tanggal Excel tanpa geser zona waktu
    const fmtTs = t => { if (!t) return ""; const d = new Date(t); return ds(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
    const bsort = (a, b) => CODES.indexOf(a.brand) - CODES.indexOf(b.brand);
    const setLink = (cell, links) => { if (links.length === 1) { cell.value = { text: links[0], hyperlink: links[0] }; cell.font = { color: { argb: BLUE }, underline: true }; } else cell.value = links.join("\n"); };

    // 1. Rekap per orang per brand
    const rk = wb.addWorksheet("Rekap", { views: [{ state: "frozen", ySplit: 3 }] });
    const rkCols = [["Nama", 22], ["Jabatan", 17], ["Brand", 9], ["Satuan", 9], ["Target bulan*", 12], ["Total", 10], ["Capaian", 10], ["Facebook", 10], ["YouTube", 10], ["Shopee", 10], ["Hari mengisi", 11], ["Lembur (jam)", 11], ["Kendala", 9]];
    rk.columns = rkCols.map(c => ({ width: c[1] })); title(rk, "REKAP DAILY REPORT – ALL CREATIVE · " + periode.toUpperCase(), rkCols.length);
    rk.getCell("A2").value = "* Target bulan = jumlah target mingguan (Senin–Minggu) yang diisi atasan, sudah dikurangi hari cuti/izin/sakit"; rk.getCell("A2").font = { italic: true, size: 9, color: { argb: "FF6A6C78" } };
    rk.getRow(3).values = rkCols.map(c => c[0]); head(rk.getRow(3));
    let r = 4;
    workers().forEach((c, ci) => {
      const role = roleOf(c);
      brandsOf(c).forEach(b => {
        const es = inMonth.filter(e => e.cc === c.id && e.brand === b), tb = mons.reduce((a, w) => a + tgtEff(c.id, b, w), 0), tot = sum(es, "qty");
        if (!es.length && !tb) return;
        const row = rk.getRow(r++);
        row.values = [c.name, c.jabatan || "", b, UNIT[role], tb, tot, tb ? tot / tb : "", role === "admin" ? sum(es, "fb") : "", role === "admin" ? sum(es, "yt") : "", role === "admin" ? sum(es, "shopee") : "", new Set(es.map(e => e.date)).size, sumOt(es), es.filter(e => e.kendala).length];
        row.getCell(7).numFmt = "0%"; paint(row, ci % 2 ? GREY : "FFFFFFFF");
      });
    });
    if (r > 4) {
      const t = rk.getRow(r); const L = r - 1;
      t.values = ["ALL CREATIVE", "", "", "konten", { formula: `SUM(E4:E${L})` }, { formula: `SUM(F4:F${L})` }, { formula: `IF(E${r}=0,"",F${r}/E${r})` }, { formula: `SUM(H4:H${L})` }, { formula: `SUM(I4:I${L})` }, { formula: `SUM(J4:J${L})` }, "", { formula: `SUM(L4:L${L})` }, { formula: `SUM(M4:M${L})` }];
      t.getCell(7).numFmt = "0%"; paint(t, SOFT, { bold: true });
    }

    // 2. Ringkasan mingguan
    const sm = wb.addWorksheet("Ringkasan Mingguan");
    const smCols = [["Minggu", 12], ["Periode", 22], ["Video (CC)", 12], ["Desain (DG)", 12], ["Facebook", 11], ["YouTube", 11], ["Shopee", 11], ["Total upload (Admin)", 14], ["Lembur (jam)", 12]];
    sm.columns = smCols.map(c => ({ width: c[1] })); title(sm, "RINGKASAN PER MINGGU · " + periode.toUpperCase(), smCols.length);
    sm.getRow(3).values = smCols.map(c => c[0]); head(sm.getRow(3));
    const agg = es => { const by = q => es.filter(e => roleOf(ccById(e.cc)) === q); const a = by("admin"); return [sum(by("cc"), "qty"), sum(by("dg"), "qty"), sum(a, "fb"), sum(a, "yt"), sum(a, "shopee"), sum(a, "qty"), sumOt(es)]; };
    mons.forEach((w, i) => { const row = sm.getRow(4 + i); row.values = ["Minggu " + (i + 1), shortD(w) + " – " + shortD(add(w, 6)), ...agg(all.filter(e => e.date >= w && e.date <= add(w, 6)))]; paint(row, i % 2 ? GREY : "FFFFFFFF"); });
    const smT = sm.getRow(4 + mons.length); smT.values = ["Total " + BULAN[m - 1], "tanggal 1–" + pd(last).getDate(), ...agg(inMonth)]; paint(smT, BLUE, { bold: true, color: { argb: "FFFFFFFF" } });

    // 2b. Rekap per brand
    const rb = wb.addWorksheet("Rekap Brand");
    const rbCols = [["Brand", 9], ["Nama brand", 20], ["Video (CC)", 12], ["Desain (DG)", 12], ["Upload Admin", 13], ["Facebook", 11], ["YouTube", 11], ["Shopee", 11], ["File data", 11], ["Orang mengisi", 13], ["Lembur disetujui (jam)", 16]];
    rb.columns = rbCols.map(c => ({ width: c[1] })); title(rb, "REKAP PER BRAND · " + periode.toUpperCase(), rbCols.length);
    rb.getRow(3).values = rbCols.map(c => c[0]); head(rb.getRow(3));
    const brAgg = es => { const by = q => es.filter(e => roleOf(ccById(e.cc)) === q), a = by("admin"); return [sum(by("cc"), "qty"), sum(by("dg"), "qty"), sum(a, "qty"), sum(a, "fb"), sum(a, "yt"), sum(a, "shopee"), sumFiles(es), new Set(es.map(e => e.cc)).size, sumOt(es)]; };
    const workEs = inMonth.filter(e => roleOf(ccById(e.cc)) !== "sup");
    CODES.forEach((b, i) => { const row = rb.getRow(4 + i); row.values = [b, BNAME[b], ...brAgg(workEs.filter(e => e.brand === b))]; paint(row, i % 2 ? GREY : "FFFFFFFF"); });
    const rbT = rb.getRow(4 + CODES.length); rbT.values = ["Total", "Semua brand", ...brAgg(workEs)]; paint(rbT, BLUE, { bold: true, color: { argb: "FFFFFFFF" } });

    // 3. Sheet per orang
    const used = new Set(["Rekap", "Ringkasan Mingguan", "Rekap Brand", "Raw Data", "Kehadiran"]);
    workers().forEach(c => {
      let nm = (c.name || "CC").replace(/[\\\/\?\*\[\]:]/g, " ").slice(0, 31).trim() || "CC"; let k = 2; while (used.has(nm)) nm = nm.slice(0, 28) + " " + (k++); used.add(nm);
      const role = roleOf(c), u = UNIT[role], bs = brandsOf(c);
      const cols = [["No", 5], ["Hari", 9], ["Tanggal", 12], ["Brand", 8]];
      if (role === "admin") cols.push(["Facebook", 10], ["YouTube", 10], ["Shopee", 10], ["Total upload", 11]);
      else if (role === "dg") cols.push(["Jumlah desain", 11], ["Jenis", 14], ["Desain campaign", 26]);
      else cols.push(["Jumlah video", 11]);
      cols.push(["File data", 9]);
      cols.push(["Target harian", 10], ["Status", 15], ["Tugas harian", 46], ["Link hasil kerja", 42], ["Kendala", 28], ["Solusi", 28], ["Lembur (jam)", 10], ["Diisi pada", 16]);
      const L = cols.length, iQty = role === "admin" ? 8 : 5, iT = cols.findIndex(x => x[0] === "Target harian") + 1, iSt = iT + 1, iLink = iSt + 2, iKend = iSt + 3, iOt = L - 1;
      const ws = wb.addWorksheet(nm, { views: [{ state: "frozen", ySplit: 7, xSplit: 3 }] });
      ws.columns = cols.map(x => ({ width: x[1] })); title(ws, "DAILY REPORT – " + (c.name || "").toUpperCase(), L);
      [["Nama", c.name], ["Jabatan", c.jabatan || "-"], ["Brand", bs.map(b => b + " (" + BNAME[b] + ")").join(", ")], ["Periode", periode]].forEach((p, i) => {
        const row = ws.getRow(2 + i); row.getCell(1).value = p[0]; row.getCell(1).font = { bold: true, color: { argb: "FF6A6C78" } }; ws.mergeCells(2 + i, 2, 2 + i, 6); row.getCell(2).value = p[1];
      });
      ws.getRow(7).values = cols.map(x => x[0]); head(ws.getRow(7));
      let row = 8, no = 0, wkN = 1, wT = 0, wO = 0, mT = 0, mO = 0;
      const subtotal = s => {
        const wk = monday(s), t = bs.reduce((a, b) => a + tgtEff(c.id, b, wk), 0), rr = ws.getRow(row++), v = [];
        v[2] = "Total minggu ke-" + wkN; v[iQty] = wT; v[iT] = t || ""; v[iSt] = t ? (wT >= t ? "Tercapai" : "Kurang " + (t - wT)) : "Target belum diisi"; v[iOt] = wO; rr.values = v;
        ws.mergeCells(rr.number, 2, rr.number, 4); paint(rr, SUBT, { bold: true });
        rr.getCell(iSt).font = { bold: true, color: { argb: t && wT >= t ? "FF3D7B52" : "FFB23B32" } }; wkN++; wT = 0; wO = 0;
      };
      days.forEach(s => {
        const d = pd(s), sun = d.getDay() === 0, es = inMonth.filter(e => e.cc === c.id && e.date === s).sort(bsort);
        const wk = monday(s);
        (es.length ? es : [null]).forEach(e => {
          no++;
          const dT = e ? Math.round(tgt(c.id, e.brand, wk) / 6 * 10) / 10 : 0;
          const ab = absOf(c.id, s);
          const st = e ? (dT ? (e.qty >= dT ? "Capai target" : "Di bawah target") : "Terisi") : ab ? ab.status : (sun ? "Libur" : "Belum diisi");
          const vals = [no, HARI[d.getDay()], xd(s), e ? e.brand : ""];
          if (role === "admin") vals.push(e ? e.fb : "", e ? e.yt : "", e ? e.shopee : "", e ? e.qty : "");
          else if (role === "dg") vals.push(e ? e.qty : "", e ? (e.jenis || []).join(" + ") : "", e ? (e.campaign || []).join(", ") : "");
          else vals.push(e ? e.qty : 0);
          vals.push(e ? filesOf(e) : 0);
          vals.push(dT || "", st, e ? e.tugas || "" : (ab ? ab.note || "" : ""), "", e ? e.kendala || "" : "", e ? e.solusi || "" : "", e ? otA(e) : 0, e ? fmtTs(e.updatedAt) : "");
          const rr = ws.getRow(row++); rr.values = vals; rr.getCell(3).numFmt = "dd/mm/yyyy";
          rr.eachCell({ includeEmpty: true }, x => { x.border = box; x.alignment = { vertical: "top", wrapText: true }; });
          rr.getCell(iSt).font = { bold: true, color: { argb: st === "Capai target" ? "FF3D7B52" : st === "Di bawah target" ? "FF9C6A12" : st === "Alpha" ? "FFB23B32" : "FF8A8FA3" } };
          if (sun && !e && !ab) paint(rr, GREY);
          if (!e && ab) paint(rr, ab.status === "Alpha" ? "FFF6DEDC" : "FFFBEFD6");
          if (e) { setLink(rr.getCell(iLink), e.links || []); if (e.kendala) rr.getCell(iKend).fill = fillC("FFFBEFD6"); wT += e.qty; wO += otA(e); mT += e.qty; mO += otA(e); }
        });
        if (sun || s === last) subtotal(s);
      });
      const tr = ws.getRow(row + 1), v = []; v[2] = "TOTAL " + periode.toUpperCase(); v[iQty] = mT; v[iOt] = mO; tr.values = v; ws.mergeCells(tr.number, 2, tr.number, 4);
      paint(tr, BLUE, { bold: true, color: { argb: "FFFFFFFF" } });
      ws.autoFilter = { from: { row: 7, column: 1 }, to: { row: 7, column: L } };
      ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    });

    // 4. Kehadiran
    const kh = wb.addWorksheet("Kehadiran");
    const khCols = [["Nama", 22], ["Jabatan", 17], ["Cuti", 8], ["Izin", 8], ["Sakit", 8], ["Alpha", 8], ["Total", 8], ["Rincian tanggal", 70]];
    kh.columns = khCols.map(c => ({ width: c[1] })); title(kh, "KEHADIRAN · " + periode.toUpperCase(), khCols.length);
    kh.getRow(3).values = khCols.map(c => c[0]); head(kh.getRow(3));
    workers().forEach((c, i) => {
      const o = absCount(c.id, first, last), list = Object.values(S.absen).filter(a => a.cc === c.id && a.date >= first && a.date <= last).sort((a, b) => a.date.localeCompare(b.date));
      const row = kh.getRow(4 + i);
      row.values = [c.name, c.jabatan || "", o.Cuti, o.Izin, o.Sakit, o.Alpha, list.length, list.map(a => shortD(a.date) + " " + a.status + (a.note ? " (" + a.note + ")" : "")).join("; ")];
      paint(row, i % 2 ? GREY : "FFFFFFFF"); row.getCell(8).alignment = { wrapText: true, vertical: "top" };
    });
    used.add("Kehadiran");

    // 5. Raw data
    const raw = wb.addWorksheet("Raw Data", { views: [{ state: "frozen", ySplit: 1 }] });
    const rc = [["Tanggal", 12], ["Hari", 9], ["Nama", 20], ["Jabatan", 16], ["Brand", 8], ["Jumlah", 9], ["Satuan", 9], ["Facebook", 10], ["YouTube", 10], ["Shopee", 10], ["File data", 9], ["Target minggu", 11], ["Jenis", 14], ["Desain campaign", 26], ["Tugas harian", 46], ["Link", 42], ["Kendala", 28], ["Solusi", 28], ["Lembur (jam)", 10], ["Status lembur", 13], ["Diisi pada", 16]];
    raw.columns = rc.map(x => ({ width: x[1] })); raw.getRow(1).values = rc.map(x => x[0]); head(raw.getRow(1));
    inMonth.filter(e => roleOf(ccById(e.cc)) !== "sup").sort((a, b) => teamSort(ccById(a.cc), ccById(b.cc)) || a.date.localeCompare(b.date) || bsort(a, b)).forEach((e, i) => {
      const c = ccById(e.cc), role = roleOf(c), rr = raw.getRow(2 + i);
      rr.values = [xd(e.date), HARI[pd(e.date).getDay()], c.name, c.jabatan || "", e.brand, e.qty, UNIT[role], role === "admin" ? e.fb : "", role === "admin" ? e.yt : "", role === "admin" ? e.shopee : "", filesOf(e), tgt(c.id, e.brand, monday(e.date)) || "", (e.jenis || []).join(" + "), (e.campaign || []).join(", "), e.tugas || "", "", e.kendala || "", e.solusi || "", +e.lembur || 0, LSTAT[lstat(e)] || "", fmtTs(e.updatedAt)];
      rr.getCell(1).numFmt = "dd/mm/yyyy"; setLink(rr.getCell(16), e.links || []);
      rr.eachCell({ includeEmpty: true }, x => { x.border = box; x.alignment = { vertical: "top", wrapText: true }; });
    });
    raw.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: rc.length } };

    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a"); a.href = url; a.download = `Daily Report Creative ${periode}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("File Excel diunduh");
  } catch (e) { console.error(e); toast("Export gagal, coba lagi"); }
  finally { btn.disabled = false; btn.textContent = "Export Excel"; }
}

/* ---------------- mulai ---------------- */
(function init() {
  const prob = configProblems();
  if (prob.length) { showGate("Dashboard belum dihubungkan", "Yang perlu diperbaiki di file config.js:\n• " + prob.join("\n• ") + "\n\nSetelah Commit di GitHub, tunggu 1–2 menit lalu muat ulang halaman."); return; }
  if (SESSION) { showGate("Memuat data…", "Sebentar, sedang mengambil data tim dari Google Sheets."); refresh(); }
  else showLogin();
})();
