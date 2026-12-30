#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [ ! -s native/v7/ember.bin ]; then
  curl -fLsS --retry 3 https://raw.githubusercontent.com/Disservin/Smallbrain/68574c255590f9ea99008190c1fb8d146895da6d/src/nn-7e82d78ef76a870-450.nnue -o native/v7/ember.bin
fi
node native/v7/build.cjs --profile --ember
