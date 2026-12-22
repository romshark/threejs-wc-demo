#!/bin/sh
# Builds the minified site into _site/ (used by the Pages workflow; needs Node).
set -eu
cd "$(dirname "$0")/.."
mkdir -p _site

for f in levitating-rocks.js rock-geometry.js controls.js; do
  node scripts/minify-glsl.mjs "$f" | npx --yes esbuild@0.28.2 --minify --format=esm --loader=js --log-level=warning > "_site/$f"
done
npx --yes esbuild@0.28.2 levitating-rocks.css style.css --minify --outdir=_site --log-level=warning
npx --yes html-minifier-terser@7.2.0 index.html -o _site/index.html \
  --collapse-whitespace --remove-comments --minify-css true
# the import map is JSON, which the HTML minifier leaves alone
node -e '
  const fs = require("fs"), f = "_site/index.html";
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/(<script type="importmap">)([^<]*)/,
    (_, tag, json) => tag + JSON.stringify(JSON.parse(json))));
'
