#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
echo "Building Warehouse for $(uname -m) with $(node -p 'process.platform + "/" + process.arch')"
if [ "$(uname -m)" = aarch64 ]; then
  if [ "$(node -p process.arch)" != arm64 ]; then
    echo "Install ARM64 Linux Node.js inside Ubuntu." >&2
    exit 1
  fi
  if ! echo '#include <simde/x86/sse4.1.h>' | "${CXX:-g++}" -x c++ -E - >/dev/null; then
    echo "Install ARM headers with sudo apt install libsimde-dev" >&2
    exit 1
  fi
fi
if [ ! -s native/v7/ember.bin ]; then
  curl -fLsS --retry 3 https://raw.githubusercontent.com/Disservin/Smallbrain/68574c255590f9ea99008190c1fb8d146895da6d/src/nn-7e82d78ef76a870-450.nnue -o native/v7/ember.bin
fi
node native/v7/build.cjs --profile --ember
