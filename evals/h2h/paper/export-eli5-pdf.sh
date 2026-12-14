#!/usr/bin/env bash
# Regenerate PAPER-ELI5-BRIEFING.pdf from the markdown briefing.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
python3 "$ROOT/export-eli5-briefing-html.py"
PROFILE="$(mktemp -d /tmp/chrome-pdf-XXXXXX)"
cleanup() { rm -rf "$PROFILE"; }
trap cleanup EXIT
google-chrome \
  --headless --disable-gpu --no-sandbox \
  --user-data-dir="$PROFILE" \
  --no-pdf-header-footer \
  --print-to-pdf="$ROOT/PAPER-ELI5-BRIEFING.pdf" \
  "file://$ROOT/PAPER-ELI5-BRIEFING.html" \
  >/dev/null 2>&1 || true
# Chrome sometimes stays up after writing; wait briefly then assert output.
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if [[ -s "$ROOT/PAPER-ELI5-BRIEFING.pdf" ]]; then
    echo "wrote $ROOT/PAPER-ELI5-BRIEFING.pdf ($(wc -c <"$ROOT/PAPER-ELI5-BRIEFING.pdf") bytes)"
    exit 0
  fi
  sleep 1
done
echo "PDF not produced" >&2
exit 1
