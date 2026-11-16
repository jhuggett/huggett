#!/bin/sh
# Builds Uranus (the fastart editor) for the browser into public/fart/uranus,
# answering its file API from memory (mem.js) with rock.fart (2D) and gem.fart (3D) as the project.
# Usage: scripts/uranus/build.sh path/to/fart-checkout   (needs Node 24+)
set -eu
FART=$(cd "${1:?usage: build.sh path/to/fart}" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
OUT="$HERE/../../public/fart/uranus"

(cd "$FART" && npm install --ignore-scripts --no-audit --no-fund >/dev/null && npm run build -w @fastart/core >/dev/null)
rm -rf "$OUT"
(cd "$FART/studio/frontend" && npx vite build --base ./ --mode production --outDir "$OUT" --emptyOutDir --logLevel warn)

node -e '
const fs = require("fs");
const [here, out] = process.argv.slice(1);
const sample = (name) => JSON.stringify(fs.readFileSync(here + "/" + name, "utf8"));
const mem = fs.readFileSync(here + "/mem.js", "utf8").replace("ROCK_FART", sample("rock.fart")).replace("GEM_FART", sample("gem.fart"));
fs.writeFileSync(out + "/mem.js", mem);
const index = out + "/index.html";
fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace("<head>", "<head>\n\t\t<script src=\"./mem.js\"></script>"));
' "$HERE" "$OUT"
echo "built $OUT"
