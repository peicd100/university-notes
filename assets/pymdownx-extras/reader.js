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
  function exportData() {
    const data = {version:1, settings:prefs, pins:read("pins",[]), stars:read("stars",[])};
    const blob = new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
    const a = element("a");
    a.href = URL.createObjectURL(blob);
    a.download = "reading-" + new Date().toISOString().slice(0,10) + ".json";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href), 30000);
  }
  function parseBackup(data, rows) {
    if (data?.version !== 1 || !Array.isArray(data.stars) || !Array.isArray(data.pins)
        || !data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) throw Error();
    const settings = {};
    for (const prop of ["no-left","no-right","focus","private","narrow","complete"]) {
      if (typeof data.settings[prop] === "boolean") settings[prop] = data.settings[prop];
    }
    for (const side of ["left","right"]) {
      const n = data.settings[side];
      if (Number.isInteger(n) && n >= 190 && n <= 410) settings[side] = n;
    }
    const branches = new Set(rows.flatMap(r=>r.path.map((_,i)=>r.path.slice(0,i+1).join(" / "))));
    const pins = data.pins.filter(s => branches.has(s));
    const stars = [];
    for (const item of data.stars) {
      if (typeof item?.href !== "string" || typeof item.section !== "string") throw Error();
      const url = new URL(item.href, base);
      if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.search) throw Error();
      const row = rows.find(r=>r.review && r.href===url.pathname);
      if (row) stars.push({path:row.href, href:row.href + url.hash, title:row.label, section:item.section.slice(0,120)});
    }
    return {settings, pins, stars, skipped:data.stars.length + data.pins.length - stars.length - pins.length};
  }
  function importData() {
    const box = panel("匯入備份");
    const file = element("input"), status = element("p","選取此網站匯出的 JSON 檔案，資料只在本機讀取。");
    file.type = "file";
    file.accept = ".json";
    file.setAttribute("aria-label","選擇備份檔");
    status.setAttribute("role","status");
    const apply = button("套用偏好並合併收藏", () => {
      if (!backup) return;
      const pins = [...new Set([...read("pins",[]),...backup.pins])];
      const stars = [...new Map([...backup.stars,...read("stars",[])].map(item=>[item.href,item])).values()];
      if (!save("stars",stars) || !save("pins",pins) || !save("settings",backup.settings)) {
        status.textContent = "未能完整儲存，請檢查可用空間後重試。";
        return;
      }
      prefs = backup.settings;
      layout(); personal(); setSources(); modal.close(); message("已合併備份");
    });
    let backup;
    apply.disabled = true;
    file.onchange = async () => {
      backup = null; apply.disabled = true;
      const chosen = file.files[0];
      if (!chosen) return;
      if (chosen.size > 5*1024*1024) { status.textContent = "請選擇 5 MB 以內的備份。"; return; }
      try {
        const data = JSON.parse(await chosen.text());
        const rows = await pages();
        if (chosen !== file.files[0]) return;
        backup = parseBackup(data,rows);
        status.textContent = "釘選 " + backup.pins.length + " 項，收藏 " + backup.stars.length +
          " 項，略過 " + backup.skipped + " 項。將套用備份中的偏好，保留現有釘選與收藏。";
        apply.disabled = false;
      } catch (e) { status.textContent = e.message==="無法載入目錄" ? "目錄載入失敗，請重新選取檔案。" : "備份格式或連結不正確，未匯入。"; }
    };
    box.append(file,status,apply);
  }
  function setSources() {
    if (!article) return;
    const hit = $("mark.peicd-search-hit",article);
    for (const n of all("details.reader-source",article)) {
      n.open = !!prefs.complete || n.contains(hit);
    }
  }
  function layout() {
    html.classList.toggle("reader-complete", !!prefs.complete);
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
    // A cached pre-count manifest would make every review category look empty.
    if (!manifest) manifest = fetch(new URL("assets/reader-nav.json?v=2", base))
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(rows => rows.map(r => ({ ...r, label: [...r.path, r.title].join(" / "), href: new URL(r.url, base).pathname })))
      .catch(() => { manifest = null; throw Error("無法載入目錄"); });
    return manifest;
  }
  function retryDirectory(container, retry) {
    const warning = element("p","無法載入目錄，請檢查網路連線後重試。");
    warning.setAttribute("role","alert");
    container.replaceChildren(warning,button("重試", retry));
  }
  const modal = element("dialog", null, "reader-dialog");
  modal.setAttribute("aria-labelledby", "reader-caption");
  document.body.append(modal);
  let cancel;
  function panel(title, wide = false) {
    cancel?.abort();
    cancel = new AbortController();
    modal.classList.remove("reader-full");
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
  function measureOverflow(node) {
    const math = node.matches("[data-review=formula],.review-math");
    const wrap = math ? node : node.closest(".md-typeset__scrollwrap");
    if (!wrap) return;
    const wide = wrap.scrollWidth > wrap.clientWidth + 1;
    const end = wrap.scrollLeft + wrap.clientWidth >= wrap.scrollWidth - 2;
    return {math,wrap,wide,end};
  }
  function showOverflow({math,wrap,wide,end}) {
    if (math) {
      let hint = wrap.previousElementSibling;
      if (!hint?.matches(".reader-math-hint")) {
        if (!wide) return;
        hint = element("small","公式可左右滑動 ↔","reader-math-hint");
        wrap.before(hint);
      }
      hint.hidden = !wide || end;
    } else {
      wrap.classList.toggle("reader-overflow", wide);
      wrap.classList.toggle("at-end", end);
    }
  }
  // Never alternate a layout read and a DOM write per formula on long notes.
  function overflow(nodes) {
    nodes.map(measureOverflow).filter(Boolean).forEach(showOverflow);
  }
  // Adding a scroll hint changes its parent's size. Let the observer finish
  // delivering this layout before measuring and updating the affected blocks.
  const resized = new Set();
  let resizeFrame = 0;
  const tables = new ResizeObserver(entries => {
    for (const {target} of entries) resized.add(target);
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      const nodes = [...resized].filter(node => node.isConnected);
      resized.clear();
      overflow(nodes);
    });
  });
  const nearby = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) tables.observe(e.target);
      else tables.unobserve(e.target);
    }
  }, {rootMargin:"400px"});
  document.addEventListener("scroll", e => {
    if (e.target.matches?.(".md-typeset__scrollwrap,.reader-wide-math,.review-math")) overflow([e.target]);
  }, true);
  window.addEventListener("peicd:math-rendered", e => {
    overflow(Array.from(e.detail?.nodes || []).filter(n=>n.matches(".reader-wide-math")));
  });
  window.addEventListener("peicd:preview-rendered", e => {
    if (e.detail.isConnected) overflow([e.detail]);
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
    if (target?.dataset.review === "formula") {
      item.section = "公式 · " + (target.dataset.peicdTex || textOf(target)).slice(0,100);
    }
    return toggleStar(item);
  }
  function toggleStar(item) {
    const saved = read("stars", []);
    const found = saved.some(r => r.href === item.href);
    if (!save("stars", found ? saved.filter(r => r.href !== item.href) : [item, ...saved])) {
      message("無法儲存，請檢查瀏覽器設定"); return null;
    }
    message(found ? "已移除收藏" : "已收藏此章節");
    return !found;
  }
  function formulaStar(item) {
    const label = saved => saved ? "取消公式收藏" : "收藏公式";
    const control = button(label(read("stars",[]).some(s=>s.href===item.href)), () => {
      const active = toggleStar(item);
      control.textContent = active === null ? "儲存失敗" : label(active);
      personal();
    });
    return control;
  }
  function showPins(parent) {
    const pins = read("pins", []);
    const list = element("section", null, "reader-pins");
    list.append(element("h2","已釘選"));
    for (const pin of all(".library-pin")) {
      pin.hidden = false;
      const selected = pins.includes(pin.dataset.pin);
      pin.setAttribute("aria-pressed", String(selected));
      pin.title = selected ? "取消釘選" : "釘選至首頁";
      if (!selected) continue;
      const row = pin.parentElement;
      const branch = $("details",row);
      const entry = $(".library-entry", row);
      const jump = button(pin.dataset.pin.split(" / ").pop(), () => {
        if (!branch) { entry.click(); return; }
        for (let n=branch; n; n=n.parentElement) if (n.tagName==="DETAILS") n.open=true;
        $("summary",branch).focus({preventScroll:true});
        branch.scrollIntoView({block:"start",behavior:"instant"});
      });
      jump.title = pin.dataset.pin;
      list.append(jump);
    }
    if (list.childElementCount>1) parent.append(list);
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
    showPins(home);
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
  async function switcher(query = "") {
    const box = panel("切換筆記");
    box.classList.add("reader-switcher");
    const input = element("input");
    input.type = "search";
    input.value = typeof query === "string" ? query : "";
    input.placeholder = "輸入分類、課程或筆記名稱";
    input.setAttribute("aria-label", "搜尋筆記名稱");
    const list = element("div", "正在載入目錄…", "reader-results");
    box.append(input, list);
    input.focus();
    let rows;
    try { rows = await pages(); } catch { retryDirectory(list, () => switcher(input.value)); return; }
    if (!box.isConnected) return;
    const norm = s => s.normalize("NFKC").toLowerCase();
    function filter() {
      const words = norm(input.value.trim()).split(/\s+/);
      const hits = rows.filter(r => words.every(w => norm(r.label).includes(w)));
      list.replaceChildren(...hits.map(r => {
        const entry = link(r.title, r.href);
        if (r.path.length) {
          entry.setAttribute("aria-label", r.label);
          entry.append(element("small", r.path.join(" / ")));
        }
        return entry;
      }));
      if (!hits.length) list.textContent = "沒有符合的筆記";
      list.scrollTop = 0;
    }
    input.addEventListener("input", filter);
    box.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === "Escape") { e.preventDefault(); modal.close(); return; }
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
    box.classList.add("reader-settings");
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
    if (article && !$(".note-library",article) && matchMedia("(max-width: 76.249em)").matches) {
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
      setSources();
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
    option("完整紀錄（展開對話、來源與頁碼）","complete");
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
    const transfer = element("div",null,"reader-actions");
    transfer.append(button("匯出偏好與收藏",exportData),button("匯入備份",importData));
    box.append(transfer,element("small","資料保留在這個瀏覽器。備份包含偏好、釘選與收藏，不含閱讀紀錄。"));
  }

  // Review reads only the selected navigation branch. Detached templates keep fetched
  // markup inert. Copy text and links into the panel, never insert another page's HTML.
  async function review(requested = "") {
    const box = panel("複習筆記", true);
    const controls = element("div", null, "reader-actions review-controls");
    const scope = element("select"), kind = element("select");
    scope.setAttribute("aria-label", "複習範圍");
    kind.setAttribute("aria-label", "複習類型");
    scope.className = "review-scope";
    const types = {danger:"重點", formula:"公式", example:"範例", question:"問題", warning:"注意事項", tip:"技巧", note:"補充", stars:"收藏章節"};
    const results = element("div", "載入目錄中…", "reader-results");
    const info = element("small");
    info.setAttribute("role","status");
    const run = button("開始複習", start);
    run.disabled = true;
    const courseLabel = element("label", "複習範圍");
    const typeLabel = element("label", "複習類型");
    courseLabel.append(scope);
    typeLabel.append(kind);
    controls.append(courseLabel, typeLabel, run);
    box.append(controls, info, results);
    let rows;
    try { rows = (await pages()).filter(r => r.review); }
    catch { retryDirectory(results, () => review(requested)); return; }
    if (!box.isConnected) return;
    if (record) scope.add(new Option("本篇", "@"));
    else scope.add(new Option("請選擇複習範圍", ""));
    const groups = new Set();
    const stars = new Set(read("stars",[]).map(s=>s.path));
    for (const r of rows) {
      if (!Object.keys(r.counts || {}).length && !stars.has(r.href)) continue;
      r.path.forEach((_, i) => groups.add(r.path.slice(0,i+1).join(" / ")));
    }
    for (const name of groups) scope.add(new Option(name, name));
    scope.add(new Option("全部筆記", "*"));
    const prior = read("review",{}).scope;
    if (typeof requested === "string" && requested && !groups.has(requested)) {
      box.replaceChildren(element("p","這個分類目前沒有可複習的區塊。"),button("改選範圍",()=>review()));
      return;
    }
    if (groups.has(requested)) scope.value = requested;
    else if (!record && (groups.has(prior) || prior === "*")) scope.value = prior;
    const selected = () => rows.map(r => ({...r})).filter(r => scope.value === "*" || (scope.value === "@" ? r.href === record?.href :
      r.path.some((_, i) => r.path.slice(0, i+1).join(" / ") === scope.value)));
    function reset() {
      cancel.abort();
      cancel = new AbortController();
      results.replaceChildren();
      const chosen = scope.value ? selected() : [];
      const saved = read("stars",[]);
      const old = kind.value;
      kind.replaceChildren();
      for (const [id,label] of Object.entries(types)) {
        const count = chosen.reduce((sum,r)=>sum+(id==="stars" ? saved.filter(s=>s.path===r.href).length : r.counts?.[id] || 0),0);
        if (count) kind.add(new Option(label + " · " + count,id));
      }
      if (Array.from(kind.options).some(o=>o.value===old)) kind.value = old;
      run.disabled = kind.disabled = !kind.length;
      if (!kind.length) kind.add(new Option(scope.value ? "沒有符合的項目" : "複習類型",""));
      info.textContent = scope.value ? "範圍內有 " + chosen.length + " 篇筆記，點選項目回到原文。" : "選擇課程後可查看各類重點的數量。";
    }
    scope.onchange = kind.onchange = reset;
    reset();
    async function start() {
      reset();
      const signal = cancel.signal;
      const type = kind.value;
      if (!type) return;
      if (scope.value !== "@") save("review", {scope:scope.value});
      const savedItems = read("stars", []);
      const pending = selected().filter(r => type === "stars" ? savedItems.some(s=>s.path===r.href) : r.counts?.[type]);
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
                row.items = savedItems.filter(s => s.path === row.href).map(s => ({ title:s.section, href:s.href }));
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
              entry.append(tex, ...texButtons(item.text), formulaStar({path:row.href,href:item.href,
                title:row.label,section:"公式 · " + (item.title || item.text).slice(0,100)}));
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
        else if (!total && !failed) results.textContent = "這個範圍沒有符合的內容。";
        if (failed && !pending.length) results.append(button("重試複習", start));
        run.disabled = false;
      }
      await batch();
    }
  }

  function texButtons(raw) {
    const bare = raw.trim().replace(/^\\[\[(]([\s\S]*)\\[\])]$/, "$1").trim();
    return [button("複製 LaTeX", e => copy(bare,e.currentTarget)),
      button("複製含分隔符公式", e => copy(raw,e.currentTarget))];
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
    const resetZoom = button("重設縮放", () => { zoom.value = 100; zoom.oninput(); });
    zoom.oninput = () => { view.style.zoom = +zoom.value / 100; zoom.setAttribute("aria-valuetext",zoom.value+"%"); };
    zoom.oninput();
    if (math) {
      controls.append(...texButtons(source));
      if (record && node.id) {
        const item = position(node);
        item.section = "公式 · " + source.trim().slice(0,100);
        controls.append(formulaStar(item));
      }
    } else controls.append(button(table ? "複製 Markdown" : "複製程式碼",e => copy(source,e.currentTarget)));
    controls.append(zoom,resetZoom);
    if (table) {
      const filter = element("input"), feedback = element("small");
      filter.type = "search"; filter.placeholder = "搜尋表格";
      filter.setAttribute("aria-label",filter.placeholder);
      feedback.setAttribute("role","status");
      const rows = all("tbody tr",clone);
      filter.oninput = () => {
        const query = filter.value.normalize("NFKC").toLowerCase().trim();
        for (const row of rows) {
          let matched = false;
          for (const c of row.cells) {
            const hit = !!query && textOf(c).normalize("NFKC").toLowerCase().includes(query);
            c.classList.toggle("cell-match",hit);
            matched ||= hit;
          }
          row.hidden = !!query && !matched;
        }
        feedback.textContent = "顯示 " + rows.filter(r=>!r.hidden).length + " 列";
      };
      const single = button("複製單格", () => {
        const active = single.getAttribute("aria-pressed") !== "true";
        single.setAttribute("aria-pressed",String(active));
        for (const cell of all("td,th",clone)) {
          cell.toggleAttribute("data-copy-cell",active);
          if (active) cell.tabIndex = 0;
          else cell.removeAttribute("tabindex");
        }
        feedback.textContent = active ? "點選儲存格或按 Enter 複製" : "";
      });
      const pick = e => {
        const cell = e.target.closest("[data-copy-cell]");
        if (!cell || (e.type === "keydown" && e.key !== "Enter")) return;
        e.preventDefault();
        copy(textOf(cell),feedback);
      };
      clone.addEventListener("click",pick);
      clone.addEventListener("keydown",pick);
      controls.append(filter,single,feedback);
    }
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
    const pin = e.target.closest("[data-pin]");
    if (pin) {
      const pins = new Set(read("pins",[])), scope = pin.dataset.pin;
      if (pins.has(scope)) pins.delete(scope); else pins.add(scope);
      if (save("pins",[...pins])) personal();
      else message("無法儲存釘選");
    }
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
    setSources();
    tables.disconnect();
    cancelAnimationFrame(resizeFrame);
    resizeFrame = 0;
    resized.clear();
    nearby.disconnect();
    for (const node of all("[data-review=formula]", root)) {
      node.classList.add("reader-wide-math");
      nearby.observe(node);
    }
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
      for (const branch of all("[data-scope]",root)) {
        const children = $(".library-children",branch);
        if (!children || $(":scope > .branch-review", children)) continue;
        const start = button("複習此分類",()=>review(branch.dataset.scope));
        start.className = "branch-review";
        children.prepend(start);
      }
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
    try { rows = await pages(); } catch {
      if (root.isConnected) {
        const warning = element("aside",null,"reader-list");
        retryDirectory(warning, () => { warning.remove(); article = null; mount(); });
        root.after(warning);
      }
      return;
    }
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
