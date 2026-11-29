import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, addDoc, setDoc, getDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  setPersistence, inMemoryPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig, ADMIN_EMAIL } from "./firebase-config.js";

/* ---------------- helpers ---------------- */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const linkify = t => t.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
const formatBody = t => esc(t).split(/\n{2,}/).map(p => `<p>${linkify(p).replace(/\n/g, "<br>")}</p>`).join("");
const excerpt = (t, n = 150) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).trimEnd() + "…" : s; };
const toDate = p => p?.createdAt?.toDate?.() ?? new Date();
const fmtDate = d => d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
const ICON_EYE = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICON_SHARE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>`;

// Browser storage can be blocked, so every access is wrapped.
const store = {
  get(area, k) { try { return window[area].getItem(k); } catch { return null; } },
  set(area, k, v) { try { window[area].setItem(k, v); } catch {} }
};

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove();
      return ok;
    } catch { return false; }
  }
}
const showErr = (el, msg) => { el.textContent = msg; el.hidden = !msg; };

/* ---------------- images ---------------- */
// Images are stored inside the Firestore documents as text (base64).
// A document can hold about 1 MB, so every image is shrunk to fit a text budget:
//   post image:     85,000 characters  (10 images = 850 KB)
//   featured image: 300,000 characters (3 images = 900 KB)
const MAX_IMGS = 10;
const imgsOf = p => Array.isArray(p?.images) ? p.images.filter(Boolean) : (p?.image ? [p.image] : []);
function loadImage(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = rej; img.src = url;
  });
}
async function compressImage(file, maxChars = 85000, maxW = 1000) {
  const img = await loadImage(file);
  let w = Math.min(maxW, img.width), q = 0.78, out = "";
  for (let i = 0; i < 14; i++) {
    const s = w / img.width, c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); // PNGs with transparency
    ctx.drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL("image/jpeg", q);
    if (out.length <= maxChars) return out;
    if (q > 0.5) q -= 0.08; else w = Math.round(w * 0.85);
  }
  return out;
}

/* ---------------- firebase ---------------- */
const configured = firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith("YOUR_");
let db, auth;
if (configured) {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);
  // Nothing is remembered between visits: the password is required every time the page opens.
  await setPersistence(auth, inMemoryPersistence);
} else {
  $("#setupNotice").hidden = false;
}

/* ---------------- state ---------------- */
let isAdmin = false;
let posts = [], postsLoaded = false;
let featured = [null, null, null];
let todos = [];
let route = { name: "home" };
let editingId = null;
let postImages = [];
let featDraft = [null, null, null];
let siteVisits = 0;

/* ---------------- always open at the top ---------------- */
// The newest content is at the top, so never let the browser restore an old scroll position.
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const toTop = () => window.scrollTo({ top: 0, left: 0, behavior: "instant" });
window.addEventListener("load", toTop);
window.addEventListener("pageshow", e => { if (e.persisted) toTop(); });

/* ---------------- routing ---------------- */
// #home  #about  #contacts  #new  #post-<id>
// A shared link (#post-<id>) opens that post directly, from its first line.
function parseHash() {
  const h = location.hash.replace(/^#/, "");
  if (h.startsWith("post-")) return { name: "post", id: decodeURIComponent(h.slice(5)) };
  if (["home", "about", "contacts", "new"].includes(h)) return { name: h };
  if (h === "admin") return { name: "admin" };
  return { name: "home" };
}
function go() {
  route = parseHash();
  if (route.name === "admin") {
    history.replaceState(null, "", "#home");
    route = { name: "home" };
    openLogin();
  }
  const view = route.name;
  $$(".view").forEach(v => v.hidden = v.id !== `view-${view}`);
  $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === (view === "post" ? "home" : view)));
  closeMenu();
  if (view === "post") renderPostDetail(); else document.title = "Anecdotes-E";
  toTop();
}
window.addEventListener("hashchange", go);

/* ---------------- mobile menu ---------------- */
const burger = $("#burger"), nav = $("#nav"), overlay = $("#overlay");
function closeMenu() {
  nav.classList.remove("open"); overlay.classList.remove("show");
  burger.classList.remove("open"); burger.setAttribute("aria-expanded", "false");
}
burger.addEventListener("click", () => {
  const open = !nav.classList.contains("open");
  nav.classList.toggle("open", open); overlay.classList.toggle("show", open);
  burger.classList.toggle("open", open); burger.setAttribute("aria-expanded", String(open));
});
overlay.addEventListener("click", closeMenu);
nav.addEventListener("click", e => { if (e.target.closest("a")) closeMenu(); });
window.addEventListener("resize", () => { if (innerWidth > 820) closeMenu(); });

/* ---------------- featured slider ---------------- */
// Slides move from left to right. Each one stays for 5 seconds.
const SLIDE_MS = 5000;
const PLACEHOLDERS = [["Anecdotes-E", "News & Updates"], ["Anecdotes-E", "Pages"], ["Anecdotes-E", "Courses"]];
let slideIdx = 0, sliderTimer;
function renderSlider() {
  $("#slides").innerHTML = featured.map((src, i) => src
    ? `<div class="slide"><img src="${src}" alt="Featured image ${i + 1}"></div>`
    : `<div class="slide ph"><small>${PLACEHOLDERS[i][0]}</small><span>${PLACEHOLDERS[i][1]}</span></div>`).join("");
  $("#dots").innerHTML = featured.map((_, i) => `<button type="button" aria-label="Show image ${i + 1}"></button>`).join("");
  $$("#dots button").forEach((b, i) => b.addEventListener("click", () => { showSlide(i); restartSlider(); }));
  $$(".slide").forEach((s, n) => s.classList.toggle("active", n === slideIdx));
  $$("#dots button").forEach((b, n) => b.classList.toggle("active", n === slideIdx));
}
function showSlide(next) {
  if (next === slideIdx) return;
  const slides = $$(".slide");
  slides.forEach((s, n) => {
    if (n === next) {
      s.classList.remove("out", "active");
      void s.offsetWidth;                 // restart from the left edge
      s.classList.add("active");
    } else if (n === slideIdx) {
      s.classList.remove("active"); s.classList.add("out");
    } else {
      s.classList.remove("active", "out");
    }
  });
  slideIdx = next;
  $$("#dots button").forEach((b, n) => b.classList.toggle("active", n === next));
}
function restartSlider() {
  clearInterval(sliderTimer);
  sliderTimer = setInterval(() => showSlide((slideIdx + 1) % 3), SLIDE_MS);
}

/* ---------------- posts ---------------- */
const adminButtons = id => isAdmin
  ? `<button class="btn small ghost" data-edit="${id}">Edit</button><button class="btn small danger" data-del="${id}">Delete</button>` : "";

function postCard(p, i) {
  const im = imgsOf(p);
  return `
  <article class="card post" style="animation-delay:${Math.min(i, 8) * 70}ms">
    ${im.length ? `<a class="post-img" href="#post-${p.id}"><img src="${im[0]}" alt="" loading="lazy">${im.length > 1 ? `<span class="badge">+${im.length - 1}</span>` : ""}</a>` : ""}
    <div class="post-body">
      <div class="meta">${p.tag ? `<span class="tag">${esc(p.tag)}</span>` : ""}<time>${fmtDate(toDate(p))}</time></div>
      <h3><a href="#post-${p.id}">${esc(p.title)}</a></h3>
      <p class="excerpt">${esc(excerpt(p.body))}</p>
      <div class="actions">
        <a class="btn small" href="#post-${p.id}">Read</a>
        <button class="btn small ghost" data-share="${p.id}">${ICON_SHARE} Share</button>
        ${adminButtons(p.id)}
        <span class="views" title="Views">${ICON_EYE} ${p.views || 0}</span>
      </div>
    </div>
  </article>`;
}
function renderPosts() {
  $("#posts").innerHTML = posts.length
    ? posts.map(postCard).join("")
    : `<div class="empty">${postsLoaded || !configured ? `No posts yet. ${isAdmin ? "Click “+ New Post” to publish the first one." : "Please check back soon."}` : "Loading posts…"}</div>`;
  if (route.name === "post") renderPostDetail();
  updateStats();
}
function gallery(p) {
  const im = imgsOf(p);
  if (!im.length) return "";
  return `<div class="gallery">${im.map((s, i) => `<button type="button" class="g-item" data-lb="${p.id}" data-i="${i}" aria-label="Open image ${i + 1}"><img src="${s}" alt=""></button>`).join("")}</div>`;
}
const counted = new Set();
function renderPostDetail() {
  const box = $("#postDetail");
  const p = posts.find(x => x.id === route.id);
  if (!p) {
    box.innerHTML = `<div class="empty">${postsLoaded || !configured ? "This post could not be found. It may have been deleted." : "Loading post…"}</div>`;
    return;
  }
  document.title = `${p.title} | Anecdotes-E`;
  box.innerHTML = `
  <article class="card article">
    ${gallery(p)}
    <div class="inner">
      <div class="meta">${p.tag ? `<span class="tag">${esc(p.tag)}</span>` : ""}<time>${fmtDate(toDate(p))}</time></div>
      <h1>${esc(p.title)}</h1>
      <div class="prose">${formatBody(p.body)}</div>
      <div class="actions">
        <button class="btn small" data-share="${p.id}">${ICON_SHARE} Share</button>
        ${adminButtons(p.id)}
        <span class="views" title="Views">${ICON_EYE} ${p.views || 0}</span>
      </div>
    </div>
  </article>`;
  // Count one view per browser per post (the admin is not counted).
  const key = "ae_seen_" + p.id;
  if (configured && !isAdmin && !counted.has(p.id) && !store.get("localStorage", key)) {
    counted.add(p.id);
    updateDoc(doc(db, "posts", p.id), { views: increment(1) })
      .then(() => store.set("localStorage", key, "1")).catch(() => {});
  }
}

/* lightbox */
let lbList = [], lbIdx = 0;
function showLb() {
  $("#lbImg").src = lbList[lbIdx];
  $("#lbCount").textContent = `${lbIdx + 1} / ${lbList.length}`;
  $("#lbPrev").hidden = $("#lbNext").hidden = lbList.length < 2;
}
function openLightbox(id, i) {
  lbList = imgsOf(posts.find(p => p.id === id)); lbIdx = i;
  if (!lbList.length) return;
  showLb(); $("#lightbox").showModal();
}
$("#lbPrev").addEventListener("click", () => { lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; showLb(); });
$("#lbNext").addEventListener("click", () => { lbIdx = (lbIdx + 1) % lbList.length; showLb(); });
$("#lbClose").addEventListener("click", () => $("#lightbox").close());
$("#lightbox").addEventListener("keydown", e => {
  if (e.key === "ArrowLeft") $("#lbPrev").click();
  if (e.key === "ArrowRight") $("#lbNext").click();
});

/* clicks: share, edit, delete (two taps), lightbox, dialog close buttons */
let armed = null, armTimer;
document.addEventListener("click", async e => {
  const share = e.target.closest("[data-share]");
  if (share) {
    const url = `${location.origin}${location.pathname}#post-${share.dataset.share}`;
    toast((await copyText(url)) ? "Link copied! ✓" : "Could not copy. Copy the link from the address bar.");
    return;
  }
  const lb = e.target.closest("[data-lb]");
  if (lb) { openLightbox(lb.dataset.lb, +lb.dataset.i); return; }
  const ed = e.target.closest("[data-edit]");
  if (ed) { openPostDialog(posts.find(p => p.id === ed.dataset.edit)); return; }
  const del = e.target.closest("[data-del]");
  if (del) {
    if (armed === del) {
      armed = null;
      try {
        await deleteDoc(doc(db, "posts", del.dataset.del));
        toast("Post deleted");
        if (route.name === "post") location.hash = "#home";
      } catch { toast("Could not delete. Check your Firebase rules."); }
    } else {
      if (armed) { armed.classList.remove("armed"); armed.textContent = "Delete"; }
      armed = del; del.classList.add("armed"); del.textContent = "Tap again to confirm";
      clearTimeout(armTimer);
      armTimer = setTimeout(() => { if (armed === del) { del.classList.remove("armed"); del.textContent = "Delete"; armed = null; } }, 3500);
    }
    return;
  }
  if (e.target.matches("[data-close]")) e.target.closest("dialog").close();
});

