#!/usr/bin/env bash
# Build native/studio-asr (macOS, Apple Silicon) against Voice Commander's on-device
# speech runtime (CommanderASR, Apache-2.0). VOICECOMMANDER_DIR defaults to
# ~/Documents/Voicecommander. The Parakeet model (CC-BY-4.0, NVIDIA) is found in
# Voice Commander's or FluidAudio's model folder, or STUDIO_ASR_MODEL_DIR.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VC="${VOICECOMMANDER_DIR:-$HOME/Documents/Voicecommander}"
SOURCE="$VC/macos/CommanderASR"
LINK="$ROOT/native/studio-asr/Sources/CommanderASR"
if [[ ! -d "$SOURCE" ]]; then
  echo "Voice Commander not found at $VC (set VOICECOMMANDER_DIR)" >&2
  exit 1
fi
ln -sfn "$SOURCE" "$LINK"
swift build --package-path "$ROOT/native/studio-asr" -c release
echo "$ROOT/native/studio-asr/.build/release/studio-asr"
