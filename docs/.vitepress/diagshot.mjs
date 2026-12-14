import puppeteer from "puppeteer-core";
const page_url = process.argv[2] || "http://localhost:4173/dev/self-hosting";
const out = process.argv[3] || "/tmp/diag.png";
const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 1400 });
await page.goto(page_url, { waitUntil: "networkidle0" });
await page.waitForFunction(() => [...document.querySelectorAll(".mermaid")].every(c => c.querySelector("svg")), { timeout: 15000 }).catch(() => {});
await new Promise(r => setTimeout(r, 800));
const info = await page.evaluate(() => {
  const svg = document.querySelector(".mermaid svg");
  const label = svg?.querySelector(".nodeLabel, .label");
  return {
    svgs: document.querySelectorAll(".mermaid svg").length,
    foreignObjects: svg ? svg.querySelectorAll("foreignObject").length : -1,
    labelFont: label ? getComputedStyle(label).fontFamily : null,
    labelTag: label?.tagName,
  };
});
console.log(JSON.stringify(info));
const el = await page.$$(".mermaid svg");
for (let i = 0; i < el.length; i++) {
  await el[i].screenshot({ path: out.replace(".png", `-${i}.png`) });
}
console.log("shots:", el.length);
await browser.close();
