// Run on the built site, in an isolated browser with external requests disabled.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const {serve} = require("./browser_site_fixture.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const server = await serve(process.env.UX_SITE_DIR);
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_EXE});
  const out = process.env.UX_ARTIFACTS_DIR;
  fs.mkdirSync(out,{recursive:true});
  const p = await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce"});
  p.setDefaultTimeout(6500);
  const errors = [];
  p.on("pageerror",e=>errors.push(e.message));
  const click = name => p.getByRole("button",{name,exact:true}).click();
  const snap = name => p.screenshot({path:path.join(out,name+".png")});
  const tools = () => click("閱讀工具");
  const close = () => p.keyboard.press("Escape");
  try {
    await p.route("**/*",r=>r.request().url().startsWith(server.base)?r.continue():r.abort());
    await p.goto(server.base);
    const links = await p.locator(".library-entry").evaluateAll(els=>els.map(e=>e.pathname));
    const rows = await (await p.request.get(server.base+"assets/reader-nav.json")).json();
    assert.deepEqual(links,rows.map(r=>new URL(r.url,server.base).pathname));
    for (const row of rows) {
      const pathname = decodeURIComponent(new URL(row.url,server.base).pathname.slice(new URL(server.base).pathname.length));
      assert(fs.existsSync(path.join(process.env.UX_SITE_DIR,pathname)), "missing "+pathname);
    }
    const index = JSON.parse(fs.readFileSync(path.join(process.env.UX_SITE_DIR,"search/search_index.json"),"utf8"));
    assert(!index.docs.some(doc=>doc.text.includes("Internal Control Surface")||doc.text.includes("TEXT HANDOFF | STATE=")));
    assert(!rows.some(r=>r.review && r.url.endsWith(".pdf")));
    assert(await p.locator(".library-children details details").count()>0);
    await snap("reader-home");
    const course = p.locator(".library-course").filter({has:p.locator("summary",{hasText:"離散"})}).first();
    await course.locator("summary").click();
    const note = course.getByRole("link",{name:"L02",exact:true});
    await note.evaluate(n=>n.scrollIntoView({block:"center"}));
    const y = await note.evaluate(n=>n.getBoundingClientRect().top);
    await note.click();
    await p.waitForFunction(()=>document.title.includes("離散") && document.title.includes("L02"));
    await p.locator("article h2").nth(1).evaluate(el=>el.scrollIntoView());
    await p.waitForFunction(()=>Object.entries(localStorage).some(([key,value])=>
      key.startsWith("reader-v1:")&&key.endsWith(":recent")&&JSON.parse(value).some(r=>r.section&&r.href.includes("#"))));
    await p.goBack();
    await note.waitFor({state:"visible"});
    await p.locator("[data-reading-list] a[href*='L02.html#']").waitFor();
    await p.waitForFunction(y=>Math.abs(document.querySelector(".library-course[open] a[href$='L02.html']").getBoundingClientRect().top-y)<5,y);
    console.log("nav / back",links.length,y);
    await p.keyboard.press("Control+k");
    await p.getByLabel("搜尋筆記名稱").fill("離散 期末考重要公式");
    await p.keyboard.press("Enter");
    await p.locator(".peicd-danger-link").first().waitFor();
    assert.equal(await p.locator(".peicd-danger-link").count(),10);
    await tools();
    await click("收藏目前章節");
    await tools();
    await click("收藏與紀錄");
    assert.equal(await p.locator(".reader-dialog .reader-list a").count()>=1,true);
    await close();
    await tools();
    await click("複習筆記");
    await p.getByLabel("複習類型").selectOption("formula");
    await click("開始複習");
    await p.locator(".review-math").first().waitFor();
    await snap("reader-review");
    await p.locator(".review-item a").nth(2).click();
    await p.waitForFunction(()=>location.hash.includes("formula-block-3"));
    await p.waitForFunction(()=>Math.abs(document.getElementById("peicd-formula-block-3")?.getBoundingClientRect().top-60)<15);
    await tools();
    await click("放大內容");
    await p.locator(".reader-body button").first().click();
    await p.getByLabel("縮放").waitFor();
    await close();
    console.log("bookmark / review / formula");

    await p.goto(server.base+"md/115-1/硬體描述語言/ch00.html");
    for (const width of [320,390,768,1024,1280,1366,1440,1536,1920]) {
      await p.setViewportSize({width,height:880});
      await p.waitForTimeout(160);
      const layout = await p.evaluate(()=>[document.documentElement.scrollWidth,document.querySelector("article").clientWidth,
        document.querySelector("article h2").clientHeight]);
      console.log(width, layout);
      assert(layout[0]<=width);
      if (width === 390) {
        assert(!await p.locator("[data-peicd-section-jump]").isVisible());
        await p.locator(".reader-overflow").first().waitFor({state:"attached"});
        assert(await p.locator(".reader-overflow").first().evaluate(el=>{
          el.scrollLeft = 50;
          return el.scrollLeft > 0 && el.scrollWidth > el.clientWidth;
        }));
      }
      if (width >= 1280) {
        const clipped = await p.locator(".md-sidebar--secondary .md-sidebar__scrollwrap")
          .evaluate(el=>el.scrollWidth-el.clientWidth);
        assert(clipped<=2,"clipped sidebar "+width+" by "+clipped);
      }
      if (width === 1920) assert(layout[1]>=1000);
      if (width === 1440) assert(layout[1]>=780);
      if (width === 390 || width === 1920) await snap("reader-"+width);
    }
    await p.locator(".reader-toc-options summary").click();
    await click("手動");
    await click("重點索引");
    await p.locator(".peicd-danger-link").first().waitFor();
    await click("展開");
    await tools();
    await p.getByLabel("收合左側導覽").check();
    await close();
    assert(!await p.locator(".md-sidebar--primary").isVisible());
    await p.reload();
    await p.waitForSelector("html.reader-no-left",{state:"attached"});
    await tools(); await click("還原預設版面"); await close();
    assert(await p.locator(".md-sidebar--primary").isVisible());
    await p.locator("article table").first().hover();
    await p.locator(".reader-enlarge").click();
    await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{
      writeText: async text=>{ window.copiedTable = text; },
      readText: async ()=>window.copiedTable
    }}));
    await click("複製 Markdown");
    assert((await p.evaluate(()=>navigator.clipboard.readText())).includes("Simulation"));
    await close();
    await p.goto(server.base+"md/115-1/離散/L01.html");
    await p.locator(".reader-backlinks a").first().waitFor();
    await tools();
    await p.getByLabel("暫停記錄與顯示閱讀進度").check();
    await close();
    await p.goto(server.base);
    assert.equal(await p.locator("[data-reading-list]").getByText("繼續閱讀").count(),0);
    assert.equal(await p.locator("[data-reading-list]").getByText("章節收藏").count(),1);
    await tools(); await click("複習筆記");
    await p.getByLabel("複習範圍").selectOption("離散");
    await click("開始複習");
    await p.locator(".review-item").first().waitFor();
    await p.getByRole("button",{name:"繼續載入"}).waitFor();
    for(let i=0;i<6 && await p.locator(".review-item small").evaluateAll(nodes=>new Set(nodes.map(n=>n.textContent)).size)<2;i++){
      const count = await p.locator(".review-item").count();
      await click("繼續載入");
      await p.waitForFunction(n=>document.querySelectorAll(".review-item").length>n,count);
    }
    assert(await p.locator(".review-item small").evaluateAll(nodes=>new Set(nodes.map(n=>n.textContent)).size)>=2);
    assert.deepEqual(errors,[]);
    console.log("layout / preferences / table / backlinks / course review OK");
  } finally {
    await snap("reader-last").catch(()=>{});
    await browser.close(); await server.close();
  }
})().catch(e=>{ console.error(e);process.exitCode=1; });
