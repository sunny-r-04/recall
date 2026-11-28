// Render app icons with Playwright (no image libraries needed).
const { chromium } = require("@playwright/test");
const path = require("path");

const html = (pad) => `<!doctype html><html><body style="margin:0">
<div id="icon" style="width:512px;height:512px;display:grid;place-items:center;
  background:linear-gradient(135deg,#0e7e74,#0a5f58);border-radius:${pad ? 0 : 96}px;">
  <div style="position:relative;width:${pad ? 300 : 340}px;height:${pad ? 300 : 340}px">
    <div style="position:absolute;inset:28px -28px -28px 28px;background:rgba(255,255,255,.25);border-radius:40px"></div>
    <div style="position:absolute;inset:14px -14px -14px 14px;background:rgba(255,255,255,.5);border-radius:40px"></div>
    <div style="position:absolute;inset:0;background:#fff;border-radius:40px;display:grid;place-items:center;
      font:700 ${pad ? 170 : 190}px 'Segoe UI',system-ui;color:#0e7e74">R</div>
  </div>
</div></body></html>`;

(async () => {
  const outDir = path.join(__dirname, "..", "pwa", "icons");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  const shots = [
    ["icon-512.png", html(false), 512],
    ["icon-512-maskable.png", html(true), 512], // full-bleed for maskable
    ["icon-192.png", html(false), 192],
    ["apple-touch-icon.png", html(true), 180],
  ];
  for (const [name, content, size] of shots) {
    await page.setContent(content);
    const el = page.locator("#icon");
    const buf = await el.screenshot({ omitBackground: name === "icon-512.png" || name === "icon-192.png" });
    if (size !== 512) {
      await page.setContent(`<body style="margin:0"><img id="r" width="${size}" height="${size}" src="data:image/png;base64,${buf.toString("base64")}"></body>`);
      const small = await page.locator("#r").screenshot({ omitBackground: true });
      require("fs").writeFileSync(path.join(outDir, name), small);
    } else {
      require("fs").writeFileSync(path.join(outDir, name), buf);
    }
    console.log("wrote", name);
  }
  await browser.close();
})();
