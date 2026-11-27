// DevOps Scroll — a doomscrolling course from absolute beginner to DevOps engineer, built around the
// open-source Memos app as the worked example. Content is generated from content/*.md by scripts/build_content.py.
(() => {
  "use strict";

  const CUR = window.CURRICULUM || [];
  const MCQ = window.MCQ || [];
  const SCEN = window.SCEN || [];
  const LAB = window.LAB || [];
  const MODULES = CUR;
  const STORE_KEY = "devopsscroll:v2";

  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const plain = (h) => String(h || "").replace(/<[^>]+>/g, "");

  // ---------------------------------------------------------------- progress (saved on this device; ☁️ Sync carries it to others)
  const S = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();
  S.learn ||= {}; S.quiz ||= {}; S.scen ||= {}; S.lab ||= {}; S.ui ||= {};
  let saveT = null;
  const flush = () => { clearTimeout(saveT); saveT = null; try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch {} };
  const save = () => { clearTimeout(saveT); saveT = setTimeout(flush, 150); };
  // write any pending change before the page is hidden or closed (phones kill background tabs)
  addEventListener("pagehide", () => saveT && flush());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && saveT) flush(); });

  // ---------------------------------------------------------------- diagrams (Mermaid, loaded on first use)
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const diagrams = {
    loading: null, n: 0,
    load() {
      return (this.loading ||= new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "vendor/mermaid.min.js";
        s.onload = () => {
          window.mermaid.initialize({
            startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral",
            fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif", fontSize: 14,
            flowchart: { htmlLabels: true, curve: "basis", padding: 8, nodeSpacing: 28, rankSpacing: 34, useMaxWidth: true },
            sequence: { useMaxWidth: true, mirrorActors: false, boxMargin: 6, messageFontSize: 13 },
            themeVariables: dark ? { primaryColor: "#1b2230", primaryBorderColor: "#4fd1a5", lineColor: "#8b95a7", primaryTextColor: "#e6e9ef" }
              : { primaryColor: "#eef7f3", primaryBorderColor: "#0f9d74", lineColor: "#5d6677" },
          });
          resolve(window.mermaid);
        };
        s.onerror = reject;
        document.head.appendChild(s);
      }));
    },
    async render(node) {
      if (node.dataset.done) return;
      node.dataset.done = "1";
      try {
        const m = await this.load();
        const { svg } = await m.render("dg" + ++this.n, node.dataset.code);
        node.querySelector(".dg").innerHTML = svg;
      } catch (e) {
        node.querySelector(".dg").innerHTML = `<pre><code>${esc(node.dataset.code)}</code></pre>`;
      }
    },
    near(cardNode) {
      // render diagrams in this card and the next two, so they're ready before you get there
      let c = cardNode;
      for (let k = 0; k < 3 && c; k++, c = c.nextElementSibling) c.querySelectorAll?.(".diagram:not([data-done])").forEach((d) => this.render(d));
    },
  };

  // ---------------------------------------------------------------- blocks
  function renderBlocks(blocks, ctx = {}) { return (blocks || []).map((b, i) => renderBlock(b, ctx, i)).join(""); }
  function renderBlock(b, ctx, i) {
    switch (b.type) {
      case "html": return `<div class="md">${b.html}</div>`;
      case "p": return `<p>${b.html}</p>`;
      case "note": return `<div class="note ${b.kind}">${b.html}</div>`;
      case "pre": return `<pre><code>${esc(b.text)}</code></pre>`;
      case "callout": return `<div class="callout ${b.kind}">${renderBlocks(b.blocks)}</div>`;
      case "diagram":
        return `<figure class="diagram" data-code="${esc(b.code)}"><div class="dg"><div class="dg-wait">drawing diagram…</div></div>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>`;
      case "code":
        return `<div class="code">${b.file ? `<div class="code-head">${b.href ? `<a href="${esc(b.href)}" target="_blank" rel="noopener">📄 ${esc(b.file)}</a>` : `📄 ${esc(b.file)}`}<button type="button" class="copy" aria-label="Copy code">Copy</button></div>` : `<button type="button" class="copy floating" aria-label="Copy code">Copy</button>`}<pre><code>${esc(b.code)}</code></pre></div>`;
      case "output": return `<pre class="out"><code>${esc(b.text)}</code></pre>`;
      case "term": return `<div class="term" data-i="${i}"></div>`;
      case "check": return `<div class="inline-check" data-i="${i}"></div>`;
      case "list": {
        const heads = b.items.map((x) => /^<b>\d+\.\s/.test(x));
        if (b.ordered && heads.some(Boolean)) return `<ul class="plain">${b.items.map((x, k) => `<li class="${heads[k] ? "lh" : ""}">${x}</li>`).join("")}</ul>`;
        const tag = b.ordered ? "ol" : "ul";
        return `<${tag}${b.ordered && b.start > 1 ? ` start="${b.start}"` : ""}>${b.items.map((x) => `<li>${x}</li>`).join("")}</${tag}>`;
      }
      case "table": {
        const rows = b.rows.slice(); const head = b.head ? rows.shift() : null;
        return `<div class="tbl"><table>${head ? `<thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      }
      default: return "";
    }
  }
  // Wire up interactive pieces inside a rendered node.
  function hydrate(node, blocks, hooks = {}) {
    node.querySelectorAll(".md table").forEach((t) => { if (!t.parentElement.classList.contains("tbl")) { const w = el("div", "tbl"); t.replaceWith(w); w.appendChild(t); } });
    node.querySelectorAll(".copy").forEach((b) => b.onclick = async () => {
      const code = b.closest(".code").querySelector("pre").innerText;
      try { await navigator.clipboard.writeText(code); b.textContent = "Copied ✓"; } catch { b.textContent = "Select & copy"; }
      setTimeout(() => (b.textContent = "Copy"), 1500);
    });
    node.querySelectorAll(".term").forEach((t) => terminal(t, blocks[+t.dataset.i], hooks.onTerm));
    node.querySelectorAll(".inline-check").forEach((t) => t.appendChild(mcqEl(blocks[+t.dataset.i].mcq, { onAnswer: hooks.onCheck })));
  }

  // ---------------------------------------------------------------- multiple choice
  // q: {q:[blocks], options:[{t, ok, why?}], explain?}. Options are shuffled each time.
  function mcqEl(q, { onAnswer, letters = true, previous } = {}) {
    const wrap = el("div", "mcq");
    wrap.innerHTML = `<div class="mcq-q">${renderBlocks(q.q)}</div><div class="opts"></div><div class="mcq-after" hidden></div>`;
    hydrate(wrap.querySelector(".mcq-q"), q.q);
    const order = shuffle(q.options.map((_, i) => i));
    const opts = wrap.querySelector(".opts");
    order.forEach((oi, k) => {
      const o = q.options[oi];
      const b = el("button", "opt", `<span class="key">${"ABCDEF"[k]}</span><span class="t">${o.t}</span>`);
      b.type = "button"; b.dataset.oi = oi;
      b.onclick = () => choose(oi);
      opts.appendChild(b);
    });
    wrap._choose = (k) => { const b = opts.children[k]; if (b) b.click(); };
    function choose(oi) {
      if (wrap.dataset.answered) return;
      wrap.dataset.answered = "1";
      const right = q.options[oi].ok;
      [...opts.children].forEach((b) => {
        const o = q.options[+b.dataset.oi];
        b.disabled = true;
        if (o.ok) b.classList.add("right");
        if (+b.dataset.oi === oi && !o.ok) b.classList.add("wrong");
        if (+b.dataset.oi === oi) b.classList.add("chosen");
        if (o.why) b.insertAdjacentHTML("beforeend", `<span class="why">${o.why}</span>`);
      });
      const after = wrap.querySelector(".mcq-after");
      after.innerHTML = `<div class="verdict ${right ? "good" : "bad"}">${right ? "✓ Correct" : "✗ Not quite"}</div>${q.explain ? `<div class="md explain">${q.explain}</div>` : ""}`;
      after.hidden = false;
      onAnswer && onAnswer(right, wrap);
    }
    if (previous != null) { /* show history marker only */ }
    return wrap;
  }

  // ---------------------------------------------------------------- practice terminal
  const norm = (s) => s.trim().replace(/\s+/g, " ").replace(/\s*\\\s*/g, " ");
  function terminal(node, b, onRun) {
    node.innerHTML = `
      <div class="term-bar"><i></i><i></i><i></i><span>bash — practice terminal</span></div>
      <div class="term-task">Type this command:<code>${esc(b.cmd)}</code></div>
      <div class="term-body" aria-live="polite"><label class="term-line"><span class="ps">$</span><input autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Type the command"></label></div>
      <div class="term-actions"><button type="button" class="btn small" data-run>▶ Run it for me</button><span class="term-msg"></span></div>`;
    const input = node.querySelector("input"), body = node.querySelector(".term-body"), msg = node.querySelector(".term-msg");
    let done = false;
    const finish = async (typed) => {
      if (done) return; done = true;
      input.disabled = true;
      if (typed !== true) {
        for (const ch of b.cmd) { input.value += ch; await new Promise((r) => setTimeout(r, 12)); }
      }
      const out = el("pre", "term-out");
      body.appendChild(out);
      const lines = (b.output || "").split("\n");
      for (const line of lines) { out.textContent += line + "\n"; await new Promise((r) => setTimeout(r, Math.min(60, 400 / lines.length))); }
      body.insertAdjacentHTML("beforeend", `<div class="term-line done"><span class="ps">$</span><span class="cursor"></span></div>`);
      node.classList.add("ran");
      msg.textContent = "✓ done";
      onRun && onRun();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (norm(input.value) === norm(b.cmd)) { finish(true); }
      else if (!input.value.trim()) { msg.textContent = "Type the command above, then press Enter"; }
      else {
        const a = norm(input.value), x = norm(b.cmd);
        let k = 0; while (k < a.length && a[k] === x[k]) k++;
        msg.innerHTML = `Not quite: check from “<b>${esc(x.slice(k, k + 12) || "end")}</b>”`;
      }
    });
    node.querySelector("[data-run]").onclick = () => { input.value = ""; finish(false); };
  }

  // ---------------------------------------------------------------- shared feed helpers
  function card(innerHTML, cls = "") { const c = el("article", "card " + cls); c.appendChild(el("div", "card-inner", innerHTML)); return c; }
  function watchCurrent(feed, onShow) {
    let raf = 0;
    const check = () => {
      raf = 0;
      const mid = feed.scrollTop + feed.clientHeight / 2;
      for (const c of feed.children) {
        if (c.offsetTop <= mid && c.offsetTop + c.offsetHeight > mid) {
          if (feed._current !== c) { feed._current = c; diagrams.near(c); onShow && onShow(c); }
          break;
        }
      }
      if (feed._more) feed._more();
    };
    feed.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(check); }, { passive: true });
    feed._check = check;
  }
  const toolbar = $("#toolbar");
  function chips(defs, active, onPick) {
    return defs.map((d) => {
      const b = el("button", "chip" + (d.wide ? " wide" : ""), esc(d.label) + (d.n != null ? `<span class="n">${d.n}</span>` : ""));
      b.type = "button"; b.setAttribute("aria-pressed", String(d.id === active)); b.onclick = () => onPick(d.id);
      return b;
    });
  }
  const stat = (id, text) => { const s = el("span", "stat", text); s.id = id; return s; };
  function step(feed, dir) { feed.scrollBy({ top: dir * feed.clientHeight, behavior: "smooth" }); }
  const levelBadge = (lv) => lv ? `<span class="badge lv-${esc(String(lv).toLowerCase())}">${esc(lv)}</span>` : "";

  // ================================================================= LEARN
  const learn = {
    feed: $("#view-learn"),
    module: MODULES.find((m) => m.id === S.ui.module) || MODULES[0],
    flat(m) { const out = []; m.lessons.forEach((l, li) => l.cards.forEach((c, ci) => out.push({ l, li, c, ci }))); return out; },
    prog(m) { return (S.learn[m.id] ||= { seen: {}, last: 0 }); },
    pct(m) { const n = this.flat(m).length; return n ? Math.round((Object.keys(this.prog(m).seen).length / n) * 100) : 0; },

    toolbar() {
      const m = this.module;
      toolbar.replaceChildren(...chips([{ id: "m", label: `${m.icon} ${m.title}`, wide: true }], "m", () => this.openSheet()),
        ...chips([{ id: "list", label: "☰ All modules" }], "", () => this.openSheet()));
    },
    open(m, idx) { this.module = m; S.ui.module = m.id; save(); this.render(idx); },
    render(startIdx) {
      this.toolbar();
      const f = this.feed, m = this.module, flat = this.flat(m);
      f.replaceChildren(); f._current = null;
      f.appendChild(this.cover(m, flat.length));
      flat.forEach((x, i) => f.appendChild(this.cardEl(m, x, i, flat.length)));
      f.appendChild(this.endCard(m));
      const idx = startIdx ?? this.prog(m).last ?? 0;
      requestAnimationFrame(() => { const t = idx > 0 ? f.children[idx + 1] : f.children[0]; f.scrollTop = t ? t.offsetTop : 0; f._check(); });
    },
    cover(m, n) {
      const pct = this.pct(m);
      const lessons = m.lessons.map((l, i) => `<li>${esc(l.title)}</li>`).join("");
      const c = card(`
        <div class="meta">${levelBadge(m.level)}<span>${m.lessons.length} lesson${m.lessons.length > 1 ? "s" : ""} · ${n} cards · ~${Math.max(2, Math.round(n * 0.5))} min</span></div>
        <div class="big">${m.icon}</div>
        <h2>${esc(m.title)}</h2>
        ${m.summary ? `<p class="muted">${esc(m.summary)}</p>` : ""}
        <div class="progress"><i style="width:${pct}%"></i></div><p class="muted small">${pct}% seen</p>
        <div class="lbl">Lessons</div><ol class="lessons">${lessons}</ol>
        ${m.links && m.links.length ? `<div class="lbl">Files in the example project</div><div class="links">${m.links.map((l) => `<span class="chip-file">📄 ${esc(l.label)}</span>`).join("")}</div>` : ""}
        <p class="muted">Swipe up to start ↑</p>`, "cover");
      c._learn = { m, i: -1 };
      return c;
    },
    cardEl(m, x, i, n) {
      const { l, c } = x;
      const head = `<div class="meta"><span class="badge accent">${m.icon} ${esc(m.title)}</span><span>${i + 1}/${n}</span></div>
        <div class="progress"><i style="width:${((i + 1) / n) * 100}%"></i></div>
        <div class="lesson">${esc(l.title)}</div>`;
      let node;
      if (c.type === "check") {
        node = card(head + `<h2>🧩 Quick check</h2><div class="slot"></div>`, "check");
        node.querySelector(".slot").appendChild(mcqEl(c.mcq, { onAnswer: (ok) => {
          const r = (S.quiz[c.mcq.id || plain(JSON.stringify(c.mcq.q)).slice(0, 60)] ||= { r: 0, w: 0 }); r[ok ? "r" : "w"]++; save();
        } }));
      } else {
        node = card(head + `<h2>${esc(c.title)}</h2><div class="body">${renderBlocks(c.blocks)}</div>`);
        hydrate(node, c.blocks);
      }
      node._learn = { m, i };
      return node;
    },
    endCard(m) {
      const i = MODULES.indexOf(m), next = MODULES[i + 1];
      const node = card(`
        <div class="big center">✅</div><h2 class="center">Module complete</h2>
        <p class="muted center">${esc(m.title)}</p>
        ${next ? `<button type="button" class="btn primary" data-next>Next: ${next.icon} ${esc(next.title)} →</button>` : ""}
        <button type="button" class="btn" data-quiz>🧠 Quiz me on ${esc(m.topic)}</button>
        <button type="button" class="btn" data-lab>🛠️ Go to the Build Lab</button>
        <button type="button" class="btn" data-list>☰ All modules</button>`);
      node.querySelector(".card-inner").classList.add("center-col");
      if (next) node.querySelector("[data-next]").onclick = () => this.open(next, 0);
      node.querySelector("[data-quiz]").onclick = () => { quiz.setFilter(quiz.hasTopic(m.topic) ? "t:" + m.topic : "all"); tabs.show("quiz"); };
      node.querySelector("[data-lab]").onclick = () => tabs.show("lab");
      node.querySelector("[data-list]").onclick = () => this.openSheet();
      return node;
    },
    onShow(c) {
      if (!c._learn || c._learn.i < 0) return;
      const p = this.prog(c._learn.m); p.seen[c._learn.i] = 1; p.last = c._learn.i; save();
    },
    openSheet() {
      openSheet("Modules", (body) => {
        let last = "";
        MODULES.forEach((m, idx) => {
          const group = m.level;
          if (group !== last) { body.appendChild(el("h3", "", esc(group))); last = group; }
          const pct = this.pct(m);
          const b = el("button", "mod", `<span class="num">${m.icon}</span><span>${esc(m.title)}</span><span class="pct">${pct}%</span><div class="progress"><i style="width:${pct}%"></i></div>`);
          b.type = "button"; b.setAttribute("aria-current", String(m === this.module));
          b.onclick = () => { sheet.close(); this.open(m); };
          body.appendChild(b);
        });
      });
    },
  };

  // ================================================================= QUIZ (multiple choice)
  const quiz = {
    feed: $("#view-quiz"),
    filter: S.ui.quiz || "all",
    session: { r: 0, n: 0 },
    deck: [], pos: 0,
    topics() { const c = {}; MCQ.forEach((q) => { c[q.topic] = (c[q.topic] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]); },
    hasTopic(t) { return MCQ.some((q) => q.topic === t); },
    rec(q) { return S.quiz[q.id]; },
    pool(f = this.filter) {
      if (f === "all") return MCQ;
      if (f === "missed") return MCQ.filter((q) => { const r = this.rec(q); return r && r.w > r.r; });
      if (f === "new") return MCQ.filter((q) => !this.rec(q));
      if (f.startsWith("t:")) return MCQ.filter((q) => q.topic === f.slice(2));
      if (f.startsWith("l:")) return MCQ.filter((q) => (q.level || "") === f.slice(2));
      if (f.startsWith("s:")) return MCQ.filter((q) => (q.source || "").toLowerCase().includes(f.slice(2)));
      return MCQ;
    },
    toolbar() {
      const missed = this.pool("missed").length;
      const defs = [{ id: "all", label: "All", n: MCQ.length }, ...(missed ? [{ id: "missed", label: "❌ Missed", n: missed }] : []),
        { id: "new", label: "🆕 New", n: this.pool("new").length },
        { id: "s:tech-vault", label: "tech-vault", n: this.pool("s:tech-vault").length }, { id: "s:revision", label: "Revision notes", n: this.pool("s:revision").length },
        ...["Beginner", "Intermediate", "Advanced"].map((l) => ({ id: "l:" + l, label: l, n: this.pool("l:" + l).length })),
        ...this.topics().map(([t, n]) => ({ id: "t:" + t, label: t, n }))];
      toolbar.replaceChildren(stat("quizStat", `✓ ${this.session.r}/${this.session.n}`), ...chips(defs, this.filter, (id) => this.setFilter(id)));
      toolbar.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
    },
    setFilter(f) { this.filter = S.ui.quiz = f; save(); if (tabs.current === "quiz") this.render(); else this.dirty = true; },
    buildDeck() {
      const score = (q) => { const r = this.rec(q); if (!r) return Math.random(); if (r.w > r.r) return 0.4 + Math.random(); return 1.5 + r.r - r.w + Math.random(); };
      this.deck = this.pool().map((q) => [score(q), q]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      this.pos = 0;
    },
    render() {
      this.dirty = false; this.toolbar();
      const f = this.feed; f.replaceChildren(); f._current = null;
      this.buildDeck();
      if (!this.deck.length) { f.appendChild(card(`<h2 class="center">Nothing here yet 🎉</h2><p class="muted center">Pick another filter above.</p>`)); return; }
      this.more(); f.scrollTop = 0; requestAnimationFrame(() => f._check());
    },
    more() { for (let k = 0; k < 10; k++) { if (this.pos >= this.deck.length) this.buildDeck(); this.feed.appendChild(this.cardEl(this.deck[this.pos++])); } },
    cardEl(q) {
      const r = this.rec(q);
      const node = card(`<div class="meta"><span class="badge accent">${esc(q.topic)}</span>${levelBadge(q.level)}<span>${esc(q.source || "")}</span>${r ? `<span>${r.r}✓ ${r.w}✗</span>` : `<span class="badge warn">new</span>`}</div><div class="slot"></div>`, "quiz");
      node._q = q;
      const m = mcqEl(q, { onAnswer: (ok, w) => this.answer(node, ok) });
      node.querySelector(".slot").appendChild(m);
      node._mcq = m;
      return node;
    },
    answer(node, ok) {
      const q = node._q, r = (S.quiz[q.id] ||= { r: 0, w: 0 });
      r[ok ? "r" : "w"]++; r.t = Date.now(); save();
      this.session.n++; if (ok) this.session.r++;
      const s = $("#quizStat"); if (s) s.textContent = `✓ ${this.session.r}/${this.session.n}`;
      if (!ok) { const again = this.cardEl(q); const at = [...this.feed.children].indexOf(node) + 6; this.feed.insertBefore(again, this.feed.children[at] || null); }
      const nx = el("button", "btn primary next", "Next question ↓"); nx.type = "button"; nx.onclick = () => step(this.feed, 1);
      node.querySelector(".mcq-after").appendChild(nx);
    },
  };

  // ================================================================= SCENARIOS (multiple choice)
  const scen = {
    feed: $("#view-scen"),
    filter: S.ui.scen || "all",
    pool(f = this.filter) {
      if (f === "all") return SCEN;
      if (f === "todo") return SCEN.filter((s) => !S.scen[s.id]);
      if (f.startsWith("t:")) return SCEN.filter((s) => s.topic === f.slice(2));
      if (f.startsWith("l:")) return SCEN.filter((s) => s.level === f.slice(2));
      if (f.startsWith("s:")) return SCEN.filter((s) => (s.source || "").toLowerCase().includes(f.slice(2)));
      return SCEN;
    },
    toolbar() {
      const c = {}; SCEN.forEach((s) => (c[s.topic] = (c[s.topic] || 0) + 1));
      const done = SCEN.filter((s) => S.scen[s.id]).length;
      const defs = [{ id: "all", label: "All", n: SCEN.length }, { id: "todo", label: "Not done", n: SCEN.length - done },
        { id: "s:example", label: "🔧 Example project", n: this.pool("s:example").length },
        ...["Junior", "Mid", "Senior"].map((l) => ({ id: "l:" + l, label: l, n: this.pool("l:" + l).length })),
        ...Object.entries(c).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ id: "t:" + t, label: t, n }))];
      toolbar.replaceChildren(stat("scenStat", `🎯 ${done}/${SCEN.length}`), ...chips(defs, this.filter, (id) => { this.filter = S.ui.scen = id; save(); this.render(); }));
      toolbar.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
    },
    render() {
      this.toolbar();
      const f = this.feed; f.replaceChildren(); f._current = null;
      const list = this.pool();
      if (!list.length) f.appendChild(card(`<h2 class="center">All done 🎉</h2><p class="muted center">Pick another filter above.</p>`));
      list.forEach((s, i) => f.appendChild(this.cardEl(s, i, list.length)));
      f.scrollTop = 0; requestAnimationFrame(() => f._check());
    },
    cardEl(s, i, n) {
      const prev = S.scen[s.id];
      const node = card(`
        <div class="meta"><span class="badge ${/example/i.test(s.source) ? "accent" : "blue"}">${/example/i.test(s.source) ? "🔧 Example project" : esc(s.topic)}</span>${s.level ? `<span class="badge">${esc(s.level)}</span>` : ""}<span>${esc(/example/i.test(s.source) ? s.topic : s.source)}</span><span>${i + 1}/${n}</span>${prev ? `<span class="badge ${prev === "r" ? "good" : "warn"}">${prev === "r" ? "got it" : "review"}</span>` : ""}</div>
        <h2>${esc(s.title)}</h2>
        <div class="body situation">${renderBlocks(s.situation)}</div>
        <div class="slot"></div>
        ${s.links && s.links.length ? `<div class="links-after" hidden><div class="lbl">Files involved</div><div class="links">${s.links.map((l) => `<span class="chip-file">📄 ${esc(l.label)}</span>`).join("")}</div></div>` : ""}`, "scen");
      hydrate(node.querySelector(".situation"), s.situation);
      const m = mcqEl(s, { onAnswer: (ok) => {
        S.scen[s.id] = ok ? "r" : "w"; save();
        const la = node.querySelector(".links-after"); if (la) la.hidden = false;
        const st = $("#scenStat"); if (st) st.textContent = `🎯 ${SCEN.filter((x) => S.scen[x.id]).length}/${SCEN.length}`;
        const nx = el("button", "btn primary next", "Next scenario ↓"); nx.type = "button"; nx.onclick = () => step(this.feed, 1);
        node.querySelector(".mcq-after").appendChild(nx);
      } });
      node.querySelector(".slot").appendChild(m);
      node._mcq = m;
      return node;
    },
  };

  // ================================================================= MY PROJECT (values the project track fills in)
  const PROJECT_FIELDS = [
    ["app", "App name (lowercase, no spaces)", "myapp"],
    ["port", "Port the app listens on", "3000"],
    ["health", "Health-check path", "/health"],
    ["github", "GitHub username", "your-username"],
    ["repo", "Infra repo name", "myapp-aws-infra"],
    ["domain", "Your domain (hosted zone)", "example.com"],
    ["host", "Subdomain for the app", "app"],
    ["region", "AWS Region", "eu-west-2"],
    ["account", "AWS account ID", "123456789012"],
    ["bucket", "Terraform state bucket (globally unique)", "myapp-tfstate-example"],
    ["email", "Alert email", "you@example.com"],
  ];
  const project = () => {
    const p = {};
    PROJECT_FIELDS.forEach(([k, , d]) => { const v = ((S.project || {})[k] || "").trim(); p[k] = v || d; });
    p.fqdn = `${p.host}.${p.domain}`;
    p.ecr = `${p.account}.dkr.ecr.${p.region}.amazonaws.com/${p.app}`;
    return p;
  };
  // Swap {{key}} tokens for the learner's values. HTML fields get escaped values; code and commands get raw ones.
  const HTML_KEYS = new Set(["html", "t", "why", "explain"]);
  function fill(obj, key) {
    if (typeof obj === "string") {
      if (!obj.includes("{{")) return obj;
      const p = project();
      return obj.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in p ? (HTML_KEYS.has(key) ? esc(p[k]) : p[k]) : m));
    }
    if (Array.isArray(obj)) return obj.map((x) => fill(x, key));
    if (obj && typeof obj === "object") { const o = {}; for (const [k, v] of Object.entries(obj)) o[k] = fill(v, k); return o; }
    return obj;
  }
  function openProjectSheet(onSave) {
    openSheet("My project", (body) => {
      body.appendChild(el("p", "muted small", "These values fill in every command and code snippet in the project track. They're saved on this device only."));
      const form = el("form", "proj-form");
      const cur = S.project || {};
      PROJECT_FIELDS.forEach(([k, label, d]) => {
        const row = el("label", "proj-row", `<span>${esc(label)}</span>`);
        const inp = document.createElement("input");
        inp.name = k; inp.placeholder = d; inp.value = cur[k] || ""; inp.autocapitalize = "off"; inp.spellcheck = false;
        row.appendChild(inp); form.appendChild(row);
      });
      const btn = el("button", "btn primary", "Save");
      btn.type = "submit"; form.appendChild(btn);
      form.onsubmit = (e) => {
        e.preventDefault();
        S.project = {};
        new FormData(form).forEach((v, k) => { S.project[k] = String(v).trim().replace(/[<>"'`]/g, ""); });
        save(); sheet.close(); onSave && onSave();
      };
      body.appendChild(form);
    });
  }

  // ================================================================= BUILD LAB (several tracks)
  const lab = {
    feed: $("#view-lab"),
    track: LAB.find((t) => t.id === S.ui.labTrack) || LAB[0],
    get stages() { return this.track ? this.track.stages : []; },
    stage: 0,
    // The first track keeps the original "stage.step" keys so earlier progress isn't lost.
    key(si, i, t = this.track) { return t === LAB[0] ? `${si}.${i}` : `${t.id}:${si}.${i}`; },
    stageDone(si, t = this.track) { return t.stages[si].steps.filter((_, i) => S.lab[this.key(si, i, t)]).length; },
    total(t = this.track) { return t.stages.reduce((a, s) => a + s.steps.length, 0); },
    doneAll(t = this.track) { return t.stages.reduce((a, s, si) => a + this.stageDone(si, t), 0); },
    toolbar() {
      const s = this.stages[this.stage];
      if (!s) { toolbar.replaceChildren(); return; }
      toolbar.replaceChildren(stat("labStat", `🛠️ ${this.doneAll()}/${this.total()}`),
        ...chips(LAB.map((t) => ({ id: t.id, label: `${t.icon} ${t.title}` })), this.track.id, (id) => this.setTrack(id)),
        ...(this.track.project ? chips([{ id: "p", label: "⚙️ My project" }], "", () => openProjectSheet(() => this.render())) : []),
        ...chips([{ id: "s", label: `${this.stage + 1}. ${s.title}`, wide: true }], "", () => this.openSheet()));
    },
    setTrack(id) {
      const t = LAB.find((x) => x.id === id);
      if (!t || t === this.track) { this.openSheet(); return; }
      this.track = t; S.ui.labTrack = id; save();
      this.stage = Math.min((S.ui.labStage || {})[id] || 0, t.stages.length - 1);
      this.render();
    },
    open(si, stepIdx) {
      this.stage = si; (S.ui.labStage ||= {})[this.track.id] = si; save();
      this.render(stepIdx);
    },
    render(stepIdx) {
      this.toolbar();
      const f = this.feed; f.replaceChildren(); f._current = null;
      const s = this.stages[this.stage];
      if (!s) { f.appendChild(card(`<h2>Lab coming soon</h2>`)); return; }
      f.appendChild(this.cover(s));
      s.steps.forEach((st, i) => f.appendChild(this.stepEl(s, st, i)));
      f.appendChild(this.endCard());
      const first = stepIdx ?? s.steps.findIndex((_, i) => !S.lab[this.key(this.stage, i)]);
      requestAnimationFrame(() => { const t = first > 0 ? f.children[first + 1] : f.children[0]; f.scrollTop = t ? t.offsetTop : 0; f._check(); });
    },
    fill(x) { return this.track && this.track.project ? fill(x) : x; },
    cover(s0) {
      const s = this.fill(s0);
      const si = this.stage, done = this.stageDone(si);
      const node = card(`
        <div class="meta"><span class="badge accent">${this.track.icon} ${esc(this.track.title)} · Stage ${si + 1} of ${this.stages.length}</span>${s.time ? `<span>⏱ ${esc(s.time)}</span>` : ""}<span>${done}/${s.steps.length} steps done</span></div>
        <div class="big">${s.icon}</div><h2>${esc(s.title)}</h2>
        <div class="body">${renderBlocks(s.intro)}</div>
        <div class="lbl">Steps</div><ol class="lessons">${s.steps.map((st, i) => `<li class="${S.lab[this.key(si, i)] ? "ticked" : ""}">${esc(st.title)}</li>`).join("")}</ol>
        <p class="muted">Swipe up to start ↑</p>`, "cover");
      hydrate(node, s.intro);
      return node;
    },
    stepEl(s, st0, i) {
      const st = this.fill(st0);
      const si = this.stage, k = this.key(si, i), done = !!S.lab[k];
      const node = card(`
        <div class="meta"><span class="badge accent">${s.icon} Stage ${si + 1}</span><span>Step ${i + 1}/${s.steps.length}</span>${done ? `<span class="badge good">done</span>` : ""}</div>
        <div class="progress"><i style="width:${((i + 1) / s.steps.length) * 100}%"></i></div>
        <h2>${esc(st.title)}</h2>
        <div class="body">${renderBlocks(st.blocks)}</div>
        <button type="button" class="btn ${done ? "" : "primary"} mark">${done ? "✓ Step done" : "Mark step done ✓"}</button>`, "lab");
      const mark = node.querySelector(".mark");
      const setDone = () => { S.lab[k] = 1; save(); mark.textContent = "✓ Step done"; mark.classList.remove("primary"); const st2 = $("#labStat"); if (st2) st2.textContent = `🛠️ ${this.doneAll()}/${this.total()}`; };
      const needs = st.blocks.filter((b) => b.type === "term" || b.type === "check").length;
      let got = 0;
      const progress = () => { got++; if (got >= needs) setDone(); };
      hydrate(node, st.blocks, { onTerm: progress, onCheck: progress });
      mark.onclick = () => { setDone(); setTimeout(() => step(this.feed, 1), 250); };
      return node;
    },
    endCard() {
      const si = this.stage, next = this.stages[si + 1];
      const other = LAB.find((t) => t !== this.track);
      const node = card(`<div class="big center">🎉</div><h2 class="center">Stage ${si + 1} complete</h2>
        ${next ? `<button type="button" class="btn primary" data-next>Next stage: ${next.icon} ${esc(next.title)} →</button>` : `<p class="center">You've finished the ${esc(this.track.title)} track. ${esc(this.track.summary || "")}</p>${other ? `<button type="button" class="btn primary" data-track>Try the ${other.icon} ${esc(other.title)} track →</button>` : ""}`}
        <button type="button" class="btn" data-list>☰ All stages</button>`);
      node.querySelector(".card-inner").classList.add("center-col");
      if (next) node.querySelector("[data-next]").onclick = () => this.open(si + 1, 0);
      const tb = node.querySelector("[data-track]"); if (tb) tb.onclick = () => this.setTrack(other.id);
      node.querySelector("[data-list]").onclick = () => this.openSheet();
      return node;
    },
    openSheet() {
      openSheet("Build Lab", (body) => {
        LAB.forEach((t) => {
          body.appendChild(el("h3", "", `${t.icon} ${esc(t.title)} · ${this.doneAll(t)}/${this.total(t)} steps`));
          if (t.summary) body.appendChild(el("p", "muted small", esc(t.summary)));
          t.stages.forEach((s, si) => {
            const d = this.stageDone(si, t), pct = Math.round((d / s.steps.length) * 100);
            const b = el("button", "mod", `<span class="num">${s.icon}</span><span>${si + 1}. ${esc(s.title)}</span><span class="pct">${d}/${s.steps.length}</span><div class="progress"><i style="width:${pct}%"></i></div>`);
            b.type = "button"; b.setAttribute("aria-current", String(t === this.track && si === this.stage));
            b.onclick = () => { sheet.close(); if (t !== this.track) { this.track = t; S.ui.labTrack = t.id; } this.open(si); };
            body.appendChild(b);
          });
        });
      });
    },
  };
  lab.stage = lab.track ? Math.min(((S.ui.labStage || {})[lab.track.id] ?? (lab.track === LAB[0] ? S.ui.stage : 0)) || 0, lab.stages.length - 1) : 0;

  // ================================================================= NEWS
  const news = {
    loaded: false,
    render() {
      toolbar.replaceChildren(el("span", "stat", "Live posts from dev.to and Hacker News"));
      if (this.loaded) return;
      const f = document.createElement("iframe"); f.src = "feed/index.html"; f.title = "DevOps news feed";
      $("#view-news").appendChild(f); this.loaded = true;
    },
  };

  // ================================================================= sheet, tabs, keys
  const sheet = $("#sheet");
  sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-close]")) sheet.close(); });
  function openSheet(title, fill) {
    $("#sheetTitle").textContent = title;
    const body = $("#sheetBody"); body.replaceChildren(); fill(body);
    sheet.showModal();
    body.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
  }

  const views = { learn, lab, quiz, scen, news };
  const rendered = {};
  const tabs = {
    current: null,
    show(name) {
      if (!Object.hasOwn(views, name)) name = "learn";
      this.current = name; S.ui.tab = name; save();
      document.querySelectorAll(".view").forEach((v) => (v.hidden = v.dataset.tab !== name));
      document.querySelectorAll(".tabbar button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false"));
      const v = views[name];
      if (!rendered[name] || v.dirty) { v.render(); rendered[name] = true; } else if (v.toolbar) v.toolbar(); else v.render();
      if (v.feed) { v.feed.focus({ preventScroll: true }); v.feed._current && diagrams.near(v.feed._current); }
    },
  };
  document.querySelectorAll(".tabbar button").forEach((b) => (b.onclick = () => tabs.show(b.dataset.tab)));

  watchCurrent(learn.feed, (c) => learn.onShow(c));
  watchCurrent(lab.feed);
  watchCurrent(scen.feed);
  watchCurrent(quiz.feed);
  quiz.feed._more = () => { const f = quiz.feed; if (f.scrollTop + f.clientHeight * 4 > f.scrollHeight) quiz.more(); };

  document.addEventListener("keydown", (e) => {
    if (sheet.open || e.metaKey || e.ctrlKey || e.altKey || e.target.matches("input, textarea, select")) return;
    const v = views[tabs.current], feed = v && v.feed;
    if (!feed) return;
    const cur = feed._current;
    const key = e.key.toLowerCase();
    if (["a", "b", "c", "d"].includes(key)) {
      const m = cur && (cur._mcq || cur.querySelector(".mcq"));
      const mm = m && (m._choose ? m : m.closest?.(".mcq"));
      if (mm && mm._choose) { mm._choose("abcd".indexOf(key)); return; }
    }
    switch (e.key) {
      case "j": case "ArrowDown": case " ": e.preventDefault(); step(feed, 1); break;
      case "k": case "ArrowUp": e.preventDefault(); step(feed, -1); break;
      case "m": tabs.current === "lab" ? lab.openSheet() : learn.openSheet(); break;
      case "1": tabs.show("learn"); break;
      case "2": tabs.show("lab"); break;
      case "3": tabs.show("quiz"); break;
      case "4": tabs.show("scen"); break;
      case "5": tabs.show("news"); break;
      default: return;
    }
  });

  // ================================================================= SYNC between devices (no server: progress travels in a link)
  // Progress is packed, deflate-compressed and base64url-encoded into "#sync=DS2.…".
  // Opening the link on another device MERGES it, so syncing works both ways and never loses anything.
  const b64u = {
    enc: (bytes) => { let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); },
    dec: (str) => Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
  };
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const canZip = typeof CompressionStream === "function" && typeof DecompressionStream === "function";
  // Compact form: progress is laid out against the content (cards, questions, steps) as strings of
  // flags, which deflate shrinks to a link short enough for a QR code. A content signature stops two
  // devices on different app versions from mismatching positions.
  const SIG = OD_hash([MODULES.map((m) => m.id + ":" + learn.flat(m).length), MCQ.map((q) => q.id), SCEN.map((x) => x.id), LAB.map((t) => t.stages.map((st) => st.steps.length))].join("|"));
  function OD_hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const labKeys = (t) => t.stages.flatMap((st, si) => st.steps.map((_, i) => lab.key(si, i, t)));
  function pack() {
    const qIdx = new Map(MCQ.map((q, i) => [q.id, i])), extra = {};
    const Q = MCQ.map((q) => { const r = S.quiz[q.id]; return r ? `${r.r || 0}.${r.w || 0}` : ""; }).join(",");
    for (const [k, r] of Object.entries(S.quiz)) if (!qIdx.has(k)) extra[k] = r;
    return {
      s: SIG,
      L: MODULES.map((m) => { const p = S.learn[m.id]; if (!p) return 0; const n = learn.flat(m).length; let b = ""; for (let i = 0; i < n; i++) b += p.seen[i] ? 1 : 0; return [p.last || 0, b]; }),
      Q, X: extra,
      C: SCEN.map((x) => S.scen[x.id] || "-").join(""),
      B: LAB.map((t) => labKeys(t).map((k) => (S.lab[k] ? 1 : 0)).join("")),
      P: S.project || {}, U: S.ui,
    };
  }
  function unpack(d) {
    if (d.s !== SIG) return { stale: true };
    const learnOut = {}, quizOut = { ...(d.X || {}) }, scenOut = {}, labOut = {};
    MODULES.forEach((m, i) => { const e = (d.L || [])[i]; if (!Array.isArray(e)) return; const seen = {}; [...String(e[1])].forEach((c, j) => { if (c === "1") seen[j] = 1; }); learnOut[m.id] = { seen, last: +e[0] || 0 }; });
    String(d.Q || "").split(",").forEach((v, i) => { if (v && MCQ[i]) { const [r, w] = v.split("."); quizOut[MCQ[i].id] = { r: +r || 0, w: +w || 0 }; } });
    [...String(d.C || "")].forEach((c, i) => { if ((c === "r" || c === "w") && SCEN[i]) scenOut[SCEN[i].id] = c; });
    LAB.forEach((t, ti) => { const bits = String((d.B || [])[ti] || ""); labKeys(t).forEach((k, j) => { if (bits[j] === "1") labOut[k] = 1; }); });
    return { learn: learnOut, quiz: quizOut, scen: scenOut, lab: labOut, project: d.P, ui: d.U };
  }
  async function exportCode() {
    const json = new TextEncoder().encode(JSON.stringify(pack()));
    return canZip ? "DS2." + b64u.enc(await pipe(json, new CompressionStream("deflate-raw"))) : "DS2r." + b64u.enc(json);
  }
  async function importCode(raw) {
    const m = String(raw).trim().match(/DS2(r?)\.([A-Za-z0-9_-]+)/); if (!m) return null;
    let d;
    try {
      let bytes = b64u.dec(m[2]);
      if (!m[1]) { if (!canZip) return null; bytes = await pipe(bytes, new DecompressionStream("deflate-raw")); }
      d = JSON.parse(new TextDecoder().decode(bytes));
    } catch { return null; }
    if (!d || typeof d !== "object") return null;
    d = unpack(d);
    if (d.stale) return { stale: true };
    if (!d || typeof d !== "object") return null;
    const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
    const before = count();
    // Learn: union of cards seen; furthest position wins
    for (const [id, p] of Object.entries(obj(d.learn))) {
      const mine = (S.learn[id] ||= { seen: {}, last: 0 });
      Object.assign(mine.seen, obj(p.seen)); mine.last = Math.max(mine.last || 0, +p.last || 0);
    }
    // Quiz: keep the higher right/wrong tallies (max, not sum, so re-syncing doesn't double count)
    for (const [id, r] of Object.entries(obj(d.quiz))) {
      if (!safeKey(id) || !r || typeof r !== "object") continue;
      const mine = Object.hasOwn(S.quiz, id) ? S.quiz[id] : (S.quiz[id] = { r: 0, w: 0 });
      mine.r = Math.max(mine.r || 0, Math.min(+r.r || 0, 1e6)); mine.w = Math.max(mine.w || 0, Math.min(+r.w || 0, 1e6));
    }
    // Scenarios: answered anywhere counts; a right answer beats a wrong one
    for (const [id, v] of Object.entries(obj(d.scen))) if (v === "r" || v === "w") S.scen[id] = S.scen[id] === "r" ? "r" : v;
    // Lab: union of ticked steps
    for (const [k, v] of Object.entries(obj(d.lab))) if (v) S.lab[k] = 1;
    // My project: fill in fields that are empty here (never overwrite what you typed on this device)
    S.project ||= {};
    const fields = new Set(PROJECT_FIELDS.map(([k]) => k));
    for (const [k, v] of Object.entries(obj(d.project))) if (fields.has(k) && !S.project[k] && typeof v === "string") S.project[k] = v.replace(/[<>"'`]/g, "").slice(0, 120);
    // Pick up where the other device left off (tab, module, lab track and stage, filters)
    const ui = obj(d.ui), word = (v) => typeof v === "string" && /^[\w-]{1,60}$/.test(v);
    if (word(ui.tab) && Object.hasOwn(views, ui.tab)) S.ui.tab = ui.tab;
    if (MODULES.some((m) => m.id === ui.module)) S.ui.module = ui.module;
    if (LAB.some((t) => t.id === ui.labTrack)) S.ui.labTrack = ui.labTrack;
    for (const k of ["quiz", "scen"]) if (word(ui[k])) S.ui[k] = ui[k];
    if (Number.isInteger(ui.stage) && ui.stage >= 0 && ui.stage < 100) S.ui.stage = ui.stage;
    flush();
    const after = count();
    return { cards: after.cards - before.cards, quiz: after.quiz - before.quiz, scen: after.scen - before.scen, lab: after.lab - before.lab };
  }
  const safeKey = (k) => typeof k === "string" && k.length <= 200 && !["__proto__", "constructor", "prototype"].includes(k);
  function count() {
    return { cards: Object.values(S.learn).reduce((a, p) => a + Object.keys(p.seen || {}).length, 0), quiz: Object.keys(S.quiz).length, scen: Object.keys(S.scen).length, lab: Object.keys(S.lab).length };
  }
  function summary(c) {
    const parts = [[c.cards, "cards"], [c.lab, "lab steps"], [c.quiz, "quiz questions"], [c.scen, "scenarios"]].filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`);
    return parts.length ? `Synced: added ${parts.join(", ")} from your other device.` : "Synced. You were already up to date.";
  }
  function afterImport(res) {
    // rebuild every view from the merged progress
    learn.module = MODULES.find((m) => m.id === S.ui.module) || learn.module;
    lab.track = LAB.find((t) => t.id === S.ui.labTrack) || lab.track;
    Object.keys(rendered).forEach((k) => delete rendered[k]);
    if (sheet.open) sheet.close();
    tabs.show(Object.hasOwn(views, S.ui.tab) ? S.ui.tab : "learn");
    if (res && res.stale) toast("Your devices are on different versions of the app. Refresh both (pull down, or Ctrl+Shift+R), then sync again.", true);
    else toast(res ? summary(res) : "That doesn't look like a valid sync link. Try copying it again.", !res);
  }
  function toast(msg, bad) {
    const t = el("div", "toast" + (bad ? " bad" : ""), esc(msg)); (sheet.open ? sheet : document.body).appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }
  async function openSyncSheet() {
    const code = await exportCode(), web = /^https?:$/.test(location.protocol);
    const link = `${location.origin}${location.pathname}#sync=${code}`, c = count();
    openSheet("☁️ Continue on another device", (body) => {
      body.appendChild(el("p", "muted small", `Your progress (${c.cards} cards, ${c.lab} lab steps, ${c.quiz} quiz questions, ${c.scen} scenarios, plus your ⚙️ My project settings) is saved in this browser. To carry it over, open this link on your other device. Progress <b>merges</b>, so you can sync in either direction as often as you like. It's free and private: no account, and nothing is stored on a server.`));
      if (web && window.qrcode) {
        try { const q = window.qrcode(0, "L"); q.addData(link); q.make(); body.appendChild(el("div", "sync-qr", q.createSvgTag({ cellSize: 3, margin: 2, scalable: true }) + '<p class="muted small">Scan with your phone\'s camera.</p>')); }
        catch { body.appendChild(el("p", "muted small", "There's too much progress to fit in a QR code, so copy the link instead.")); }
      }
      body.appendChild(el("h3", "sync-h", "1 · Send yourself this link"));
      const row = el("div", "sync-row"), out = document.createElement("input");
      out.readOnly = true; out.value = web ? link : code; out.setAttribute("aria-label", "Sync link");
      const copy = el("button", "btn primary small", "Copy"); copy.type = "button";
      copy.onclick = async () => { try { await navigator.clipboard.writeText(out.value); } catch { out.select(); document.execCommand("copy"); } copy.textContent = "Copied ✓"; };
      row.append(out, copy); body.appendChild(row);
      body.appendChild(el("p", "muted small", web ? "Paste it into a note, email or message to yourself, then open it on the other device." : "You're running from a local file, so this is a code. Paste it into the box below on the other device."));
      body.appendChild(el("h3", "sync-h", "2 · Or paste a link/code from another device"));
      const row2 = el("div", "sync-row"), inp = document.createElement("input");
      inp.placeholder = "https://…#sync=DS2.…  or  DS2.…"; inp.setAttribute("aria-label", "Paste a sync link or code");
      const load = el("button", "btn small", "Load"); load.type = "button";
      load.onclick = async () => { const r = await importCode(inp.value); if (!r) { toast("That doesn't look like a valid sync link or code.", true); return; } afterImport(r); };
      row2.append(inp, load); body.appendChild(row2);
    });
  }
  const syncBtn = el("button", "icon-btn sync-btn", "☁️"); syncBtn.type = "button"; syncBtn.title = "Sync with another device"; syncBtn.setAttribute("aria-label", "Sync with another device");
  syncBtn.onclick = openSyncSheet; document.querySelector(".topbar").appendChild(syncBtn);
  async function syncFromHash() {
    if (!/^#sync=/.test(location.hash)) return false;
    const r = await importCode(location.hash);
    try { history.replaceState(null, "", location.pathname + location.search); } catch {}
    afterImport(r); return true;
  }
  window.addEventListener("hashchange", syncFromHash);
  window.DS_SYNC = { exportCode, importCode, state: () => S };

  syncFromHash().then((done) => { if (!done) tabs.show(Object.hasOwn(views, S.ui.tab) ? S.ui.tab : "learn"); });
  if ("serviceWorker" in navigator && /^https:|^http:\/\/localhost/.test(location.href)) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
