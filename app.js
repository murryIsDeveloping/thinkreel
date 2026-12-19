/* ThinkReel — swipe ideas, learn your taste from tags. */
(() => {
  "use strict";

  const POSTS = (window.POSTS || []).filter(p => p && p.id && p.title);
  const BY_ID = new Map(POSTS.map(p => [p.id, p]));
  const STORE_KEY = "thinkreel:v1";

  // ---------- persistence ----------
  const blank = () => ({
    tagW: {},        // tag -> learned weight
    thinkerW: {},    // thinker -> learned weight
    seen: [],        // ids swiped (in order)
    liked: [],
    passed: [],
    saved: [],       // bookmarks, newest first
    history: [],     // [{id, action}] for undo
    mode: "curated", // "curated" (learns your taste) or "random" (explore anything)
  });
  let S = load();
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return Object.assign(blank(), JSON.parse(raw));
    } catch (_) {}
    return blank();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (_) {}
  }

  // ---------- learning ----------
  const LIKE = 1, PASS = -0.4, SAVE_BONUS = 0.6, THINKER_FACTOR = 0.5;
  function learn(post, delta) {
    for (const t of post.tags) S.tagW[t] = round((S.tagW[t] || 0) + delta);
    S.thinkerW[post.thinker] = round((S.thinkerW[post.thinker] || 0) + delta * THINKER_FACTOR);
  }
  const round = n => Math.round(n * 100) / 100;

  function score(post) {
    let s = 0;
    for (const t of post.tags) s += S.tagW[t] || 0;
    s = s / Math.sqrt(post.tags.length || 1);
    s += (S.thinkerW[post.thinker] || 0);
    return s;
  }

  // Strongest positive tag shared with this post — used for the "because you liked" label.
  function reasonFor(post) {
    let best = null, bw = 0.99;
    for (const t of post.tags) if ((S.tagW[t] || 0) > bw) { bw = S.tagW[t]; best = t; }
    return best;
  }

  // ---------- deck selection ----------
  let filter = null; // {type:'tag'|'thinker'|'source', value}
  const matchesFilter = p =>
    !filter ||
    (filter.type === "tag" ? p.tags.includes(filter.value)
      : filter.type === "source" ? p.source === filter.value
      : p.thinker === filter.value);

  function candidates() {
    const seen = new Set(S.seen);
    return POSTS.filter(p => !seen.has(p.id) && matchesFilter(p));
  }

  const EXPLORE_RATE = 0.2, FATIGUE = 0.25, RECENT = 15;
  function recentTagCounts() {
    const counts = {};
    for (const id of S.seen.slice(-RECENT)) {
      const p = BY_ID.get(id);
      if (p) for (const t of p.tags) counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }
  function pickNext(exclude) {
    const pool = candidates().filter(p => !exclude.has(p.id));
    if (!pool.length) return null;
    const learned = S.liked.length + S.passed.length >= 3;
    const randomPick = () => pool[(Math.random() * pool.length) | 0];
    // Random mode: anything goes. Swipes still teach your taste for when you switch back.
    if (S.mode === "random" || !learned) return { post: randomPick(), reason: null };
    if (Math.random() < EXPLORE_RATE) return { post: randomPick(), reason: "new" };
    // Softmax sampling over scores: favours similar ideas but never fully deterministic.
    // Tags you've just seen a lot of are damped so the feed doesn't get stuck on one path.
    const TEMP = 1.2;
    const fatigue = recentTagCounts();
    const scored = pool.map(p => {
      let f = 0;
      for (const t of p.tags) f += fatigue[t] || 0;
      return [p, score(p) - FATIGUE * f / Math.sqrt(p.tags.length || 1)];
    });
    const max = Math.max(...scored.map(x => x[1]));
    let total = 0;
    const ws = scored.map(([p, s]) => { const w = Math.exp((s - max) / TEMP); total += w; return w; });
    let r = Math.random() * total;
    for (let i = 0; i < scored.length; i++) {
      r -= ws[i];
      if (r <= 0) return { post: scored[i][0], reason: reasonFor(scored[i][0]) };
    }
    const last = scored[scored.length - 1][0];
    return { post: last, reason: reasonFor(last) };
  }

  // ---------- DOM helpers ----------
  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isSaved = id => S.saved.includes(id);

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 1600);
  }

  function sourceHTML(p) {
    return `<div class="source">From <b>${esc(p.source)}</b>${p.sourceDetail ? `<br>${esc(p.sourceDetail)}` : ""}</div>`;
  }
  function tagsHTML(p) {
    return `<div class="tags">${p.tags.map(t => `<button class="tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join("")}</div>`;
  }

  // ---------- deck rendering ----------
  const deckEl = $("#deck");
  let current = null, next = null; // {post, reason}

  function fillDeck() {
    if (!current) current = pickNext(new Set());
    if (current && !next) next = pickNext(new Set([current.post.id]));
    renderDeck();
  }

  function cardEl(item, behind) {
    const p = item.post;
    const c = el("div", "card" + (behind ? " behind" : ""));
    c.dataset.id = p.id;
    c.innerHTML = `
      <div class="stamp stamp-like">LIKE</div>
      <div class="stamp stamp-pass">PASS</div>
      <div class="card-top">
        <span class="thinker">${esc(p.thinker)}</span>
        ${item.reason === "new" ? `<span class="reason reason-new">Something different</span>`
          : item.reason ? `<span class="reason">Because you like #${esc(item.reason)}</span>` : ""}
      </div>
      <h2>${esc(p.title)}</h2>
      <div class="card-body"><p>${esc(p.body)}</p></div>
      ${sourceHTML(p)}
      ${tagsHTML(p)}`;
    return c;
  }

  function renderDeck() {
    deckEl.innerHTML = "";
    $("#deckEmpty").hidden = !!current;
    document.querySelector(".actions").style.visibility = current ? "visible" : "hidden";
    if (next) deckEl.appendChild(cardEl(next, true));
    if (current) {
      const c = cardEl(current, false);
      deckEl.appendChild(c);
      attachDrag(c);
    }
    $("#btnSave").classList.toggle("on", !!current && isSaved(current.post.id));
    $("#btnUndo").disabled = !S.history.length;
    $("#btnUndo").style.opacity = S.history.length ? 1 : 0.35;
  }

  function advance() {
    current = next;
    next = current ? pickNext(new Set([current.post.id])) : null;
    if (!current) current = pickNext(new Set());
    renderDeck();
  }

  function swipe(dir) {
    if (!current || swipe.busy) return;
    const p = current.post;
    const card = deckEl.querySelector(".card:not(.behind)");
    swipe.busy = true;

    if (dir === "right") { learn(p, LIKE); S.liked.push(p.id); }
    else { learn(p, PASS); S.passed.push(p.id); }
    S.seen.push(p.id);
    S.history.push({ id: p.id, action: dir });
    if (S.history.length > 50) S.history.shift();
    save();
    updateSavedCount();

    const fly = () => {
      if (card) {
        const x = (dir === "right" ? 1 : -1) * (window.innerWidth + 200);
        card.style.transform = `translate(${x}px, 40px) rotate(${dir === "right" ? 25 : -25}deg)`;
        card.style.opacity = "0";
      }
      const behind = deckEl.querySelector(".card.behind");
      if (behind) { behind.style.transform = "none"; behind.style.opacity = "1"; }
      setTimeout(() => { swipe.busy = false; advance(); }, 260);
    };
    fly();
  }

  function undo() {
    const h = S.history.pop();
    if (!h) return;
    const p = BY_ID.get(h.id);
    if (p) learn(p, h.action === "right" ? -LIKE : -PASS);
    const rm = (arr, id) => { const i = arr.lastIndexOf(id); if (i >= 0) arr.splice(i, 1); };
    rm(S.seen, h.id);
    rm(h.action === "right" ? S.liked : S.passed, h.id);
    save();
    if (p) { next = current; current = { post: p, reason: null }; }
    renderDeck();
    toast("Brought it back");
  }

  function toggleSave(id, { learnIt = true } = {}) {
    const p = BY_ID.get(id);
    if (!p) return;
    if (isSaved(id)) {
      S.saved = S.saved.filter(x => x !== id);
      toast("Removed from bookmarks");
    } else {
      S.saved.unshift(id);
      if (learnIt) learn(p, SAVE_BONUS);
      toast("Bookmarked");
    }
    save();
    updateSavedCount();
  }

  // ---------- drag ----------
  function attachDrag(card) {
    let sx = 0, sy = 0, dx = 0, dragging = false, pid = null, decided = false;
    const like = card.querySelector(".stamp-like"), pass = card.querySelector(".stamp-pass");

    card.addEventListener("pointerdown", e => {
      if (e.target.closest(".tag")) return;
      sx = e.clientX; sy = e.clientY; dx = 0; pid = e.pointerId; dragging = true; decided = false;
    });
    card.addEventListener("pointermove", e => {
      if (!dragging || e.pointerId !== pid) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (!decided) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        decided = true;
        if (Math.abs(my) > Math.abs(mx)) { dragging = false; return; } // vertical = scroll text
        card.setPointerCapture(pid);
        card.classList.add("dragging");
      }
      dx = mx;
      card.style.transform = `translate(${dx}px, ${my * 0.2}px) rotate(${dx / 18}deg)`;
      const k = Math.min(Math.abs(dx) / 100, 1);
      like.style.opacity = dx > 0 ? k : 0;
      pass.style.opacity = dx < 0 ? k : 0;
    });
    const end = e => {
      if (!dragging || (e && e.pointerId !== pid)) return;
      dragging = false;
      card.classList.remove("dragging");
      if (Math.abs(dx) > 110) swipe(dx > 0 ? "right" : "left");
      else { card.style.transform = ""; like.style.opacity = pass.style.opacity = 0; }
    };
    card.addEventListener("pointerup", end);
    card.addEventListener("pointercancel", end);
  }

  // ---------- filter ----------
  function setFilter(f) {
    filter = f;
    const box = $("#deckFilter");
    box.hidden = !f;
    const label = f ? (f.type === "tag" ? `#${f.value}` : f.value) : "";
    if (f) $("#deckFilterLabel").textContent = label;
    current = next = null;
    fillDeck();
    showView("discover");
    if (f) {
      const n = candidates().length;
      toast(n ? `${n} unseen ideas in ${label}` : "You've seen all of these");
    }
  }

  // ---------- feed mode ----------
  function setMode(mode) {
    if (mode === S.mode) return;
    S.mode = mode; save();
    renderMode();
    current = next = null;
    fillDeck();
    toast(mode === "random" ? "Random: anything goes. Your swipes still count." : "For you: picked from your taste");
  }
  function renderMode() {
    document.querySelectorAll("[data-mode]").forEach(b => {
      const on = b.dataset.mode === S.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  }

  // ---------- books & thinkers you might like ----------
  // Rank each book (and thinker) by how well its ideas match your learned taste.
  function recommend(keyOf, limit) {
    const groups = new Map();
    for (const p of POSTS) {
      const k = keyOf(p);
      if (!k || k === "Unknown") continue;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p);
    }
    const liked = new Set(S.liked), passed = new Set(S.passed);
    const out = [];
    for (const [k, ps] of groups) {
      let sum = 0, nl = 0, np = 0;
      const tagSum = {};
      for (const p of ps) {
        sum += score(p);
        if (liked.has(p.id)) nl++;
        if (passed.has(p.id)) np++;
        for (const t of p.tags) tagSum[t] = (tagSum[t] || 0) + (S.tagW[t] || 0);
      }
      if (np > nl && np >= 2) continue; // you've mostly passed on this one
      // Average match, nudged up by ideas you liked and slightly toward bigger groups.
      const s = (sum / ps.length) * (ps.length / (ps.length + 0.5)) + 0.6 * nl - 0.3 * np;
      if (s <= 0) continue;
      const why = Object.entries(tagSum).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1])[0];
      out.push({ key: k, posts: ps, liked: nl, score: s, why: why && why[0] });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  function renderRecs() {
    const box = $("#recs");
    if (S.liked.length < 3) {
      box.innerHTML = `<p class="muted">Like a few more ideas and book and thinker suggestions will show up here.</p>`;
      return;
    }
    const books = recommend(p => p.source, 8);
    const thinkers = recommend(p => p.thinker, 12);
    const unseen = new Set(S.seen);
    box.innerHTML = `
      <h3 class="section-label">Books &amp; studies you might like</h3>
      <div class="list">${books.map(b => {
        const left = b.posts.filter(p => !unseen.has(p.id)).length;
        return `<div class="row rec" data-filter-source="${esc(b.key)}" role="button" tabindex="0">
          <div class="row-title">${esc(b.key)}</div>
          <div class="row-meta">${esc(b.posts[0].thinker)} · ${b.posts.length} idea${b.posts.length > 1 ? "s" : ""}${
            b.liked ? ` · ${b.liked} liked` : ""}${left ? ` · ${left} unseen` : ""}${b.why ? ` · #${esc(b.why)}` : ""}</div>
        </div>`;
      }).join("") || `<p class="muted">No strong matches yet.</p>`}</div>
      <h3 class="section-label">Thinkers you might like</h3>
      <div class="tag-cloud">${thinkers.map(t =>
        `<button class="pill" data-filter-thinker="${esc(t.key)}">${esc(t.key)}<small>${t.posts.length}</small></button>`).join("")
        || `<span class="muted">No strong matches yet.</span>`}</div>`;
  }

  // ---------- lists / modal ----------
  function rowHTML(p) {
    return `<div class="row" data-open="${esc(p.id)}" role="button" tabindex="0">
      <div class="row-title">${esc(p.title)}</div>
      <div class="row-meta">${esc(p.thinker)} · ${esc(p.source)}</div>
      <button class="row-save ${isSaved(p.id) ? "on" : ""}" data-save="${esc(p.id)}" aria-label="Bookmark">
        <svg viewBox="0 0 24 24" width="20" height="20"><path d="M6 3h12v18l-6-4-6 4z" fill="${isSaved(p.id) ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2"/></svg>
      </button>
    </div>`;
  }

  function openPost(id) {
    const p = BY_ID.get(id);
    if (!p) return;
    const on = isSaved(id);
    $("#modalSheet").innerHTML = `
      <span class="thinker">${esc(p.thinker)}</span>
      <h2>${esc(p.title)}</h2>
      <div class="card-body"><p>${esc(p.body)}</p></div>
      ${sourceHTML(p)}
      ${tagsHTML(p)}
      <div class="modal-actions">
        <button class="btn ${on ? "btn-save-on" : ""}" data-save="${esc(p.id)}">${on ? "Bookmarked ✓" : "Bookmark"}</button>
        <button class="btn btn-close" data-close>Close</button>
      </div>`;
    $("#modal").hidden = false;
  }
  const closeModal = () => { $("#modal").hidden = true; };

  function renderSaved() {
    const items = S.saved.map(id => BY_ID.get(id)).filter(Boolean);
    $("#savedList").innerHTML = items.map(rowHTML).join("");
    $("#savedEmpty").hidden = items.length > 0;
  }
  function updateSavedCount() {
    $("#savedCount").textContent = S.saved.length ? `(${S.saved.length})` : "";
  }

  // tag + thinker indexes
  const tagCounts = {}, thinkerCounts = {};
  for (const p of POSTS) {
    for (const t of p.tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
    thinkerCounts[p.thinker] = (thinkerCounts[p.thinker] || 0) + 1;
  }
  const MAIN_THINKERS = ["Socrates", "Plato", "Aristotle", "René Descartes", "John Locke", "Immanuel Kant", "Friedrich Nietzsche", "Karl Marx"];

  function renderExplore() {
    const q = $("#search").value.trim().toLowerCase().replace(/^#/, "");
    const tags = Object.keys(tagCounts)
      .filter(t => !q || t.includes(q))
      .sort((a, b) => tagCounts[b] - tagCounts[a]);
    $("#tagCloud").innerHTML = tags.map(t =>
      `<button class="pill" data-filter-tag="${esc(t)}">#${esc(t)}<small>${tagCounts[t]}</small></button>`).join("")
      || `<span class="muted">No matching tags</span>`;

    let thinkers = Object.keys(thinkerCounts).filter(t => !q || t.toLowerCase().includes(q));
    if (!q) thinkers = thinkers.filter(t => MAIN_THINKERS.includes(t) || thinkerCounts[t] >= 3);
    thinkers.sort((a, b) => thinkerCounts[b] - thinkerCounts[a]);
    $("#thinkerCloud").innerHTML = thinkers.map(t =>
      `<button class="pill" data-filter-thinker="${esc(t)}">${esc(t)}<small>${thinkerCounts[t]}</small></button>`).join("")
      || `<span class="muted">No matching thinkers</span>`;

    const label = $("#resultsLabel");
    if (q.length >= 2) {
      const hits = POSTS.filter(p =>
        p.title.toLowerCase().includes(q) || p.body.toLowerCase().includes(q) ||
        p.source.toLowerCase().includes(q) || p.tags.some(t => t.includes(q)) ||
        p.thinker.toLowerCase().includes(q)).slice(0, 60);
      label.hidden = false;
      label.textContent = `Ideas matching “${q}” (${hits.length}${hits.length === 60 ? "+" : ""})`;
      $("#searchResults").innerHTML = hits.map(rowHTML).join("");
    } else {
      label.hidden = true;
      $("#searchResults").innerHTML = "";
    }
  }

  function renderTaste() {
    const entries = Object.entries(S.tagW).filter(([, w]) => w !== 0).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...entries.map(e => Math.abs(e[1])));
    $("#stats").innerHTML = `
      <div class="stat"><b>${S.seen.length}</b><span>swiped</span></div>
      <div class="stat"><b>${S.liked.length}</b><span>liked</span></div>
      <div class="stat"><b>${S.saved.length}</b><span>saved</span></div>`;
    $("#tasteBars").innerHTML = entries.length ? entries.slice(0, 20).map(([t, w]) => `
      <div class="bar">
        <button class="tag" data-tag="${esc(t)}" style="justify-self:start">#${esc(t)}</button>
        <div class="bar-track"><div class="bar-fill ${w < 0 ? "neg" : ""}" style="width:${(Math.abs(w) / max) * 100}%"></div></div>
        <span class="bar-val">${w > 0 ? "+" : ""}${w}</span>
      </div>`).join("") : `<p class="muted">Swipe a few ideas and your taste will show up here.</p>`;
    const liked = [...S.liked].reverse().map(id => BY_ID.get(id)).filter(Boolean).slice(0, 50);
    $("#likedList").innerHTML = liked.map(rowHTML).join("") || `<p class="muted">No likes yet.</p>`;
    renderRecs();
  }

  // ---------- views ----------
  function showView(name) {
    document.querySelectorAll(".view").forEach(v => (v.hidden = v.id !== `view-${name}`));
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
    if (name === "saved") renderSaved();
    if (name === "explore") renderExplore();
    if (name === "taste") renderTaste();
    if (name === "discover") renderDeck();
    showView.current = name;
  }

  // ---------- events ----------
  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => showView(t.dataset.view)));
  $("#btnLike").addEventListener("click", () => swipe("right"));
  $("#btnPass").addEventListener("click", () => swipe("left"));
  $("#btnUndo").addEventListener("click", undo);
  $("#btnSave").addEventListener("click", () => {
    if (!current) return;
    toggleSave(current.post.id);
    const on = isSaved(current.post.id);
    $("#btnSave").classList.toggle("on", on);
    const card = deckEl.querySelector(".card:not(.behind)");
    if (on && card) { card.classList.remove("saved-flash"); void card.offsetWidth; card.classList.add("saved-flash"); }
  });
  $("#clearFilter").addEventListener("click", () => setFilter(null));
  $("#restartDeck").addEventListener("click", () => {
    const ids = new Set(candidatesAll().map(p => p.id));
    S.seen = S.seen.filter(id => !ids.has(id));
    save();
    current = next = null;
    fillDeck();
  });
  function candidatesAll() { return POSTS.filter(matchesFilter); }

  $("#search").addEventListener("input", renderExplore);
  $("#resetTaste").addEventListener("click", () => {
    if (!confirm("Reset your learned taste and swipe history? Bookmarks are kept.")) return;
    const saved = S.saved;
    S = blank(); S.saved = saved; save();
    current = next = null; fillDeck(); renderTaste();
    toast("Taste reset");
  });

  // Delegated clicks: tags, rows, bookmark buttons, modal close
  document.addEventListener("click", e => {
    const saveBtn = e.target.closest("[data-save]");
    if (saveBtn) {
      e.stopPropagation();
      const id = saveBtn.dataset.save;
      toggleSave(id, { learnIt: true });
      if (!$("#modal").hidden) openPost(id);
      if (showView.current === "saved") renderSaved();
      else if (showView.current === "explore") renderExplore();
      else if (showView.current === "taste") renderTaste();
      if (current && current.post.id === id) $("#btnSave").classList.toggle("on", isSaved(id));
      return;
    }
    const tag = e.target.closest("[data-tag]");
    if (tag) { closeModal(); setFilter({ type: "tag", value: tag.dataset.tag }); return; }
    const ft = e.target.closest("[data-filter-tag]");
    if (ft) { setFilter({ type: "tag", value: ft.dataset.filterTag }); return; }
    const fth = e.target.closest("[data-filter-thinker]");
    if (fth) { setFilter({ type: "thinker", value: fth.dataset.filterThinker }); return; }
    const fs = e.target.closest("[data-filter-source]");
    if (fs) { setFilter({ type: "source", value: fs.dataset.filterSource }); return; }
    const md = e.target.closest("[data-mode]");
    if (md) { setMode(md.dataset.mode); return; }
    const row = e.target.closest("[data-open]");
    if (row) { openPost(row.dataset.open); return; }
    if (e.target.closest("[data-close]")) closeModal();
  });

  document.addEventListener("keydown", e => {
    if (e.target.matches("input, textarea")) return;
    if (e.key === "Escape") return closeModal();
    if (showView.current !== "discover" || !$("#modal").hidden) return;
    if (e.key === "ArrowRight") swipe("right");
    else if (e.key === "ArrowLeft") swipe("left");
    else if (e.key.toLowerCase() === "b") $("#btnSave").click();
    else if (e.key.toLowerCase() === "z") undo();
  });

  // ---------- boot ----------
  if (!POSTS.length) {
    deckEl.innerHTML = `<div class="empty"><p class="empty-title">No ideas loaded</p><p class="empty-sub">Run <code>scripts/build-data.ps1</code> to generate data/posts.js.</p></div>`;
    return;
  }
  updateSavedCount();
  renderMode();
  showView.current = "discover";
  fillDeck();

  // Offline / installable support (service workers only run over http(s), not file://)
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
