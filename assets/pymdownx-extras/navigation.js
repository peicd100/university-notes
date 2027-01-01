// Material owns the mobile drawer and the native disclosure checkboxes.
// Desktop hover previews overlay the page. Only an explicit pin reserves space.
(() => {
  "use strict";
  const button = document.querySelector(".course-toggle");
  const drawer = document.getElementById("__drawer");
  if (!button || !drawer) return;
  const desktop = matchMedia("(min-width: 76.25em)");
  const tocDesktop = matchMedia("(min-width: 60em)");
  const root = document.documentElement;
  const isLibrary = () => !!document.querySelector('[data-reader-view="library"]');
  const panel = () => document.querySelector(".md-sidebar--primary");
  const right = document.querySelector(".toc-toggle");
  const prefix = "notes:" + __md_scope.pathname + ":";
  function save(name, value) {
    try {
      if (value === null) localStorage.removeItem(prefix + name);
      else localStorage.setItem(prefix + name, String(value));
    } catch { /* In-memory preference only. */ }
  }

  function side(name, trigger, query, selector, pinnedClass, previewClass, min, max) {
    const edge = document.createElement("div");
    edge.className = name + "-edge";
    edge.setAttribute("aria-hidden", "true");
    document.body.append(edge);
    const left = name === "left";
    const pinned = () => root.classList.contains(pinnedClass) === left;
    const pane = () => isLibrary() ? null : document.querySelector(selector);
    const contains = node => !!node?.closest?.(selector) || trigger.contains(node) || edge.contains(node);
    let timer, start, handle;

    function update(preview = false) {
      clearTimeout(timer);
      const wide = query.matches;
      const available = !!pane();
      const fixed = pinned() && wide;
      const shown = wide ? (fixed || preview) : left && drawer.checked;
      root.classList.toggle(previewClass, wide && available && preview && !fixed);
      edge.hidden = !available || !wide || fixed;
      if (!left) trigger.hidden = !available || !wide;
      trigger.setAttribute("aria-expanded", String(available && shown));
      if (wide) trigger.setAttribute("aria-pressed", String(fixed));
      else trigger.removeAttribute("aria-pressed");
      trigger.setAttribute("aria-description", wide ? (fixed ? "取消固定" : "固定側欄") : "開關導覽");
    }
    function dismiss() {
      if (!start) update();
    }
    function leave() {
      if (!root.classList.contains(previewClass) || start) return;
      clearTimeout(timer);
      timer = setTimeout(dismiss, 220);
    }
    function preview(e) {
      if (e.pointerType === "mouse" && query.matches && !pinned() &&
          !document.getElementById("__search")?.checked) update(true);
    }
    edge.addEventListener("pointerenter", preview);
    trigger.addEventListener("pointerenter", preview);
    document.addEventListener("pointerover", e => {
      if (!root.classList.contains(previewClass)) return;
      if (contains(e.target)) clearTimeout(timer);
      else if (contains(e.relatedTarget)) leave();
    });
    root.addEventListener("pointerleave", leave);
    window.addEventListener("blur", dismiss);
    trigger.addEventListener("click", e => {
      if (!query.matches) {
        if (left) drawer.click();
        return;
      }
      root.classList.toggle(pinnedClass);
      save(name, pinned());
      update();
      layout();
      if (pinned() && e.detail === 0) {
        pane()?.querySelector('label[tabindex="0"],a[href],.peicd-toc-control')?.focus({preventScroll:true});
      }
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && root.classList.contains(previewClass)) {
        dismiss();
        trigger.focus({preventScroll:true});
      }
    });
    for (const event of ["focusin","click"]) document.addEventListener(event, e => {
      if (root.classList.contains(previewClass) &&
          (!contains(e.target) || (event === "click" && e.target.closest("a[href]")))) dismiss();
    });

    function requested() {
      return parseFloat(root.style.getPropertyValue("--requested-" + name));
    }
    function setWidth(value, commit) {
      if (value === null) root.style.removeProperty("--requested-" + name);
      else root.style.setProperty("--requested-" + name, Math.round(value) + "px");
      layout();
      if (commit) save(name + "-width", value === null ? null : requested());
    }
    function mount() {
      start = null;
      update();
      const node = pane();
      if (!node || handle?.parentNode === node) return;
      handle = document.createElement("div");
      handle.className = "ink-resize ink-resize-" + name;
      handle.tabIndex = 0;
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-label", left ? "調整課程欄寬度" : "調整目錄欄寬度");
      handle.setAttribute("aria-orientation", "vertical");
      handle.setAttribute("aria-description", "方向鍵調整，雙擊或按 Home 還原");
      node.append(handle);
      function clamp(value) {
        return Math.max(min, Math.min(+handle.getAttribute("aria-valuemax"), value));
      }
      handle.onpointerdown = e => {
        if (e.button !== 0 || start) return;
        clearTimeout(timer);
        start = {x:e.clientX, width:node.offsetWidth, id:e.pointerId, previous:requested()};
        handle.setPointerCapture(e.pointerId);
        root.classList.add("ink-dragging");
      };
      handle.onpointermove = e => {
        if (!start || e.pointerId !== start.id) return;
        setWidth(clamp(start.width + (e.clientX-start.x)*(left ? 1 : -1)), false);
      };
      handle.onlostpointercapture = handle.onpointercancel = handle.onpointerup = e => {
        if (!start || e.pointerId !== start.id) return;
        if (e.type === "pointercancel") setWidth(start.previous || null, false);
        else save(name + "-width", requested() || null);
        start = null;
        root.classList.remove("ink-dragging");
        if (!node.matches(":hover")) leave();
      };
      handle.ondblclick = () => setWidth(null, true);
      handle.onkeydown = e => {
        if (e.key === "Home") setWidth(null, true);
        else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          const delta = (e.key === "ArrowRight") === left ? 1 : -1;
          setWidth(clamp(node.offsetWidth + delta * (e.shiftKey ? 32 : 8)), true);
        } else return;
        e.preventDefault();
      };
    }
    function size(width, limit) {
      root.style.setProperty("--" + name + "-width", width + "px");
      if (!handle?.isConnected) return;
      handle.setAttribute("aria-valuemin", String(min));
      handle.setAttribute("aria-valuemax", String(limit));
      handle.setAttribute("aria-valuenow", String(width));
    }
    return {mount,update,dismiss,pane,pinned,requested,size,min,max};
  }

  const left = side("left", button, desktop, ".md-sidebar--primary", "courses-pinned", "courses-open", 220, 450);
  const toc = side("right", right, tocDesktop, ".md-sidebar--secondary.peicd-toc-sidebar",
                   "toc-hidden", "toc-preview", 260, 500);

  function layout() {
    const width = document.documentElement.clientWidth;
    const em = parseFloat(getComputedStyle(root).fontSize);
    const both = desktop.matches && left.pinned() && !!left.pane();
    const visibleToc = tocDesktop.matches && toc.pinned() && !!toc.pane();
    const margin = both ? Math.min(2*em,Math.max(em,.02*width)) +
      Math.min(4*em,Math.max(3*em,.04*width)) + 1.2*em : 2*em + 2*Math.min(4*em,Math.max(em,.04*width));
    // Clamp the displayed values only. Keep the requested widths for a larger screen.
    const space = Math.floor(width - margin - 520);
    const normal = (s, fallback) => Math.round(Math.max(s.min,Math.min(s.max,s.requested() || fallback)));
    let l = normal(left, Math.min(17.5*em, Math.max(13.5*em, .2*width)));
    let r = normal(toc, Math.min(16.5*em, Math.max(13.25*em, .21*width)));
    if (visibleToc) {
      r = Math.min(r, Math.max(toc.min,space-(both ? left.min : 0)));
      if (both) l = Math.min(l, Math.max(left.min,space-r));
    }
    left.size(l, both && visibleToc ? Math.min(left.max,Math.max(left.min,space-r)) : left.max);
    toc.size(r, visibleToc ? Math.min(toc.max,Math.max(toc.min,space-(both?l:0))) : toc.max);
  }
  window.addEventListener("resize", layout);
  drawer.addEventListener("change", () => left.update());
  tocDesktop.addEventListener("change", toc.dismiss);
  desktop.addEventListener("change", () => {
    if (drawer.checked) drawer.click();
    left.dismiss();
    restoreFolders(true);
  });

  // Keep independently expanded desktop folders across instant navigation.
  // Material's narrow drawer has a different, one-level-at-a-time interaction.
  const expanded = new Set();
  const folder = ".md-sidebar--primary .md-nav__toggle:not(#__toc)";
  document.addEventListener("change", event => {
    const input = event.target;
    if (!desktop.matches || !input.matches?.(folder)) return;
    if (input.checked) expanded.add(input.id);
    else expanded.delete(input.id);
  });
  function restoreFolders(resizing = false) {
    if (!desktop.matches && !resizing) return;
    for (const input of document.querySelectorAll(folder)) {
      if (desktop.matches && !resizing && input.checked) expanded.add(input.id);
      const open = input.defaultChecked || (desktop.matches && expanded.has(input.id));
      if (input.checked !== open) {
        input.checked = open;
        input.dispatchEvent(new Event("change", {bubbles:true}));
      }
    }
  }

  // Restore only the open branches of the catalogue for the current tab.
  // Never persist an article, its position or reading history.
  const key = "course-branches:" + new URL(".", document.currentScript.src).pathname;
  document.addEventListener("toggle", e => {
    if (!e.target.matches?.(".library-course") || !e.target.isConnected) return;
    try {
      const open = Array.from(document.querySelectorAll(".library-course[open]"), el => el.dataset.branch);
      sessionStorage.setItem(key, JSON.stringify(open));
    } catch { /* Storage is optional. */ }
  }, true);
  function mount() {
    if (drawer.checked) drawer.click();
    left.mount();
    toc.mount();
    layout();
    panel()?.querySelector("a.md-nav__link--active")?.setAttribute("aria-current", "page");
    restoreFolders();
    const list = document.querySelector(".library-catalog");
    if (!list) return;
    try {
      const branches = new Set(JSON.parse(sessionStorage.getItem(key) || "[]"));
      for (const branch of list.querySelectorAll(".library-course")) branch.open = branches.has(branch.dataset.branch);
    } catch { /* Clean initial catalogue. */ }
  }
  if (window.document$?.subscribe) window.document$.subscribe(mount);
  else mount();
})();
