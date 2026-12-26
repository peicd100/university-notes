(function () {
  "use strict";

  const currentScript = document.currentScript;
  const assetBase = new URL(".", currentScript?.src || document.baseURI);
  const loaded = new Map();
  const ASSETS = {
    folderPath: "folder-path-bar.js?v=20261115-ux-1",
    searchUI: "search-ux.js?v=20261118-logic-1",
    imageZoom: "image-zoom.js?v=20261115-ux-1",
    legacyImageWidth: "legacy-image-width.js?v=20260614-2",
    markdownEmbed: "markdown-embed.js?v=20260516-1",
    sourceNote: "source-note.js?v=20261116-fidelity-1",
    partition: "note-partition.js?v=20261213-1",
    mathjaxRefresh: "mathjax-refresh.js?v=20261226",
    mermaidConfig: "mermaid-config-override.js?v=20260523-1",
    mermaidLegacy: "mermaid-legacy-flowchart-compat.js?v=20260614-1",
    mermaidRender: "mermaid-render-fix.js?v=20261115-ux-1",
    mermaidZoom: "mermaid-zoom.js?v=20261115-ux-1",
    scrollBottom: "scroll-bottom.js?v=20261118-scroll-1",
    sourceJump: "source-jump.js?v=20261018-direct-1",
    tocFold: "toc-fold.js?v=20261226"
  };

  const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
  let scanQueued = false;
  let mermaidToolsPromise = null;

  function scriptUrl(name) {
    return new URL(name, assetBase).href;
  }

  function loadScriptOnce(name) {
    const src = scriptUrl(name);
    if (loaded.has(src)) return loaded.get(src);

    const existing = Array.from(document.scripts).find((script) => script.src === src);
    if (existing) {
      const promise = existing.dataset.peicdLoaded === "true"
        ? Promise.resolve(existing)
        : new Promise((resolve, reject) => {
          existing.addEventListener("load", () => resolve(existing), { once: true });
          existing.addEventListener("error", reject, { once: true });
        });
      loaded.set(src, promise);
      return promise;
    }

    const promise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.dataset.peicdConditionalLoader = "true";
      script.addEventListener("load", () => {
        script.dataset.peicdLoaded = "true";
        resolve(script);
      }, { once: true });
      script.addEventListener("error", reject, { once: true });
      document.head.appendChild(script);
    }).catch((error) => {
      // Keep a failed attempt settled. Never retry automatically on every scan.
      console.warn("[peicd-loader] failed to load", name, error);
      if (!document.querySelector(".peicd-load-error")) {
        const notice = document.createElement("div");
        notice.className = "peicd-load-error"; notice.setAttribute("role", "alert");
        notice.append(document.createTextNode("部分互動工具載入失敗，內容仍可閱讀。 "));
        const retry = document.createElement("button");
        retry.type = "button"; retry.textContent = "重新載入";
        retry.addEventListener("click", () => location.reload());
        notice.appendChild(retry); document.body.appendChild(notice);
      }
    });

    loaded.set(src, promise);
    return promise;
  }

  function hasArticleRoot() {
    return Boolean(document.querySelector("article.md-content__inner, .md-content__inner.md-typeset"));
  }

  function hasArticleImages() {
    return Boolean(document.querySelector([
      "article.md-content__inner.md-typeset img:not(.twemoji)",
      ".md-content__inner.md-typeset img:not(.twemoji)"
    ].join(", ")));
  }

  function hasLegacyImageWidth() {
    return Array.from(document.querySelectorAll("img[src]")).some((img) => /=\d+%x$/.test(img.getAttribute("src") || ""));
  }

  function hasMermaid() {
    return Boolean(document.querySelector("pre.diagram, .peicd-mermaid-host"));
  }

  function hasMath() {
    return Array.from(document.querySelectorAll(".arithmatex")).some((node) =>
      !node.closest("details.peicd-note-markdown:not([open])")
    );
  }

  function hasMarkdownEmbed() {
    return Boolean(document.querySelector("[data-peicd-markdown-embed]"));
  }

  function hasTocOrDangerUi() {
    return Boolean(document.querySelector([
      "[data-md-component='toc']",
      ".md-sidebar--secondary",
      ".admonition.danger",
      "details.danger",
      "label[for='__search']"
    ].join(", ")));
  }

  function shouldLoadSourceJump() {
    return LOCAL_HOSTS.has(window.location.hostname) && typeof window.livereload === "function";
  }

  function loadMermaidTools() {
    if (mermaidToolsPromise) return mermaidToolsPromise;

    mermaidToolsPromise = loadScriptOnce(ASSETS.mermaidConfig)
      .then(() => loadScriptOnce(ASSETS.mermaidLegacy))
      .then(() => loadScriptOnce(ASSETS.mermaidRender))
      .then(() => loadScriptOnce(ASSETS.mermaidZoom));

    return mermaidToolsPromise;
  }

  function scanPage() {
    scanQueued = false;

    if (hasTocOrDangerUi()) loadScriptOnce(ASSETS.tocFold);
    if (document.querySelector("[data-md-component='search-query']")) loadScriptOnce(ASSETS.searchUI);
    if (hasArticleRoot()) loadScriptOnce(ASSETS.folderPath);
    if (document.querySelector("[data-peicd-scroll-top], [data-peicd-scroll-bottom]")) loadScriptOnce(ASSETS.scrollBottom);
    if (hasMath()) loadScriptOnce(ASSETS.mathjaxRefresh);
    if (document.querySelector(".md-typeset .peicd-partition")) loadScriptOnce(ASSETS.partition);
    if (hasMermaid()) loadMermaidTools();
    if (hasArticleImages()) loadScriptOnce(ASSETS.imageZoom);
    if (hasLegacyImageWidth()) loadScriptOnce(ASSETS.legacyImageWidth);
    if (hasMarkdownEmbed()) loadScriptOnce(ASSETS.markdownEmbed);
    if (document.querySelector("iframe[data-peicd-note-frame][srcdoc]")) loadScriptOnce(ASSETS.sourceNote);
    if (shouldLoadSourceJump()) loadScriptOnce(ASSETS.sourceJump);
  }

  function scheduleScan() {
    if (scanQueued) return;
    scanQueued = true;
    window.requestAnimationFrame(scanPage);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleScan, { once: true });
  } else {
    scheduleScan();
  }

  window.addEventListener("load", scheduleScan, { once: true });
  window.addEventListener("peicd:review-math", event => {
    const nodes = event.detail;
    loadScriptOnce(ASSETS.mathjaxRefresh).then(() => window.__PEICD_MATH__?.preview(nodes)).catch(() => {});
  });
  document.addEventListener("toggle", (event) => {
    if (event.target.matches?.("details.peicd-note-markdown[open]")) scheduleScan();
  }, true);
  if (window.document$?.subscribe) {
    window.document$.subscribe(scheduleScan);
  }
})();
