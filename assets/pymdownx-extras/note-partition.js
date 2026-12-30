// Enhance only the explicit, editable Markdown example emitted by copy-as-note.
(function () {
  "use strict";

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function mount(card) {
    if (card.querySelector(".partition-control")) return;
    const rows = [...card.querySelectorAll("tbody tr")];
    const sum = card.querySelector("p > span.arithmatex");
    const product = card.querySelector(":scope > pre.arithmatex, :scope > div.arithmatex");
    if (!sum || !product || rows.length !== 3 ||
        rows.some((row, i) => row.cells.length !== 2 ||
          row.cells[0].textContent.trim() !== String(i + 1) ||
          !/^[0-5]$/.test(row.cells[1].textContent.trim()) || row.cells[1].children.length)) return;

    const controls = rows.map((row, i) => {
      const cell = row.cells[1];
      const original = cell.textContent.trim();
      const line = element("div", "partition-control");
      const slider = element("input", "");
      slider.type = "range";
      slider.min = "0";
      slider.max = "5";
      slider.value = original;
      slider.setAttribute("aria-label", "數字 " + (i + 1) + " 出現次數");
      const count = element("span", "partition-count", original);
      line.append(count, slider);
      cell.replaceChildren(element("span", "partition-original", original), line);
      return { slider, count, original };
    });

    const reset = element("button", "partition-reset", "還原範例");
    reset.type = "button";
    const equation = element("span", "partition-sum");
    equation.setAttribute("aria-live", "polite");
    equation.setAttribute("aria-atomic", "true");
    const factors = element("div", "partition-product");
    sum.after(equation);
    product.after(factors, reset);

    function update() {
      const terms = [];
      const changed = controls.some(({ slider, original }) => slider.value !== original);
      card.classList.toggle("partition-changed", changed);
      factors.replaceChildren();
      controls.forEach(({ slider, count }, i) => {
        count.textContent = slider.value;
        slider.setAttribute("aria-valuetext", slider.value + " 次");
        const times = slider.valueAsNumber;
        const number = i + 1;
        terms.unshift(...Array(times).fill(number));
        if (i) factors.append(" × ");
        const factor = element("span", "partition-factor");
        factor.append("x", element("sup", "", times * number),
          element("small", "", times + " 個 " + number));
        factors.append(factor);
      });
      const total = terms.reduce((a, b) => a + b, 0);
      equation.textContent = (terms.join(" + ") || "0") + " = " + total;
      const result = element("strong", "");
      result.append("x", element("sup", "", total));
      factors.append(" = ", result);
      reset.disabled = !changed;
    }

    reset.addEventListener("click", () => {
      controls.forEach(({ slider, original }) => { slider.value = original; });
      update();
    });
    controls.forEach(({ slider }) => slider.addEventListener("input", update));
    update();
  }

  function scan() {
    document.querySelectorAll(".md-typeset .peicd-partition").forEach(mount);
  }

  scan();
  window.document$?.subscribe(scan);
})();
