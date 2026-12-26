/* Local reading state is scoped to this MkDocs base path. No account or sync. */
(() => {
  "use strict";
  const base = new URL("../../", document.currentScript.src);
  const key = "reader-v1:" + base.pathname + ":";
  const $ = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => [...root.querySelectorAll(s)];
  const html = document.documentElement;
  const element = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  function button(label, fn) {
    const node = element("button", label);
    node.type = "button";
    node.addEventListener("click", fn);
    return node;
  }
  function link(title, href) {
    const a = element("a", title);
    const url = new URL(href, base);
    if (url.origin === location.origin && url.pathname.startsWith(base.pathname)) a.href = url;
    return a;
  }
  function read(name, fallback, session = false) {
    try {
      const value = JSON.parse((session ? sessionStorage : localStorage).getItem(key + name));
      if (value && typeof value === "object" && Array.isArray(value) === Array.isArray(fallback)) return value;
    } catch {}
    return fallback;
  }
  function save(name, value, session = false) {
    try {
      (session ? sessionStorage : localStorage).setItem(key + name, JSON.stringify(value));
      return true;
    } catch { return false; }
  }
  let prefs = read("settings", {});
  function layout() {
    for (const opt of ["no-left", "no-right", "narrow"]) html.classList.toggle("reader-" + opt, !!prefs[opt]);
    for (const side of ["left","right"]) {
      const prop = "--reader-" + side;
      if (prefs[side]) html.style.setProperty(prop, Math.max(190, Math.min(410, +prefs[side])) + "px");
      else html.style.removeProperty(prop);
    }
    html.classList.toggle("reading-focused", !!prefs.focus);
    $(".reading-focus")?.setAttribute("aria-pressed", String(!!prefs.focus));
  }
  layout();
  let manifest;
  async function pages() {
    if (!manifest) manifest = fetch(new URL("assets/reader-nav.json", base))
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(rows => rows.map(r => ({ ...r, label: [...r.path, r.title].join(" / "), href: new URL(r.url, base).pathname })))
      .catch(() => { manifest = null; throw Error("無法載入目錄"); });
    return manifest;
  }
  const modal = element("dialog", null, "reader-dialog");
  modal.setAttribute("aria-labelledby", "reader-caption");
  document.body.append(modal);
  let cancel;
  function panel(title, wide = false) {
    cancel?.abort();
    cancel = new AbortController();
    modal.classList.toggle("is-wide", wide);
    const head = element("div", null, "reader-head");
    const caption = element("h2", title);
    caption.id = "reader-caption";
    const close = button("×", () => modal.close());
    close.setAttribute("aria-label", "關閉");
    head.append(caption, close);
    const body = element("div", null, "reader-body");
    modal.replaceChildren(head, body);
    if (!modal.open) modal.showModal();
    return body;
  }
  modal.addEventListener("close", () => {
    if (modal.open) return;
    cancel?.abort();
    modal.replaceChildren();
  });
  // MathJax's same-page navigation stops propagation at document capture.
  window.addEventListener("click", e => {
    if (e.target.closest(".reader-dialog a[href]")) modal.close();
    const a = e.target.closest("a.headerlink");
    if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) copy(a.href,a);
  }, true);
  modal.addEventListener("click", e => {
    if (e.target === modal) {
      const r = modal.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close();
    }
  });
  const toast = element("div", "", "reader-toast");
  toast.setAttribute("role", "status");
  document.body.append(toast);
  let hide;
  function message(text) {
    clearTimeout(hide);
    toast.textContent = text;
    hide = setTimeout(() => toast.textContent = "", 2200);
  }
  async function copy(text, target) {
    try {
      await navigator.clipboard.writeText(text);
      if (!modal.open) message("已複製");
      else target.textContent = "已複製";
    } catch {
      const box = panel("選取後複製");
      const area = element("textarea");
      area.readOnly = true;
      area.value = text;
      box.append(area);
      area.select();
    }
  }
  let article, record, timer, last, headings = [];
  const tables = new ResizeObserver(entries => {
    for (const {target:table} of entries) {
      const wrap = table.closest(".md-typeset__scrollwrap");
      if (wrap) wrap.classList.toggle("reader-overflow",wrap.scrollWidth > wrap.clientWidth + 1);
    }
  });
  const textOf = node => node?.textContent.trim().replace(/\s+/g, " ") || "";
  function position(target) {
    if (!record) return null;
    if (!target) {
      const line = ($(".md-header")?.offsetHeight || 48) + 60;
      for (const h of headings) {
        if (!h.getClientRects().length) continue;
        if (h.getBoundingClientRect().top > line) break;
        target = h;
      }
    }
    const label = textOf(target?.querySelector(":scope > .admonition-title,:scope > summary") || target);
    return { path: record.href, href: record.href + (target?.id ? "#" + encodeURIComponent(target.id) : ""),
      title: record.label, section: label.slice(0, 110) };
  }
  function progress() {
    if (prefs.private || !record || !article?.isConnected || location.pathname !== record.href) return;
    const item = position();
    if (!item || last === item.href) return;
    if (!item.section && read("recent", []).some(r => r.path === item.path)) return;
    last = item.href;
    save("recent", [item, ...read("recent", []).filter(r => r.path !== item.path)].slice(0, 5));
  }
  function schedule() {
    clearTimeout(timer);
    if (record && !prefs.private) timer = setTimeout(progress, 420);
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("pagehide", progress);
  function bookmark(target) {
    const item = position(target);
    if (!item) return;
    const saved = read("stars", []);
    const found = saved.some(r => r.href === item.href);
    if (!save("stars", found ? saved.filter(r => r.href !== item.href) : [item, ...saved])) {
      message("無法儲存，請檢查瀏覽器設定"); return;
    }
    message(found ? "已移除收藏" : "已收藏此章節");
  }
  function savedList(parent, name, title, limit) {
    const items = read(name, []);
    if (!items.length || (name === "recent" && prefs.private)) return;
    const section = element("section", null, "reader-list");
    const h = element("h2", title);
    section.append(h);
    for (const item of items.slice(0, limit)) {
      const row = element("div", null, "reader-row");
      const a = link(item.title, item.href);
      if (item.section) a.append(element("small", item.section));
      row.append(a);
      if (!limit) row.append(button("移除", () => {
        save(name, read(name, []).filter(r => r.href !== item.href));
        row.remove();
        personal();
      }));
      section.append(row);
    }
    if (limit && items.length > limit) section.append(button("查看全部", historyPanel));
    parent.append(section);
  }
  function personal() {
    const home = $("[data-reading-list]");
    if (!home) return;
    home.replaceChildren();
    savedList(home, "recent", "繼續閱讀", 3);
    savedList(home, "stars", "章節收藏", 3);
  }
  function historyPanel() {
    const box = panel("我的筆記");
    savedList(box, "stars", "章節收藏");
    savedList(box, "recent", "繼續閱讀");
    if (!box.childElementCount) box.append(element("p", "尚無收藏或閱讀紀錄。"));
    if (read("recent", []).length) box.append(button("清除閱讀紀錄", () => {
      save("recent", []); personal(); historyPanel();
    }));
  }
  async function switcher() {
    const box = panel("切換筆記");
    const input = element("input");
    input.type = "search";
    input.placeholder = "輸入分類、課程或筆記名稱";
    input.setAttribute("aria-label", "搜尋筆記名稱");
    const list = element("div", "正在載入目錄…", "reader-results");
    box.append(input, list);
    input.focus();
    let rows;
    try { rows = await pages(); } catch (e) { list.textContent = e.message; return; }
    if (!box.isConnected) return;
    const norm = s => s.normalize("NFKC").toLowerCase();
    function filter() {
      const words = norm(input.value.trim()).split(/\s+/);
      const hits = rows.filter(r => words.every(w => norm(r.label).includes(w)));
      list.replaceChildren(...hits.map(r => link(r.label, r.href)));
      if (!hits.length) list.textContent = "沒有符合的筆記";
      list.scrollTop = 0;
    }
    input.addEventListener("input", filter);
    box.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === "Enter" && e.target === input) $("a", list)?.click();
      if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "ArrowUp") (e.target.previousElementSibling || input).focus();
        else (e.target === input ? $("a", list) : e.target.nextElementSibling)?.focus();
      }
    };
    filter();
  }
  function tools() {
    const box = panel("閱讀工具");
    const group = element("div", null, "reader-actions");
    group.append(button("切換筆記　Ctrl K", switcher), button("收藏與紀錄", historyPanel), button("複習筆記", review));
    if (record) {
      const star = read("stars", []).some(r => r.href === position().href);
      group.append(button(star ? "移除此節收藏" : "收藏目前章節", () => { modal.close(); bookmark(); }));
      const recent = !prefs.private && read("recent", []).find(r => r.path === record.href);
      if (recent?.section && recent.href !== position().href) {
        group.append(link("繼續閱讀 · " + recent.section, recent.href));
      }
    }
    if (article && $("table,pre:not(.mermaid),div.arithmatex",article)) group.append(button("放大內容",blocksPanel));
    box.append(group);
    if (article && matchMedia("(max-width: 76.249em)").matches) {
      const nav = element("div", null, "reader-actions");
      for (const [name, selector] of [["頂部","[data-peicd-scroll-top]"],["上一節","[data-peicd-section-direction=up]"],
          ["下一節","[data-peicd-section-direction=down]"],["底部","[data-peicd-scroll-bottom]"]]) {
        const origin = $(selector);
        if (origin && !origin.disabled && !origin.closest("[data-peicd-section-jump][hidden]"))
          nav.append(button(name, () => { modal.close(); origin.click(); }));
      }
      box.append(nav);
    }
    box.append(element("h3","閱讀偏好"));
    const change = () => {
      layout();
      if (!save("settings",prefs)) box.querySelector("small").textContent = "設定僅在本次瀏覽有效";
    };
    function option(label, prop) {
      const line = element("label",label);
      const input = element("input");
      input.type = "checkbox"; input.checked = !!prefs[prop];
      input.onchange = () => { prefs[prop] = input.checked; change(); personal(); };
      line.append(input); box.append(line);
    }
    option("舒適行寬（正文約 40 個中文字）","narrow");
    option("暫停記錄與顯示閱讀進度","private");
    if (matchMedia("(min-width: 76.25em)").matches) {
      for (const [side, title, min, max] of [["left","左側導覽",190,320],["right","右側目錄",220,410]]) {
        option("收合" + title, "no-" + side);
        const line = element("label",title + "寬度");
        const slider = element("input");
        slider.type = "range"; slider.min = min; slider.max = max;
        slider.value = prefs[side] || (side === "left" ? 242 : 300);
        slider.oninput = () => { prefs[side] = +slider.value; change(); };
        line.append(slider); box.append(line);
      }
      box.append(button("還原預設版面", () => { prefs = {private:prefs.private}; change(); tools(); }));
    }
    box.append(element("small","進度、收藏與偏好只儲存在這個瀏覽器。"));
  }

  // Review reads only the selected navigation branch. Detached templates keep fetched
  // markup inert. Copy text and links into the panel, never insert another page's HTML.
  async function review() {
    const box = panel("複習筆記", true);
    const controls = element("div", null, "reader-actions");
    const scope = element("select"), kind = element("select");
    scope.setAttribute("aria-label", "複習範圍");
    kind.setAttribute("aria-label", "複習類型");
    for (const [id, label] of Object.entries({danger:"重點", formula:"公式", example:"範例", question:"問題", warning:"注意事項", tip:"技巧", note:"補充", stars:"收藏章節"}))
      kind.add(new Option(label, id));
    const results = element("div", "載入目錄中…", "reader-results");
    const info = element("small");
    const run = button("開始複習", start);
    run.disabled = true;
    controls.append(scope, kind, run);
    box.append(controls, info, results);
    let rows;
    try { rows = (await pages()).filter(r => r.review); }
    catch (e) { results.textContent = e.message; return; }
    if (!box.isConnected) return;
    if (record) scope.add(new Option("本篇", "@"));
    const groups = new Set();
    for (const r of rows) r.path.forEach((_, i) => groups.add(r.path.slice(0,i+1).join(" / ")));
    for (const name of groups) scope.add(new Option(name, name));
    scope.add(new Option("全部筆記", "*"));
    run.disabled = false;
    const selected = () => rows.map(r => ({...r})).filter(r => scope.value === "*" || (scope.value === "@" ? r.href === record?.href :
      r.path.some((_, i) => r.path.slice(0, i+1).join(" / ") === scope.value)));
    function reset() {
      cancel.abort();
      cancel = new AbortController();
      run.disabled = false;
      results.replaceChildren();
      info.textContent = "範圍內有 " + selected().length + " 篇筆記，點選項目回到原文。";
    }
    scope.onchange = kind.onchange = reset;
    reset();
    async function start() {
      reset();
      const signal = cancel.signal;
      const type = kind.value, pending = selected();
      const stars = read("stars", []);
      let total = 0, failed = 0, done = 0;
      run.disabled = true;
      const more = button("繼續載入", batch);
      async function batch() {
        more.remove();
        run.disabled = true;
        const until = total + 18;
        let scans = 0;
        while (pending.length && total < until && scans++ < 6 && !signal.aborted) {
          const row = pending[0];
          info.textContent = "正在整理 " + row.label;
          if (!row.items) {
            try {
              if (type === "stars") {
                row.items = stars.filter(s => s.path === row.href).map(s => ({ title:s.section, href:s.href }));
              } else {
                const response = await fetch(row.href, {signal, mode:"same-origin"});
                if (!response.ok) throw Error();
                const tpl = element("template");
                tpl.innerHTML = await response.text();
                if (signal.aborted) return;
                const root = $("article.md-content__inner", tpl.content);
                let heading = "";
                row.items = [];
                if (root) for (const n of all("h2,h3,h4,h5,h6,[data-review]", root)) {
                  if (/^H[2-6]$/.test(n.tagName)) { heading = textOf(n); continue; }
                  if (n.dataset.review !== type || !n.id) continue;
                  const caption = textOf($(":scope > .admonition-title,:scope > summary",n));
                  const title = caption || (type === "formula" && textOf(n.previousElementSibling).slice(0,90)) || heading;
                  row.items.push({title, text:textOf(n).slice(caption.length).trim(),
                    href:row.href + "#" + encodeURIComponent(n.id)});
                }
              }
            } catch {
              if (signal.aborted) return;
              failed++; row.items = [];
            }
          }
          const math = [];
          for (const item of row.items.splice(0, until - total)) {
            total++;
            const entry = element("section",null,"review-item");
            entry.append(element("small", row.label),link(item.title || row.title,item.href));
            if (item.text && type === "formula") {
              const tex = element("div", item.text, "review-math");
              entry.append(tex, button("複製 LaTeX", e => copy(item.text,e.currentTarget)));
              math.push(tex);
            } else if (item.text) {
              const p = element("p",item.text);
              entry.append(p);
              if (item.text.length > 170) entry.append(button("展開全文", e => {
                e.currentTarget.textContent = p.classList.toggle("expanded") ? "收合" : "展開全文";
              }));
              else p.classList.add("expanded");
            }
            results.append(entry);
          }
          if (math.length) window.dispatchEvent(new CustomEvent("peicd:review-math",{detail:math}));
          if (!row.items.length) { pending.shift(); done++; }
        }
        if (signal.aborted) return;
        info.textContent = "已讀 " + done + " 篇 · " + total + " 項" + (failed ? " · " + failed + " 篇載入失敗" : "");
        if (pending.length) results.append(more);
        else if (!total) results.textContent = "這個範圍沒有符合的內容。";
        run.disabled = false;
      }
      await batch();
    }
  }

  function tableSource(table) {
    const lines = [...table.rows].map(row => "| " + [...row.cells].map(c => {
      const cell = c.cloneNode(true);
      for (const m of all("[data-peicd-tex]",cell)) m.textContent = m.dataset.peicdTex;
      return textOf(cell).replaceAll("|","\\|");
    }).join(" | ") + " |");
    if (lines.length) lines.splice(1,0,"|" + " --- |".repeat(table.rows[0].cells.length));
    return lines.join("\n");
  }
  function inspect(node) {
    const table = node.tagName === "TABLE", math = node.matches(".arithmatex");
    const box = panel(table ? "表格" : math ? "公式" : "程式碼",true);
    modal.classList.add("reader-full");
    modal.addEventListener("close", () => modal.classList.remove("reader-full"), { once:true });
    const controls = element("div",null,"reader-actions");
    const view = element("div",null,"reader-inspect md-typeset");
    const source = table ? tableSource(node) : node.dataset.peicdTex || ($("code",node)||node).textContent;
    const clone = node.cloneNode(true);
    for (const n of [clone,...all("[id]",clone)]) n.removeAttribute("id");
    for (const n of all("button,script,iframe,.md-code__nav",clone)) n.remove();
    view.append(clone);
    const zoom = element("input");
    zoom.type = "range"; zoom.min = 70; zoom.max = 240; zoom.value = math ? 150 : 100;
    zoom.setAttribute("aria-label","縮放");
    zoom.oninput = () => view.style.zoom = +zoom.value / 100;
    zoom.oninput();
    controls.append(button(table ? "複製 Markdown" : math ? "複製 LaTeX" : "複製程式碼",e => copy(source,e.currentTarget)),zoom);
    if (!math && !table) controls.append(button("切換換行", () => view.classList.toggle("wrapped")));
    box.append(controls,view);
  }
  // One delegated tool, outside the note DOM so source tracing, selections and copy
  // buttons always see the original table, code or formula.
  let target, dismiss, placement;
  const enlarge = button("放大", () => { if (target?.isConnected) inspect(target); });
  enlarge.className = "reader-enlarge";
  enlarge.hidden = true;
  document.body.append(enlarge);
  function place() {
    placement = 0;
    if (!target?.isConnected || modal.open) { enlarge.hidden = true; return; }
    const r = target.getBoundingClientRect();
    enlarge.style.left = Math.max(4, Math.min(innerWidth - 70, r.right - 65)) + "px";
    enlarge.style.top = Math.max(52,Math.min(innerHeight - 48, r.top - 36)) + "px";
    enlarge.hidden = r.bottom < 56 || r.top > innerHeight;
  }
  function offer(e) {
    clearTimeout(dismiss);
    if (!article || modal.open || enlarge.contains(e.target)) return;
    const n = e.target.closest?.("table,pre.arithmatex,div.arithmatex,.highlight pre,pre code");
    const block = n?.closest("table,pre,.arithmatex");
    if (!block || !article.contains(block) || e.target.closest("button,a,summary")) {
      dismiss = setTimeout(() => { enlarge.hidden = true; target = null; }, 380);
      return;
    }
    target = block;
    place();
  }
  document.addEventListener("pointerover", e => { if (e.pointerType === "mouse") offer(e); });
  document.addEventListener("click", e => { if (e.pointerType === "touch") offer(e); });
  window.addEventListener("scroll", () => {
    if (target && !placement) placement = requestAnimationFrame(place);
  }, true);
  function blocksPanel() {
    const box = panel("放大內容");
    const blocks = all("table,pre:not(.mermaid),div.arithmatex",article).filter(n => !n.closest(".reader-source"));
    blocks.forEach((n,i) => box.append(button((i+1) + " · " +
      (n.matches("table") ? "表格" : n.matches(".arithmatex") ? "公式" : "程式碼") + "　" +
      (n.dataset.peicdTex || textOf(n)).slice(0,40), () => inspect(n))));
  }
  document.addEventListener("keydown",e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k" && !e.isComposing) {
      e.preventDefault(); switcher();
    }
  },true);
  function rememberHome() {
    const home = $(".library-catalog");
    if (!home) return;
    save("home", { open: all("details[open]",home).map(n=>n.dataset.branch), y:scrollY,
      offset:home.getBoundingClientRect().top },true);
  }
  document.addEventListener("click", e => {
    if (e.target.closest("a[href]")) { rememberHome(); progress(); }
    if (e.target.closest(".reader-launch")) tools();
    if (e.target.closest(".reading-focus")) {
      prefs.focus = html.classList.contains("reading-focused");
      save("settings",prefs);
    }
    const action = e.target.closest("[data-reader]")?.dataset.reader;
    if (action === "switch") switcher();
    if (action === "review") review();
  });
  window.addEventListener("pagehide", rememberHome);
  let homeRestore = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
  window.addEventListener("popstate", () => {
    homeRestore = location.pathname === base.pathname || location.pathname === base.pathname + "index.html";
    modal.close();
  }, true);
  async function mount() {
    const root = $(".md-content__inner");
    if (!root || root === article) return;
    if (modal.open) modal.close();
    clearTimeout(timer);
    target = record = last = null;
    headings = [];
    enlarge.hidden = true;
    article = root;
    tables.disconnect();
    // Material can insert scroll wrappers after the initial document event.
    for (const table of all("table",root)) {
      tables.observe(table);
      const wrap = table.closest(".md-typeset__scrollwrap");
      if (wrap) tables.observe(wrap);
    }
    layout();
    if ($(".note-library",root)) {
      personal();
      const state = read("home",{},true);
      for (const n of all("[data-branch]",root)) n.open = !!state.open?.includes(n.dataset.branch);
      if (homeRestore && !location.hash && Number.isFinite(state.y)) {
        requestAnimationFrame(() => {
          if (!root.isConnected) return;
          const catalog = $(".library-catalog",root);
          const top = state.y && Number.isFinite(state.offset) && catalog
            ? scrollY + catalog.getBoundingClientRect().top - state.offset : state.y;
          scrollTo({top,behavior:"instant"});
        });
      }
      homeRestore = false;
      return;
    }
    if (!$(".peicd-folder-pathbar",root)) return;
    let rows;
    try { rows = await pages(); } catch { return; }
    if (!root.isConnected || root !== article) return;
    record = rows.find(r=>r.href === location.pathname && r.review);
    if (!record || $(".custom-password-input,#mkdocs-encrypted-content",root)) {record=null;return;}
    headings = all("h2[id],h3[id],h4[id],h5[id],h6[id]",root);
    if (!headings.length) headings = all("[data-review]:not([data-review=formula])",root);
    const back = rows.filter(r=>record.refs.includes(r.url));
    root.parentElement.querySelector(".reader-backlinks")?.remove();
    if (back.length) {
      const section = element("section",null,"reader-list reader-backlinks");
      section.append(element("h2","連到這篇的筆記"));
      for (const r of back) section.append(link(r.label,r.href));
      root.after(section);
    }
    schedule();
  }
  window.document$?.subscribe(mount);
  mount();
})();
