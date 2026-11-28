// Render app icons with Playwright. Original mark: a cloud-lobed brain with a
// golden lightning-bolt fissure (memory + the spark of recall). Drawn from
// circles + polygon â€” no emoji, no stock art.
const { chromium } = require("@playwright/test");
const path = require("path");
const fs = require("fs");

function brainSvg() {
  // two clearly separated hemispheres (circle clusters kept left of x=248 /
  // right of x=264) so a real central fissure shows; the bolt lives in it.
  const left = [
    [196, 150, 50], [140, 192, 46], [116, 262, 50], [138, 334, 46], [192, 372, 44], [186, 258, 62], [210, 350, 38],
  ];
  const lobes = [...left, ...left.map(([x, y, r]) => [512 - x, y, r])];
  const cluster = (fill, dy, grow) => lobes.map(([x, y, r]) =>
    `<circle cx="${x}" cy="${y + dy}" r="${r + grow}" fill="${fill}"/>`).join("");
  // gyri squiggles inside each hemisphere (mirrored)
  const gyriLeft = `
    <path d="M142 212 q 30 -20 58 2" />
    <path d="M118 282 q 34 -10 56 14" />
    <path d="M150 342 q 28 8 46 -8" />`;
  const gyri = `<g fill="none" stroke="#9edd63" stroke-width="15" stroke-linecap="round">
      ${gyriLeft}
      <g transform="translate(512,0) scale(-1,1)">${gyriLeft}</g>
    </g>`;
  // lightning bolt down the fissure
  const bolt = "277,122 220,266 258,266 229,398 314,238 268,238 320,122";
  return `
    <g>${cluster("#3fa001", 14, 7)}</g>
    <g>${cluster("#ffffff", 0, 0)}</g>
    ${gyri}
    <polygon points="${bolt}" fill="#3fa001" transform="translate(0,12)"/>
    <polygon points="${bolt}" fill="#ffc800" stroke="#e6a700" stroke-width="6" stroke-linejoin="round"/>`;
}

const html = (fullBleed) => `<!doctype html><html><body style="margin:0">
<div id="icon" style="width:512px;height:512px">
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6fe215"/><stop offset="1" stop-color="#46a302"/>
    </linearGradient>
    <clipPath id="rr"><rect width="512" height="512" rx="${fullBleed ? 0 : 100}"/></clipPath>
  </defs>
  <g clip-path="url(#rr)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <g transform="${fullBleed ? "translate(51,51) scale(0.8)" : "translate(26,26) scale(0.9)"}">${brainSvg()}</g>
  </g>
</svg>
</div></body></html>`;

(async () => {
  const outDir = path.join(__dirname, "..", "pwa", "icons");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  const shots = [
    ["brain-512.png", html(false), 512, true],
    ["brain-512-maskable.png", html(true), 512, false], // full-bleed for maskable
    ["brain-192.png", html(false), 192, true],
    ["brain-apple.png", html(true), 180, false],
  ];
  for (const [name, content, size, transparent] of shots) {
    await page.setContent(content);
    const el = page.locator("#icon");
    const buf = await el.screenshot({ omitBackground: transparent });
    if (size !== 512) {
      await page.setContent(`<body style="margin:0"><img id="r" width="${size}" height="${size}" src="data:image/png;base64,${buf.toString("base64")}"></body>`);
      const small = await page.locator("#r").screenshot({ omitBackground: transparent });
      fs.writeFileSync(path.join(outDir, name), small);
    } else {
      fs.writeFileSync(path.join(outDir, name), buf);
    }
    console.log("wrote", name);
  }
  await browser.close();
})();

