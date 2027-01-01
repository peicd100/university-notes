// Static dry-brush selection. Only the current labels need ink or resize tracking.
(() => {
  "use strict";
  const ns = "http://www.w3.org/2000/svg";
  const targets = [
    '.md-sidebar--primary a.md-nav__link:not(.md-nav--secondary *):is(.md-nav__link--active,[aria-current="page"]) > .md-ellipsis',
    '.md-sidebar--secondary .md-nav__link:is(.peicd-toc-link--current,.peicd-toc-link--proxy-current) .md-ellipsis',
    '.peicd-toc-head .peicd-toc-control[aria-pressed="true"]',
  ].join(",");
  const marks = new Map();
  const turn = Math.PI * 2;
  const crest = (t, center, radius) => Math.exp(-(((t - center) / radius) ** 2));
  const taper = t => Math.sin(Math.PI * t) ** .66;
  const pressure = t => Math.min(1, t / .024, (1 - t) / .36) ** .69 *
    (.54 + 1.19 * crest(t, .067, .085) + .46 * crest(t, .5, .115) + .67 * crest(t, .73, .125));

  // Start at nine o'clock, clockwise. Stretch the straights, not the brush tip.
  function paint(svg, w, h) {
    if (w <= 10 || h <= 10) return;
    const mode = svg.parentElement.matches("button");
    const weight = mode ? .73 : svg.closest(".md-sidebar--secondary") ? .87 : 1;
    const multi = h > 52;
    const scale = weight * (multi ? 1.05 : h / 39);
    const rx = w / 2 - 4.2, ry = h / 2 - 4.4;
    const extra = Math.max(0, rx - ry * (multi ? .85 : 2));
    const strokes = document.createDocumentFragment();

    function trail(start, end, thickness, profile, offset, opacity, grain) {
      function point(u) {
        const a = turn * u, c = Math.cos(a), s = Math.sin(a);
        const x = (c * (rx - extra) + extra * Math.tanh(3.7 * c) / Math.tanh(3.7)) / rx;
        const y = multi ? Math.sign(s) * Math.abs(s) ** .7 : s * (1 + .115 * c * c);
        const wobble = .046 * Math.sin(3*a + 2.7) + .024 * Math.cos(5*a + 1.617);
        const edge = offset + grain * (.55 * Math.sin(23*a + 2.1) +
          .3 * Math.sin(36*a - 2.1) + .24 * Math.cos(53*a + 2.1));
        return [
          w/2 + x * (rx + edge + .68 * Math.cos(2*a + 2.1)) - .55*s + wobble*2,
          h/2 + y * (ry + edge + .38 * Math.sin(4*a + 2.1)) - .4*x + wobble*ry*.75
        ];
      }
      const outer = [], inner = [];
      const count = Math.ceil(166 * (end - start));
      for (let i = 0; i <= count; i++) {
        const t = i / count, u = start + (end - start) * t;
        const [x,y] = point(u), p = point(u - .0005), q = point(u + .0005);
        const dx = q[0] - p[0], dy = q[1] - p[1], a = turn * (u + .427);
        const bristle = 1 + grain * (Math.cos(29*a + 2.1) + Math.sin(17*a + 4.2)) * .44;
        const r = scale * thickness * profile(t) * bristle / (2 * Math.hypot(dx,dy));
        outer.push((x + dy*r).toFixed(2) + "," + (y - dx*r).toFixed(2));
        inner.push((x - dy*r).toFixed(2) + "," + (y + dx*r).toFixed(2));
      }
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", "M" + outer.concat(inner.reverse()).join("L") + "Z");
      path.setAttribute("opacity", opacity);
      strokes.append(path);
    }
    trail(.5, 1.467, 3.63, pressure, 0, .21, .29);
    trail(.5, 1.425, 2.18, pressure, .15, .97, .24);
    trail(.523, 1.263, .95, taper, 2.27, .92, .20);
    trail(.593, 1.233, .64, taper, 3.12, .63, .18);
    trail(.823, 1.503, .89, taper, -1.73, .86, .25);
    trail(.963, 1.403, .58, taper, -2.58, .58, .21);
    trail(.643, .803, .6, taper, -2.14, .94, .11);
    svg.replaceChildren(strokes);
  }

  const sizes = new ResizeObserver(entries => {
    for (const {target, contentRect} of entries) {
      if (target.isConnected) paint(target, contentRect.width, contentRect.height);
    }
  });
  function update() {
    const active = new Set(document.querySelectorAll(targets));
    for (const [label, svg] of marks) {
      if (active.has(label) && svg.parentNode === label) continue;
      sizes.unobserve(svg);
      svg.remove();
      label.classList.remove("ink-selected");
      marks.delete(label);
    }
    for (const label of active) {
      if (marks.has(label)) continue;
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("class", "ink-circle");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      label.classList.add("ink-selected");
      label.append(svg);
      marks.set(label, svg);
      sizes.observe(svg);
    }
  }

  // Material replaces the sidebars on instant navigation. TOC also replaces
  // its initial toolbar, and represents a collapsed chapter by its parent.
  const changes = new MutationObserver(records => {
    if (records.some(({target}) => target.matches?.("a.md-nav__link, .peicd-toc-control, .md-nav--secondary, .md-ellipsis"))) update();
  });
  function mount() {
    changes.disconnect();
    document.querySelectorAll(".md-sidebar--secondary").forEach(sidebar =>
      changes.observe(sidebar, {subtree:true, childList:true, attributeFilter:["aria-pressed", "class"]}));
    update();
  }
  if (window.document$?.subscribe) window.document$.subscribe(mount);
  else mount();
})();
