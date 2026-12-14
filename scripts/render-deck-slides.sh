#!/usr/bin/env bash
# Spanish slides (and an English HTML proof) render with: bun scripts/render-deck-html.ts
# Rasterize deck-src/futuros-deck.pdf into deck-slides/01.webp … NN.webp.
# 288 dpi is 4× the PDF point grid (1080×607.5 pt → 4320×2430 px, 16:9).
# WebP is q=100 with sharp YUV so text stays crisp when the browser scales down.
# Requires poppler-utils (pdftoppm) and webp (cwebp). Not part of the build:
# the WebP files are committed so production does not need poppler.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PDF="${1:-$ROOT/deck-src/futuros-deck.pdf}"
OUT="$ROOT/deck-slides"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [[ ! -f "$PDF" ]]; then
  echo "missing PDF: $PDF" >&2
  exit 1
fi
command -v pdftoppm >/dev/null
command -v cwebp >/dev/null

mkdir -p "$OUT"
rm -f "$OUT"/*.webp
pdftoppm -png -r 288 "$PDF" "$TMP/slide"
i=0
for png in "$TMP"/slide-*.png; do
  i=$((i + 1))
  name="$(printf '%02d.webp' "$i")"
  cwebp -quiet -q 100 -m 6 -sharp_yuv "$png" -o "$OUT/$name"
  echo "$name"
done
echo "wrote $i slides to $OUT"