/* ---------------- about + contacts ---------------- */
const DEFAULT_ABOUT = "Anecdotes-E shares news, announcements and updates about our Pages and Courses.";
let aboutText = DEFAULT_ABOUT;
function renderAbout() { $("#aboutText").innerHTML = formatBody(aboutText); }
$("#copyMail").addEventListener("click", async () => {
  toast((await copyText("nexpageph@gmail.com")) ? "Email copied ✓" : "Select the email above and copy it");
});

/* ---------------- to do list ---------------- */
function renderTodos() {
  $("#todos").innerHTML = todos.length ? todos.map((t, i) => `
    <li class="${t.done ? "done" : ""}" style="animation-delay:${Math.min(i, 10) * 50}ms">
      <input type="checkbox" data-todo="${t.id}" ${t.done ? "checked" : ""} ${isAdmin ? "" : "disabled"} aria-label="Mark as done">
      <span>${esc(t.text)}</span>
      ${isAdmin ? `<button class="btn small danger" data-todo-del="${t.id}" aria-label="Remove task">✕</button>` : ""}
    </li>`).join("") : `<li style="justify-content:center;color:var(--c5)">The To Do List is empty.</li>`;
}
$("#todos").addEventListener("change", e => {
  const id = e.target.dataset.todo;
  if (id && isAdmin) updateDoc(doc(db, "todos", id), { done: e.target.checked }).catch(() => toast("Could not save"));
});
$("#todos").addEventListener("click", e => {
  const b = e.target.closest("[data-todo-del]");
  if (b && isAdmin) deleteDoc(doc(db, "todos", b.dataset.todoDel)).catch(() => toast("Could not delete"));
});
$("#todoForm").addEventListener("submit", async e => {
  e.preventDefault();
  const input = $("#todoInput"), text = input.value.trim();
  if (!text || !isAdmin) return;
  try { await addDoc(collection(db, "todos"), { text, done: false, createdAt: serverTimestamp() }); input.value = ""; }
  catch { toast("Could not add the task. Check your Firebase rules."); }
});

