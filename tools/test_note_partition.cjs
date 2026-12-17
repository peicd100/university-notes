// Run with the project's existing Playwright module and optionally CHROMIUM_EXE.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const script = path.resolve(__dirname, "../theme/assets/pymdownx-extras/note-partition.js");

function example(counts) {
  const rows = counts.map((count, i) => "<tr><td>" + (i + 1) + "</td><td>" + count + "</td></tr>").join("");
  return '<div class="peicd-partition"><table><tbody>' + rows + '</tbody></table>' +
    '<p>分割 <span class="arithmatex">原式</span></p><pre class="arithmatex">乘積</pre></div>';
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXE });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const sample = example([1, 2, 1]);
    const malformed = example([1, 6, 2]) + example([1, 2]) + example([1, "text", 1]);
    await page.setContent('<article class="md-typeset">' + sample + malformed + "</article>");
    await page.evaluate(() => {
      window.document$ = { subscribe(callback) { this.scan = callback; } };
    });
    await page.addScriptTag({ path: script });
    await page.evaluate(() => window.document$.scan());
    assert.equal(await page.locator("input").count(), 3);
    const card = page.locator(".peicd-partition").first();
    const failed = await card.evaluate(root => {
      const sliders = [...root.querySelectorAll("input")];
      for (let a = 0; a <= 5; a++) for (let b = 0; b <= 5; b++) for (let c = 0; c <= 5; c++) {
        const counts = [a, b, c];
        sliders.forEach((slider, i) => { slider.value = counts[i]; });
        sliders[0].dispatchEvent(new Event("input"));
        const total = a + 2 * b + 3 * c;
        const terms = [...Array(c).fill(3), ...Array(b).fill(2), ...Array(a).fill(1)];
        const powers = [...root.querySelectorAll(".partition-product sup")].map(e => e.textContent);
        if (root.querySelector(".partition-sum").textContent !== (terms.join(" + ") || "0") + " = " + total ||
            powers.join() !== [a, 2 * b, 3 * c, total].join() ||
            sliders.some((s, i) => s.getAttribute("aria-valuetext") !== counts[i] + " 次")) return counts;
      }
      return null;
    });
    assert.equal(failed, null);
    await card.getByRole("button", { name: "還原範例" }).click();
    assert.deepEqual(await card.locator("input").evaluateAll(nodes => nodes.map(n => n.value)), ["1", "2", "1"]);
    assert.equal(await card.locator(".arithmatex").first().textContent(), "原式");
    await page.locator("article").evaluate((article, html) => {
      article.innerHTML = html;
      window.document$.scan();
    }, example([3, 0, 1]) + sample);
    assert.equal(await page.locator("input").count(), 6);
    await card.locator("input").first().press("ArrowRight");
    assert.equal(await card.locator(".partition-sum").textContent(), "3 + 1 + 1 + 1 + 1 = 7");
    assert.equal(await page.locator(".partition-changed").count(), 1);
    assert.deepEqual(errors, []);
    console.log("PASS: 216 partition states, invalid input, reset, navigation, independent examples");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
