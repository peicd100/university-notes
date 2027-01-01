// Inlined in <head>. Apply the saved scheme before the first paint.
(() => {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const key = "data-md-color-scheme";
  const follow = "data-md-prefers-color-scheme";
  let choice;
  try {
    if (localStorage.getItem(follow) !== "true") choice = localStorage.getItem(key);
  } catch { /* Follow system colours if storage is unavailable. */ }
  function apply() {
    const dark = choice ? choice !== "default" : media.matches;
    document.body.setAttribute(key, dark ? "dracula" : "default");
    document.body.setAttribute(follow, String(!choice));
  }
  const observer = new MutationObserver(() => {
    if (!document.body) return;
    observer.disconnect();
    apply();
  });
  observer.observe(document.documentElement, {childList: true});
  media.addEventListener("change", () => { if (!choice) apply(); });
  document.addEventListener("click", e => {
    if (!e.target.closest?.(".scheme-toggle")) return;
    choice = document.body.getAttribute(key) === "default" ? "dracula" : "default";
    apply();
    try {
      localStorage.setItem(key, choice);
      localStorage.setItem(follow, "false");
    } catch { /* Keep the choice for this document. */ }
  });
})();