/* ---------------- stats ---------------- */
function updateStats() {
  const totalViews = posts.reduce((n, p) => n + (p.views || 0), 0);
  $("#adminStats").textContent = `${posts.length} posts · ${totalViews} post views · ${siteVisits} visits`;
  $("#visits").innerHTML = configured ? `${ICON_EYE} ${siteVisits} visits` : "";
}

/* ---------------- admin login ---------------- */
function applyAdmin() {
  $("#adminBar").hidden = !isAdmin;
  $("#todoForm").hidden = !isAdmin;
  $("#adminLink").textContent = isAdmin ? "Logout" : "Admin";
  renderPosts(); renderTodos();
}
function openLogin() {
  if (!configured) return toast("Connect Firebase first (see README.md).");
  if (isAdmin) return;
  $("#loginPass").value = ""; showErr($("#loginError"), "");
  $("#loginDialog").showModal();
  setTimeout(() => $("#loginPass").focus(), 60);
}
$("#adminLink").addEventListener("click", e => {
  e.preventDefault();
  if (isAdmin) doLogout(); else openLogin();
});
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, ADMIN_EMAIL, $("#loginPass").value);
    $("#loginDialog").close(); toast("Welcome, Admin!");
  } catch {
    showErr($("#loginError"), "Wrong password. Please try again.");
  } finally { btn.disabled = false; }
});
async function doLogout() { await signOut(auth); toast("Logged out"); }
$("#btnLogout").addEventListener("click", doLogout);

