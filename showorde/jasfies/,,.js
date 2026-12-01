/* ==========================================================
   Share channels: create a channel, share it by phone number (Read only or Can upload),
   upload PDFs (compressed on the phone first) and notes, see who opened each PDF.
   ========================================================== */
const CONFIG = {
  apiBase: "https://api.buildskil.com/api",
  //apiBase: "http://localhost:5000/api",
  tokenKeys: ["cb_token"],
  defaultCountryCode: "+91"
};

(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((c) => { if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); });
    return el;
  }
  const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14M10 10v6M14 10v6"/></svg>';
  function iconButton(label, onclick) {
    const b = h("button", { class: "icon-btn", type: "button", "aria-label": label, title: label, onclick });
    b.innerHTML = TRASH;               // fixed icon markup, no user text inside
    return b;
  }

  /* ---------- formatting ---------- */
  function fmtSize(n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return Math.round(n / 1024) + " KB";
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
  }
  function ago(d) {
    const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    if (s < 7 * 86400) return Math.floor(s / 86400) + " days ago";
    return new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  const COLORS = ["#0f4c5c", "#8a5a00", "#5a3d8a", "#0b6b4b", "#8a2d4b", "#2d5a8a"];
  function avatar(name) {
    const n = String(name || "?").trim() || "?";
    let sum = 0; for (const ch of n) sum += ch.charCodeAt(0);
    const a = h("span", { class: "avatar", "aria-hidden": "true", text: n.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() });
    a.style.background = COLORS[sum % COLORS.length];
    return a;
  }
  const ROLE_TEXT = { owner: "Owner", edit: "Can upload", read: "Read only" };

  /* ---------- phone validation (same rules as the server) ---------- */
  const PHONE_RULES = {
    "+91": { min: 10, max: 10, re: /^[6-9]\d{9}$/, msg: "Indian mobile numbers have 10 digits and start with 6, 7, 8 or 9." },
    "+1": { min: 10, max: 10, re: /^[2-9]\d{9}$/, msg: "US and Canada numbers have 10 digits and do not start with 0 or 1." },
    "+44": { min: 10, max: 10 }, "+971": { min: 9, max: 9 }, "+966": { min: 9, max: 9 }, "+974": { min: 8, max: 8 },
    "+965": { min: 8, max: 8 }, "+968": { min: 8, max: 8 }, "+973": { min: 8, max: 8 }, "+977": { min: 10, max: 10 },
    "+880": { min: 10, max: 10 }, "+94": { min: 9, max: 9 }, "+92": { min: 10, max: 10 }, "+65": { min: 8, max: 8 },
    "+60": { min: 9, max: 10 }, "+61": { min: 9, max: 9 }
  };
  function validatePhone(countryCode, input) {
    const code = String(countryCode || CONFIG.defaultCountryCode).trim();
    const rule = PHONE_RULES[code] || { min: 6, max: 14 };
    const plain = code.replace("+", "");
    let digits = String(input || "").replace(/\D/g, "");
    if (!digits) return { ok: false, empty: true, message: "Enter a phone number." };
    if (digits.startsWith(plain) && digits.length === plain.length + rule.max) digits = digits.slice(plain.length);
    else if (digits.startsWith("0") && digits.length === rule.max + 1) digits = digits.slice(1);
    if (digits.length < rule.min || digits.length > rule.max) {
      const want = rule.min === rule.max ? String(rule.min) : rule.min + " to " + rule.max;
      return { ok: false, tooShort: digits.length < rule.min, message: "Enter a valid " + want + "-digit number for " + code + "." };
    }
    if (rule.re && !rule.re.test(digits)) return { ok: false, message: rule.msg };
    return { ok: true, national: digits, code };
  }

  /* ---------- API ---------- */
  function getToken() {
    for (const k of CONFIG.tokenKeys) {
      let raw = null;
      try { raw = localStorage.getItem(k); } catch (e) {}
      const v = raw ? raw.replace(/^"+|"+$/g, "").trim() : "";
      if (v) return v;
    }
    return "";
  }
  class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }

  async function request(path, opts = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout || 40000);   // a sleeping server can be slow to wake
    try {
      const headers = { Authorization: "Bearer " + getToken() };
      if (!opts.form) headers["Content-Type"] = "application/json";
      const res = await fetch(CONFIG.apiBase + "/channels" + path, {
        method: opts.method || "GET", headers,
        body: opts.form ? opts.form : opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal
      });
      if (opts.raw) {
        if (!res.ok) { let d = {}; try { d = await res.json(); } catch (e) {} throw new ApiError(d.message || "Request failed (" + res.status + ")", res.status); }
        return res;
      }
      let data = {};
      try { data = await res.json(); } catch (e) {}
      if (!res.ok || data.success === false) throw new ApiError(data.message || "Request failed (" + res.status + ")", res.status);
      return data;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(e && e.name === "AbortError" ? "The server is taking too long. Please try again." : "No connection to the server.", 0);
    } finally { clearTimeout(timer); }
  }

  /* ---------- small UI helpers ---------- */
  function toast(msg, bad) {
    const t = h("div", { class: "toast" + (bad ? " bad" : ""), text: msg });
    $("#toasts").append(t);
    setTimeout(() => t.remove(), bad ? 5500 : 3000);
  }

  function confirmDialog({ title, body, okText }) {
    return new Promise((resolve) => {
      const dlg = $("#confirmDlg");
      $("#confirmTitle").textContent = title;
      $("#confirmBody").textContent = body;
      $("#confirmOk").textContent = okText || "Delete";
      let ok = false;
      const done = () => { dlg.removeEventListener("close", done); resolve(ok); };
      dlg.addEventListener("close", done);
      $("#confirmCancel").onclick = () => dlg.close();
      dlg.querySelector("form").onsubmit = () => { ok = true; };
      dlg.showModal();
    });
  }

  const S = { me: "", channels: [], channel: null, posts: [], hasMore: false, file: null, busy: false, local: new Set(), reported: new Set() };

  /* ==========================================================
     PDFs kept on this device (IndexedDB)
     The server removes a PDF from Cloudinary after everyone has saved it, or after a few days.
     Each device keeps its own copy, so the PDF stays readable here, even offline.
     ========================================================== */
  const pdfStore = (function () {
    let dbp = null;
    function db() {
      if (!dbp) dbp = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("This browser cannot save files on the device."));
        const r = indexedDB.open("channel-pdfs", 1);
        r.onupgradeneeded = () => { const st = r.result.createObjectStore("files", { keyPath: "postId" }); st.createIndex("channel", "channelId"); };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      return dbp;
    }
    async function run(mode, fn) {
      const d = await db();
      return new Promise((resolve, reject) => {
        const t = d.transaction("files", mode);
        const req = fn(t.objectStore("files"));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      });
    }
    const api = {
      put: (rec) => run("readwrite", (st) => st.put(rec)),
      get: (id) => run("readonly", (st) => st.get(id)),
      remove: (id) => run("readwrite", (st) => st.delete(id)),
      byChannel: (cid) => run("readonly", (st) => st.index("channel").getAll(cid)),
      async purgeChannel(cid) { for (const r of await api.byChannel(cid)) await api.remove(r.postId); }
    };
    return api;
  })();

  // "Opened by" reports that could not be sent (for example offline) are kept and sent later
  const PENDING_KEY = "channelsPendingOpened";
  const readPending = () => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || "[]"); } catch (e) { return []; } };
  const writePending = (l) => { try { localStorage.setItem(PENDING_KEY, JSON.stringify(l.slice(-200))); } catch (e) {} };
  const retryable = (e) => e && (e.status === 0 || e.status >= 500);

  async function reportOpened(channelId, postId) {
    try { await request("/" + channelId + "/posts/" + postId + "/opened", { method: "POST" }); return true; }
    catch (e) {
      if (retryable(e)) { const l = readPending(); if (!l.some((x) => x.p === postId)) { l.push({ c: channelId, p: postId }); writePending(l); } }
      return false;
    }
  }
  async function flushPending() {
    const list = readPending();
    if (!list.length || !getToken()) return;
    const keep = [];
    for (const x of list) {
      try { await request("/" + x.c + "/posts/" + x.p + "/opened", { method: "POST" }); }
      catch (e) { if (retryable(e)) keep.push(x); }
    }
    writePending(keep);
  }
  window.addEventListener("online", flushPending);

  async function saveLocal(post, channelId, buffer) {
    try {
      await pdfStore.put({ postId: post.id, channelId, name: post.file.name, createdAt: new Date(post.createdAt).getTime(), data: buffer, savedAt: Date.now() });
      S.local.add(post.id);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to clear it
      return true;
    } catch (e) { return false; }
  }

  /* ==========================================================
     1. channel list
     ========================================================== */
  async function loadChannels() {
    try {
      const d = await request("");
      S.me = d.me.id;
      S.channels = d.channels;
      renderChannels();
    } catch (e) {
      $("#channels").replaceChildren(h("p", { class: "empty", text: e.message }));
    }
  }

  function renderChannels() {
    $("#listEmpty").hidden = S.channels.length > 0;
    $("#channels").replaceChildren(...S.channels.map((c) => {
      const owner = c.role === "owner";
      const actions = [h("button", { class: "btn btn-primary", type: "button", text: "Open", onclick: () => go(c.id) })];
      if (owner) {
        actions.push(h("button", { class: "btn", type: "button", text: "Share", onclick: () => openShare(c) }));
        actions.push(h("button", { class: "btn btn-danger", type: "button", text: "Delete", onclick: () => deleteChannel(c) }));
      } else {
        actions.push(h("button", { class: "btn", type: "button", text: "Leave", onclick: () => leaveChannel(c) }));
      }
      return h("article", { class: "channel" },
        h("h3", { text: c.name }),
        h("div", { class: "meta" },
          h("span", { class: "badge " + (owner ? "owner" : ""), text: ROLE_TEXT[c.role] }),
          h("span", { text: owner ? (c.membersCount ? "Shared with " + c.membersCount + (c.membersCount === 1 ? " person" : " people") : "Not shared yet") : "Shared by " + c.ownerName })),
        h("div", { class: "actions" }, actions));
    }));
  }

  $("#createForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#newName"), err = $("#createError"), btn = $("#createBtn");
    err.textContent = "";
    const name = input.value.replace(/\s+/g, " ").trim();
    if (name.length < 2) { err.textContent = "Enter a channel name (at least 2 letters)."; return; }
    btn.disabled = true;
    try {
      const d = await request("", { method: "POST", body: { name } });
      S.channels.unshift(d.channel);
      input.value = "";
      renderChannels();
      toast("Channel created. Tap Share to add people.");
    } catch (ex) { err.textContent = ex.message; }
    finally { btn.disabled = false; }
  });

  async function deleteChannel(c) {
    const ok = await confirmDialog({ title: 'Delete "' + c.name + '"?', body: "Every PDF and note in it is deleted for everyone who has access. This cannot be undone.", okText: "Delete channel" });
    if (!ok) return;
    try { await request("/" + c.id, { method: "DELETE" }); pdfStore.purgeChannel(c.id).catch(() => {}); S.channels = S.channels.filter((x) => x.id !== c.id); renderChannels(); toast("Channel deleted"); }
    catch (e) { toast(e.message, true); }
  }
  async function leaveChannel(c) {
    const ok = await confirmDialog({ title: 'Leave "' + c.name + '"?', body: "You will lose access to its PDFs and notes unless the owner shares it with you again.", okText: "Leave" });
    if (!ok) return;
    try { await request("/" + c.id + "/members/" + S.me, { method: "DELETE" }); pdfStore.purgeChannel(c.id).catch(() => {}); S.channels = S.channels.filter((x) => x.id !== c.id); renderChannels(); toast("You left the channel"); }
    catch (e) { toast(e.message, true); }
  }

  /* ==========================================================
     2. share sheet
     ========================================================== */
  const dlg = $("#shareDlg");
  const codeEl = $("#shareCode"), phoneEl = $("#sharePhone"), hintEl = $("#shareHint"), shareBtn = $("#shareBtn");
  let shareChannel = null, lookupSeq = 0, lookupTimer = null, numberOk = false;

  function setHint(text, kind) {
    hintEl.textContent = text || "";
    hintEl.className = "hint" + (kind ? " " + kind : "");
    phoneEl.parentElement.classList.toggle("bad", kind === "bad");
    phoneEl.parentElement.classList.toggle("good", kind === "good");
  }

  function checkNumber(final) {
    clearTimeout(lookupTimer);
    const seq = ++lookupSeq;
    numberOk = false; shareBtn.disabled = true;
    const v = validatePhone(codeEl.value, phoneEl.value);
    if (!v.ok) {
      if (v.empty || (v.tooShort && !final)) setHint("", "");
      else setHint(v.message, "bad");
      return;
    }
    setHint("Checking this number...", "");
    lookupTimer = setTimeout(async () => {
      try {
        const d = await request("/lookup?countryCode=" + encodeURIComponent(v.code) + "&phone=" + encodeURIComponent(v.national));
        if (seq !== lookupSeq) return;
        numberOk = true; setHint("✓ " + d.user.name, "good"); shareBtn.disabled = false;
      } catch (e) {
        if (seq !== lookupSeq) return;
        if (e.status === 0) { numberOk = true; setHint("Could not check this number. You can still try.", ""); shareBtn.disabled = false; }
        else setHint(e.message, "bad");
      }
    }, 400);
  }
  phoneEl.addEventListener("input", () => checkNumber(false));
  phoneEl.addEventListener("blur", () => checkNumber(true));
  codeEl.addEventListener("change", () => checkNumber(true));
  codeEl.value = CONFIG.defaultCountryCode;

  async function openShare(c) {
    shareChannel = c;
    $("#shareTitle").textContent = 'Share "' + c.name + '"';
    phoneEl.value = ""; setHint("", ""); shareBtn.disabled = true; $("#shareAccess").value = "read";
    $("#people").replaceChildren(); $("#peopleEmpty").hidden = true;
    dlg.showModal();
    try { renderPeople((await request("/" + c.id + "/members")).members); }
    catch (e) { toast(e.message, true); }
  }
  $("#shareClose").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", loadChannels);          // refresh "Shared with N people"

  function renderPeople(members) {
    $("#peopleEmpty").hidden = members.length > 0;
    $("#people").replaceChildren(...members.map((m) =>
      h("li", null,
        avatar(m.name),
        h("div", { class: "p-info" }, h("b", { text: m.name }), h("small", { text: m.phone })),
        h("select", { "aria-label": "Access for " + m.name, onchange: (e) => changeAccess(m, e.target) },
          h("option", { value: "read", text: "Read only", selected: m.access === "read" }),
          h("option", { value: "edit", text: "Can upload", selected: m.access === "edit" })),
        iconButton("Remove " + m.name, () => removePerson(m)))));
  }

  $("#shareForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = validatePhone(codeEl.value, phoneEl.value);
    if (!v.ok) { setHint(v.message, "bad"); return; }
    shareBtn.disabled = true;
    try {
      const d = await request("/" + shareChannel.id + "/members", { method: "POST", body: { phone: v.national, countryCode: v.code, access: $("#shareAccess").value } });
      renderPeople(d.members);
      phoneEl.value = ""; setHint("", "");
      toast("Shared");
    } catch (ex) { setHint(ex.message, "bad"); shareBtn.disabled = false; }
  });

  async function changeAccess(m, select) {
    select.disabled = true;
    try { renderPeople((await request("/" + shareChannel.id + "/members/" + m.userId, { method: "PATCH", body: { access: select.value } })).members); }
    catch (e) { toast(e.message, true); select.value = m.access; select.disabled = false; }
  }
  async function removePerson(m) {
    try { renderPeople((await request("/" + shareChannel.id + "/members/" + m.userId, { method: "DELETE" })).members); toast(m.name + " removed"); }
    catch (e) { toast(e.message, true); }
  }

  /* ==========================================================
     3. inside a channel
     ========================================================== */
  function go(id) { location.hash = id ? "#/c/" + id : ""; }
  window.addEventListener("hashchange", route);

  async function route() {
    const m = /^#\/c\/([A-Za-z0-9]+)/.exec(location.hash);
    if (!getToken()) { $("#authNotice").hidden = false; return; }
    if (!m) { showList(); return; }
    await openChannel(m[1]);
  }

  function showList() {
    S.channel = null;
    $("#viewChannel").hidden = true; $("#viewList").hidden = false;
    $("#title").textContent = "Share channels";
    loadChannels();
  }

  $("#backLink").addEventListener("click", (e) => {
    e.preventDefault();
    if (S.channel) go(""); else if (history.length > 1) history.back();
  });

  async function openChannel(id) {
    $("#viewList").hidden = true; $("#viewChannel").hidden = false;
    $("#feed").replaceChildren(); $("#feedEmpty").hidden = true; $("#moreBtn").hidden = true;
    $("#composer").hidden = true; $("#roleBanner").hidden = true;
    try {
      if (!S.me) S.me = (await request("")).me.id;
      const d = await request("/" + id);
      S.channel = d.channel;
      $("#title").textContent = d.channel.name;
      const banner = $("#roleBanner");
      if (d.channel.role === "read") { banner.hidden = false; banner.textContent = "You have read-only access. You can open and read what " + d.channel.ownerName + " shares."; }
      else if (d.channel.role === "edit") { banner.hidden = false; banner.textContent = "You can upload PDFs and notes here. Shared by " + d.channel.ownerName + "."; }
      $("#composer").hidden = !d.channel.canUpload;
      resetComposer();
      await loadPosts(true);
    } catch (e) {
      S.channel = null;
      if (e.status === 404) pdfStore.purgeChannel(id).catch(() => {});   // no access any more: remove the copies from this device
      toast(e.message, true);
      go("");
    }
  }

  async function loadPosts(fresh) {
    const id = S.channel.id;
    const before = !fresh && S.posts.length ? "&before=" + encodeURIComponent(S.posts[S.posts.length - 1].createdAt) : "";
    try {
      const d = await request("/" + id + "/posts?limit=20" + before);
      S.posts = fresh ? d.posts : S.posts.concat(d.posts);
      S.hasMore = d.hasMore;
      renderPosts();
      await syncLocal();
      saveMissing();
      flushPending();
    } catch (e) { toast(e.message, true); }
  }

  // Which PDFs are already on this device? Forget the copies of posts that were deleted on the server.
  async function syncLocal() {
    if (!S.channel) return;
    const cid = S.channel.id;
    let recs;
    try { recs = await pdfStore.byChannel(cid); } catch (e) { return; }
    const serverIds = new Set(S.posts.map((p) => p.id));
    const oldest = S.hasMore && S.posts.length ? Math.min(...S.posts.map((p) => new Date(p.createdAt).getTime())) : -Infinity;
    S.local = new Set();
    for (const r of recs) {
      if (!serverIds.has(r.postId) && r.createdAt >= oldest) await pdfStore.remove(r.postId).catch(() => {});
      else S.local.add(r.postId);
    }
    renderPosts();
    // a copy saved earlier but never reported (for example offline): tell the server now
    for (const p of S.posts) {
      if (p.file && p.file.available && S.local.has(p.id) && !S.reported.has(p.id)) {
        S.reported.add(p.id);
        request("/" + cid + "/posts/" + p.id + "/received", { method: "POST" }).catch(() => S.reported.delete(p.id));
      }
    }
  }

  // Downloads every PDF that is still on the server but not on this device, one at a time.
  let savingNow = false;
  async function saveMissing() {
    if (savingNow || !S.channel) return;
    savingNow = true;
    try {
      for (const p of S.posts.slice()) {
        if (!S.channel) break;
        if (!p.file || !p.file.available || S.local.has(p.id)) continue;
        const cid = S.channel.id;
        try {
          const res = await request("/" + cid + "/posts/" + p.id + "/file", { raw: true, timeout: 60000 });
          const buf = await res.arrayBuffer();
          if (await saveLocal(p, cid, buf)) {
            S.reported.add(p.id);
            request("/" + cid + "/posts/" + p.id + "/received", { method: "POST" }).catch(() => S.reported.delete(p.id));
            renderPosts();
          }
        } catch (e) { /* removed meanwhile, or no connection: try again next time */ }
      }
    } finally { savingNow = false; }
  }
  $("#moreBtn").addEventListener("click", () => loadPosts(false));

  function openedLine(p) {
    if (!p.file) return null;
    if (p.openedBy) {                                           // the owner and the person who posted see names
      return p.openedBy.length
        ? h("p", { class: "opened" }, "Opened by ", h("b", { text: p.openedBy.map((o) => o.name).join(", ") }))
        : h("p", { class: "opened", text: "Not opened by anyone yet" });
    }
    if (p.author.isMe) return null;
    return h("p", { class: "opened", text: (p.iOpened ? "You opened this" : "Not opened by you yet") + (p.openedCount ? " · opened by " + p.openedCount : "") });
  }

  function renderPosts() {
    $("#feedEmpty").hidden = S.posts.length > 0;
    $("#moreBtn").hidden = !S.hasMore;
    $("#feed").replaceChildren(...S.posts.map((p) => {
      const card = h("article", { class: "post", "data-post": p.id },
        h("div", { class: "post-head" }, avatar(p.author.name),
          h("div", { class: "who" }, h("b", { text: p.author.isMe ? "You" : p.author.name }), h("small", { text: ago(p.createdAt) })),
          p.canDelete ? iconButton("Delete this post", () => deletePost(p)) : null),
        p.note ? h("p", { class: "note", text: p.note }) : null);
      if (p.file) {
        const smaller = p.file.originalSize > p.file.size * 1.05;
        const local = S.local.has(p.id);
        let status;
        if (local) status = h("small", { class: "saved ok", text: "✓ Saved on this device" });
        else if (p.file.available) status = h("small", { class: "saved", text: "Saving on this device... On the server until " + new Date(p.file.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) });
        else status = h("small", { class: "saved bad", text: "Removed from the server and not saved on this device" });
        card.append(h("div", { class: "file" },
          h("span", { class: "drop-icon small", "aria-hidden": "true", text: "PDF" }),
          h("div", { class: "file-info" }, h("b", { text: p.file.name }),
            h("small", { text: fmtSize(p.file.size) + (smaller ? " · was " + fmtSize(p.file.originalSize) : "") }), status),
          h("button", { class: "btn btn-primary small", type: "button", text: local || p.file.available ? "Open" : "Unavailable", disabled: !local && !p.file.available, onclick: (e) => openPdf(p, e.currentTarget) })));
        const line = openedLine(p);
        if (line) card.append(line);
      }
      return card;
    }));
  }

  async function deletePost(p) {
    const ok = await confirmDialog({ title: "Delete this post?", body: p.file ? "The PDF and the note are deleted for everyone." : "The note is deleted for everyone.", okText: "Delete" });
    if (!ok) return;
    try { await request("/" + S.channel.id + "/posts/" + p.id, { method: "DELETE" }); S.posts = S.posts.filter((x) => x.id !== p.id); S.local.delete(p.id); pdfStore.remove(p.id).catch(() => {}); renderPosts(); toast("Deleted"); }
    catch (e) { toast(e.message, true); }
  }

  async function openPdf(p, btn) {
    const win = window.open("", "_blank");              // opened at once so the browser does not block it
    btn.disabled = true;
    try {
      let blob = null;
      let rec = null;
      try { rec = await pdfStore.get(p.id); } catch (e) {}
      if (rec) blob = new Blob([rec.data], { type: "application/pdf" });          // the copy on this device, works offline
      else {
        if (!p.file.available) throw new ApiError("This PDF was removed from the server and is not saved on this device.", 410);
        const res = await request("/" + S.channel.id + "/posts/" + p.id + "/file", { raw: true, timeout: 60000 });
        const buf = await res.arrayBuffer();
        blob = new Blob([buf], { type: "application/pdf" });
        if (await saveLocal(p, S.channel.id, buf)) {
          S.reported.add(p.id);
          request("/" + S.channel.id + "/posts/" + p.id + "/received", { method: "POST" }).catch(() => S.reported.delete(p.id));
        }
      }
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else { const a = h("a", { href: url, download: p.file.name }); document.body.append(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
      if (!p.author.isMe) {                                                       // tell the server, so "Opened by" is right
        reportOpened(S.channel.id, p.id).then((ok) => { if (ok && S.channel) loadPosts(true); });
      }
      renderPosts();
    } catch (e) { if (win) win.close(); toast(e.message, true); }
    finally { btn.disabled = false; }
  }

  /* ==========================================================
     4. composer: choose a PDF, compress, upload
     ========================================================== */
  const fileInput = $("#fileInput"), drop = $("#drop"), picked = $("#picked"), noteEl = $("#note"), postBtn = $("#postBtn");
  const LEVEL_HINTS = {
    off: "The PDF is uploaded exactly as it is.",
    light: "Shrinks the pictures inside the PDF a little. Text stays sharp and selectable.",
    balanced: "Shrinks the pictures inside the PDF. Text stays sharp and selectable. Scans and photo PDFs get much smaller; PDFs that are only text do not change.",
    strong: "Smallest file: pictures are shrunk the most and look a little softer. Text stays sharp and selectable."
  };

  function updateLevelHint() { $("#levelHint").textContent = LEVEL_HINTS[$("#level").value]; }
  $("#level").addEventListener("change", updateLevelHint);

  function updatePostButton() { postBtn.disabled = S.busy || !(S.file || noteEl.value.trim()); }

  function resetComposer() {
    S.file = null; fileInput.value = ""; noteEl.value = "";
    drop.hidden = false; picked.hidden = true; $("#levelField").hidden = true;
    $("#noteCount").textContent = "0"; $("#composeError").textContent = ""; $("#progress").hidden = true;
    updateLevelHint(); updatePostButton();
  }

  async function chooseFile(file) {
    const err = $("#composeError");
    err.textContent = "";
    if (!file) return;
    let head = "";
    try { head = await file.slice(0, 5).text(); } catch (e) {}
    if (head !== "%PDF-") { err.textContent = "Only PDF files can be uploaded."; fileInput.value = ""; return; }
    S.file = file;
    $("#pickedName").textContent = file.name;
    $("#pickedSize").textContent = fmtSize(file.size);
    drop.hidden = true; picked.hidden = false; $("#levelField").hidden = false;
    updatePostButton();
  }
  fileInput.addEventListener("change", () => chooseFile(fileInput.files && fileInput.files[0]));
  $("#pickedClear").addEventListener("click", () => {
    S.file = null; fileInput.value = ""; drop.hidden = false; picked.hidden = true; $("#levelField").hidden = true; updatePostButton();
  });
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => chooseFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]));
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
  noteEl.addEventListener("input", () => { $("#noteCount").textContent = String(noteEl.value.length); updatePostButton(); });

  function setProgress(text, pct) {
    $("#progress").hidden = false;
    $("#progressText").textContent = text;
    $("#progressBar").style.width = (pct == null ? 100 : Math.round(pct)) + "%";
  }

  $("#composer").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (S.busy) return;
    const err = $("#composeError");
    err.textContent = "";
    S.busy = true; updatePostButton(); fileInput.disabled = true;

    try {
      const form = new FormData();
      let uploaded = null;                                   // the exact file that goes to the server
      const note = noteEl.value.trim();
      if (note) form.append("note", note);

      if (S.file) {
        let upload = S.file, originalSize = S.file.size;
        const level = $("#level").value;
        if (level !== "off" && window.PdfCompressor) {
          setProgress("Preparing to compress...", 2);
          const r = await window.PdfCompressor.compress(S.file, level, {
            onProgress: (p) => setProgress("Shrinking picture " + p.done + " of " + p.total + "...", (p.done / p.total) * 80)
          });
          if (r.changed) {
            upload = r.blob;
            toast(fmtSize(r.originalSize) + " → " + fmtSize(r.newSize) + " (" + Math.round(100 - (r.newSize / r.originalSize) * 100) + "% smaller)");
          } else if (r.note) toast(r.note);
        }
        const max = S.channel.maxPdfBytes;
        if (upload.size > max) {
          throw new ApiError("This PDF is " + fmtSize(upload.size) + ", and the limit is " + fmtSize(max) + ". Choose Strong compression or a smaller PDF.", 0);
        }
        setProgress("Uploading " + fmtSize(upload.size) + "...", 90);
        uploaded = upload;
        form.append("file", upload, S.file.name);
        form.append("originalSize", String(originalSize));
      }

      const d = await request("/" + S.channel.id + "/posts", { method: "POST", form, timeout: 120000 });
      S.posts.unshift(d.post);
      if (uploaded) await saveLocal(d.post, S.channel.id, await uploaded.arrayBuffer());   // this device keeps its copy
      renderPosts();
      resetComposer();
      toast("Posted");
    } catch (ex) {
      err.textContent = ex.message;
      $("#progress").hidden = true;
    } finally {
      S.busy = false; fileInput.disabled = false; updatePostButton();
    }
  });

  /* ---------- start ---------- */
  updateLevelHint();
  window.ChannelsPage = { validatePhone };     // handy for testing in the console
  if (!getToken()) $("#authNotice").hidden = false;
  else route();
})();