#!/bin/sh
# Environment capture (SF5). POSIX sh, zero dependencies, no credentials.
# Run BEFORE teardown; teardown does not proceed until the tarball has been
# copied off the box and its printed sha256 verified on the receiving machine.
# Captures the serving stack only — nothing provider- or payer-identifying
# (no account info, no env dump, no hostnames beyond what nvidia-smi prints).
#
# Invoke with: sh capture-env.sh
# Inputs (all optional, all improve the bundle):
#   MODEL_DIR          path to the served model snapshot (config.json etc.)
#   LAUNCH_CMD         the exact vllm serve command line (or write launch.txt)
#   BOX_CONFIGURATION  "as-shipped" (default) or "repaired"
#   patches/           directory of applied unified diffs, if any
#   results-*.json     C/D generations in cwd — copied when present

set -u

OUT=env-bundle
rm -rf "$OUT" env-bundle.tar.gz
mkdir -p "$OUT"

# Per-tool budget (seconds). A hung nvidia-smi/pip must never stall the bundle
# or — via the unit test that shells this script — bun's 15s build-gate timeout.
CAPTURE_TIMEOUT_SEC="${CAPTURE_TIMEOUT_SEC:-8}"

# capture <outfile> <cmd...> — never aborts the bundle on a missing tool.
# Do not run a missing binary: the shell's "not found" line includes $0, and
# $0 may be an absolute path that names the study. Write a
# generic unavailable line instead. Prefer `timeout` when present so a stuck
# GPU/driver query cannot hang forever.
capture() {
  f="$OUT/$1"
  shift
  cmd=$1
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "unavailable: $*" >"$f"
    return
  fi
  if command -v timeout >/dev/null 2>&1; then
    timeout "$CAPTURE_TIMEOUT_SEC" "$@" >"$f" 2>&1 \
      || echo "unavailable: $*" >>"$f"
  else
    { "$@"; } >"$f" 2>&1 || echo "unavailable: $*" >>"$f"
  fi
}

capture vllm-version.txt vllm --version
capture pip-freeze.txt pip freeze
capture nvidia-smi-q.txt nvidia-smi -q
capture nvidia-driver.txt cat /proc/driver/nvidia/version

# Served model config + tokenizer config + chat template (whichever the repo ships).
if [ -n "${MODEL_DIR:-}" ] && [ -d "${MODEL_DIR:-}" ]; then
  for f in config.json tokenizer_config.json chat_template.jinja chat_template.json; do
    [ -f "$MODEL_DIR/$f" ] && cp "$MODEL_DIR/$f" "$OUT/model-$f"
  done
else
  echo "MODEL_DIR unset or missing — model config NOT captured; re-run with MODEL_DIR set" \
    >"$OUT/model-MISSING.txt"
fi

# Applied patches, if any — the "repaired" configuration documents itself here.
if [ -d patches ]; then
  mkdir -p "$OUT/patches"
  cp patches/* "$OUT/patches/" 2>/dev/null || true
else
  echo "no patches applied (as-shipped)" >"$OUT/patches-NONE.txt"
fi

# The exact launch command line.
if [ -n "${LAUNCH_CMD:-}" ]; then
  printf '%s\n' "$LAUNCH_CMD" >"$OUT/launch.txt"
elif [ -f launch.txt ]; then
  cp launch.txt "$OUT/launch.txt"
else
  echo "launch command not provided (set LAUNCH_CMD or write launch.txt)" >"$OUT/launch.txt"
fi

# Which configuration this bundle belongs to.
printf '%s\n' "${BOX_CONFIGURATION:-as-shipped}" >"$OUT/configuration.txt"

# C/D result files — reproducibility requires the generations, not just the stack.
copied_results=0
for f in results-cd.json results-as-shipped.json results-repaired.json results-*.json; do
  [ -f "$f" ] || continue
  base=$(basename "$f")
  if [ ! -f "$OUT/$base" ]; then
    cp "$f" "$OUT/"
    copied_results=1
  fi
done
if [ "$copied_results" -eq 0 ]; then
  echo "results-*.json not present in cwd — bundle has no C/D generations" \
    >"$OUT/results-MISSING.txt"
fi

# Identity leak guard: the box must not name the study or the payer.
if grep -RqiE 'futuros|odisea' "$OUT"; then
  echo "LEAK: env-bundle contains forbidden identity strings (futuros|odisea)" >&2
  rm -rf "$OUT" env-bundle.tar.gz
  exit 1
fi

# sha256 tool: GNU sha256sum, else BSD shasum. $SHA is word-split on purpose.
if command -v sha256sum >/dev/null 2>&1; then
  SHA="sha256sum"
else
  SHA="shasum -a 256"
fi

# Per-file checksums (model files included), then the tarball checksum.
(cd "$OUT" && find . -type f ! -name sha256sums.txt | sort | xargs $SHA) >"$OUT/sha256sums.txt"

tar -czf env-bundle.tar.gz "$OUT"
echo "bundle written: env-bundle.tar.gz"
echo "verify this sha256 on the receiving machine before teardown:"
$SHA env-bundle.tar.gz