async function ensureStats() {
  try {
    const ref = doc(db, "stats", "site");
    if (!(await getDoc(ref)).exists()) await setDoc(ref, { visits: 0 });
  } catch {}
}

/* ---------------- post dialog ---------------- */
const postDialog = $("#postDialog");
function renderThumbs() {
  $("#thumbs").innerHTML = postImages.map((s, i) =>
    `<div class="thumb-item"><img src="${s}" alt=""><button type="button" data-rm="${i}" aria-label="Remove image">✕</button></div>`).join("");
  $("#imgCount").textContent = `${postImages.length} / ${MAX_IMGS}`;
  $("#postImage").disabled = postImages.length >= MAX_IMGS;
}
function openPostDialog(p) {
  editingId = p?.id || null;
  $("#postDlgTitle").textContent = p ? "Edit Post" : "New Post";
  $("#postSave").textContent = p ? "Save" : "Publish";
  $("#postTitle").value = p?.title || "";
  $("#postTag").value = p?.tag || "";
  $("#postBody").value = p?.body || "";
  postImages = [...imgsOf(p)];
  $("#postImage").value = "";
  renderThumbs(); showErr($("#postError"), "");
  postDialog.showModal();
}
$("#btnNewPost").addEventListener("click", () => openPostDialog());
$("#postImage").addEventListener("change", async e => {
  const picked = [...e.target.files];
  const files = picked.slice(0, MAX_IMGS - postImages.length);
  const skipped = picked.length - files.length;
  e.target.value = "";
  const btn = $("#postSave"); btn.disabled = true;
  showErr($("#postError"), "");
  try { for (const f of files) postImages.push(await compressImage(f)); }
  catch { showErr($("#postError"), "One of the images could not be read."); }
  btn.disabled = false; renderThumbs();
  if (skipped > 0) toast(`A post can have up to ${MAX_IMGS} images`);
});
$("#thumbs").addEventListener("click", e => {
  const b = e.target.closest("[data-rm]");
  if (b) { postImages.splice(+b.dataset.rm, 1); renderThumbs(); }
});
$("#postForm").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#postSave"); btn.disabled = true;
  const data = {
    title: $("#postTitle").value.trim(),
    tag: $("#postTag").value.trim(),
    body: $("#postBody").value.trim(),
    images: postImages,
    image: ""
  };
  try {
    if (editingId) await updateDoc(doc(db, "posts", editingId), data);
    else await addDoc(collection(db, "posts"), { ...data, views: 0, createdAt: serverTimestamp() });
    postDialog.close(); toast(editingId ? "Post updated ✓" : "Post published ✓");
  } catch {
    showErr($("#postError"), "Could not save. Try fewer images, or check your Firebase rules.");
  } finally { btn.disabled = false; }
});

