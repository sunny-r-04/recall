// Wrap recall.html in the same skeleton the artifact platform applies.
const fs = require("fs");
const path = require("path");
fs.mkdirSync(path.join(__dirname, "..", ".build"), { recursive: true });
if (process.env.RECALL_SRC === "live") {
  // test the exact bytes published on claude.ai (.live/index.html, saved via Artifact read)
  fs.copyFileSync(path.join(__dirname, "..", ".live", "index.html"), path.join(__dirname, "..", ".build", "index.html"));
  console.log("built .build/index.html from PUBLISHED copy");
} else {
  const src = fs.readFileSync(path.join(__dirname, "..", "recall.html"), "utf8");
  const out = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font-family:system-ui;font-size:14px}img{max-width:100%}[hidden]{display:none!important}</style></head><body>${src}</body></html>`;
  fs.writeFileSync(path.join(__dirname, "..", ".build", "index.html"), out);
  console.log("built .build/index.html from local source");
}
