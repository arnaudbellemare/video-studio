#!/usr/bin/env bash
# Build native/studio-fframes (the fframes engine: SVG films with GPU shader layers) and
# install it at native/studio-fframes/bin/studio-fframes, where pipeline/env.ts finds it
# (or point STUDIO_FFRAMES_BIN elsewhere). The first build downloads prebuilt Skia and a
# static FFmpeg (fframes' build scripts) and needs pkg-config and nasm
# (macOS: brew install pkg-config nasm). CARGO_TARGET_DIR is honoured.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE="$ROOT/native/studio-fframes"
TARGET="${CARGO_TARGET_DIR:-$CRATE/target}"
CARGO_TARGET_DIR="$TARGET" cargo build --manifest-path "$CRATE/Cargo.toml" --release ${CARGO_BUILD_JOBS:+-j "$CARGO_BUILD_JOBS"}
mkdir -p "$CRATE/bin"
cp "$TARGET/release/studio-fframes" "$CRATE/bin/studio-fframes"
echo "$CRATE/bin/studio-fframes"
