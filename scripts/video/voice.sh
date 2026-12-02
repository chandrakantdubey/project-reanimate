#!/usr/bin/env bash
# Record a voiceover line from the default microphone (PipeWire). Ctrl+C to stop.
#
#   scripts/video/voice.sh <line-id>        e.g. scripts/video/voice.sh 03-incident
#
# Output: video/voice/<line-id>.wav (48 kHz mono). Re-run to retake a line.
# Then: scripts/video/voice.sh --check <line-id>  prints duration and peak level.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/video/voice"
mkdir -p "$OUT"

if [ "${1:-}" = "--check" ]; then
  f="$OUT/${2:?line id}.wav"
  ffprobe -v error -show_entries format=duration -of csv=p=0 "$f" | xargs printf "duration %.1fs\n"
  ffmpeg -hide_banner -nostats -i "$f" -af volumedetect -f null - 2>&1 | grep -E "max_volume|mean_volume"
  exit 0
fi

id="${1:?line id required}"
echo "Recording $id — speak after the beep, Ctrl+C when done."
printf '\a'
pw-record --channels 1 --rate 48000 "$OUT/$id.wav" || true
echo "saved $OUT/$id.wav"