/* ---------------- featured images dialog ---------------- */
function renderFeatGrid() {
  $("#featGrid").innerHTML = featDraft.map((src, i) => `
    <div class="feat-slot">
      ${src ? `<img class="thumb" src="${src}" alt="">` : `<div class="thumb">Default</div>`}
      <div class="info">Image ${i + 1}
        <div class="row">
          <label class="btn ghost small" for="feat${i}">Choose</label>
          <input type="file" id="feat${i}" accept="image/*" data-feat="${i}" hidden>
          ${src ? `<button type="button" class="btn ghost small" data-feat-rm="${i}">Remove</button>` : ""}
        </div>
      </div>
    </div>`).join("");
}
$("#btnFeatured").addEventListener("click", () => {
  featDraft = [...featured]; renderFeatGrid(); showErr($("#featError"), "");
  $("#featuredDialog").showModal();
});
$("#featGrid").addEventListener("change", async e => {
  const i = e.target.dataset.feat; if (i === undefined || !e.target.files[0]) return;
  try { featDraft[i] = await compressImage(e.target.files[0], 300000, 1400); renderFeatGrid(); }
  catch { showErr($("#featError"), "That image could not be read."); }
});
$("#featGrid").addEventListener("click", e => {
  const b = e.target.closest("[data-feat-rm]");
  if (b) { featDraft[b.dataset.featRm] = null; renderFeatGrid(); }
});
$("#featuredForm").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#featSave"); btn.disabled = true;
  try {
    await setDoc(doc(db, "settings", "featured"), { images: featDraft.map(x => x || "") });
    $("#featuredDialog").close(); toast("Featured images saved ✓");
  } catch { showErr($("#featError"), "Could not save. Try smaller images."); }
  finally { btn.disabled = false; }
});

/* ---------------- about dialog ---------------- */
$("#btnEditAbout").addEventListener("click", () => { $("#aboutInput").value = aboutText; $("#aboutDialog").showModal(); });
$("#aboutForm").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    await setDoc(doc(db, "settings", "about"), { text: $("#aboutInput").value.trim() });
    $("#aboutDialog").close(); toast("About saved ✓");
  } catch { toast("Could not save"); }
});

/* ---------------- start ---------------- */
$("#year").textContent = new Date().getFullYear();
renderSlider(); restartSlider(); renderAbout(); renderTodos(); renderPosts();
go();

if (configured) {
  const onErr = () => toast("Could not load data. Check your Firebase setup.");

  onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc")), snap => {
    const first = !postsLoaded;
    posts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    postsLoaded = true;
    renderPosts();
    if (first) toTop();   // content just appeared: make sure the visitor is looking at the top
  }, () => { postsLoaded = true; renderPosts(); onErr(); });

  onSnapshot(query(collection(db, "todos"), orderBy("createdAt", "desc")), snap => {
    todos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderTodos();
  }, onErr);

  onSnapshot(doc(db, "settings", "featured"), s => {
    const imgs = s.data()?.images || [];
    featured = [0, 1, 2].map(i => imgs[i] || null);
    renderSlider();
  }, () => {});

  onSnapshot(doc(db, "settings", "about"), s => {
    aboutText = s.data()?.text || DEFAULT_ABOUT;
    renderAbout();
  }, () => {});

  onSnapshot(doc(db, "stats", "site"), s => { siteVisits = s.data()?.visits || 0; updateStats(); }, () => {});

  // Count one visit per browser session. The very first visitor creates the counter.
  if (!store.get("sessionStorage", "ae_visit")) {
    store.set("sessionStorage", "ae_visit", "1");
    const ref = doc(db, "stats", "site");
    updateDoc(ref, { visits: increment(1) }).catch(() => setDoc(ref, { visits: 1 }).catch(() => {}));
  }

  onAuthStateChanged(auth, u => {
    isAdmin = !!u && u.email === ADMIN_EMAIL;
    if (isAdmin) ensureStats();
    applyAdmin();
  });
}
