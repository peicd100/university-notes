// Local feedback for Material code snippets, share links and the public contact.
// Leave selections, TeX copying and unrelated Material dialogs alone.
(() => {
  "use strict";
  let timer, active;
  const message = document.createElement("span");
  message.className = "ink-copy-feedback";
  message.setAttribute("role", "status");
  message.hidden = true;
  document.body.append(message);

  function clear() {
    if (!active) return;
    clearTimeout(timer);
    document.documentElement.classList.remove("ink-copy-active");
    active?.removeAttribute("data-copy-state");
    active = null;
    message.hidden = true;
    message.textContent = "";
  }

  function notify(button, ok) {
    if (active !== button || !button.isConnected) return;
    button.dataset.copyState = ok ? "ok" : "failed";
    document.documentElement.classList.add("ink-copy-active");
    message.toggleAttribute("data-failed", !ok);
    message.textContent = ok ? "已複製" : "複製失敗，請手動複製";
    message.hidden = false;
    const box = button.getBoundingClientRect();
    const {width, height} = message.getBoundingClientRect();
    const left = box.left > width + 14 ? box.left - width - 6 : box.right + 6;
    message.style.left = Math.max(6, Math.min(innerWidth - width - 6, left)) + "px";
    message.style.top = Math.max(6, Math.min(innerHeight - height - 6, box.top + (box.height - height) / 2)) + "px";
    timer = setTimeout(clear, ok ? 1500 : 3000);
  }

  function content(button) {
    if (button.hasAttribute("data-email")) return button.dataset.email;
    if (button.dataset.clipboardText) return button.dataset.clipboardText;
    const node = document.querySelector(button.dataset.clipboardTarget);
    if (!node) throw new Error("No copy target");
    const explicit = node.closest("[data-copy]");
    node.setAttribute("data-md-copying", "");
    try {
      return (explicit ? explicit.dataset.copy : node.innerText).trimEnd();
    } finally {
      node.removeAttribute("data-md-copying");
    }
  }

  async function write(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    // Local, non-secure previews may only support the legacy copy command.
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(field);
    try {
      field.select();
      if (!document.execCommand("copy")) throw new Error("Copy unavailable");
    } finally { field.remove(); }
  }

  document.addEventListener("click", async event => {
    const button = event.target.closest?.('.md-code__button[data-md-type="copy"],.md-clipboard[data-clipboard-target],.ink-mail-copy,.md-search__icon[data-clipboard-text]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    clear();
    active = button;
    let ok = false;
    try {
      const value = content(button);
      if (!value) throw new Error("Nothing to copy");
      await write(value);
      ok = true;
    } catch { /* Never report success for a denied write. */ }
    notify(button, ok);
  }, true);
  window.addEventListener("scroll", clear, {passive: true});
  window.addEventListener("resize", clear);
  function mount() {
    clear();
    // Blog landing pages already print their contact address in the header.
    // Only enhance visible addresses, never contacts embedded in a note.
    for (const link of document.querySelectorAll('.md-content > div.md-content__inner > header a[href^="mailto:"]')) {
      const address = link.textContent.trim();
      if (!address || address !== link.getAttribute("href").slice(7) ||
          link.nextElementSibling?.matches(".ink-mail-copy")) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ink-mail-copy";
      button.dataset.email = address;
      button.setAttribute("aria-label", "複製聯絡信箱");
      link.after(button);
    }
  }
  if (window.document$?.subscribe) window.document$.subscribe(mount);
  else mount();
})();
